import { Request, Response, NextFunction } from 'express';

interface RateLimitOptions {
  windowMs: number;
  // A function is re-evaluated on every request, so it can read env vars that are only set after
  // this module was imported (dotenv runs after the imports in index.ts).
  max: number | (() => number);
  message?: string;
}

interface ClientRecord {
  count: number;
  resetTime: number;
}

export function createRateLimiter(options: RateLimitOptions) {
  const { windowMs, max, message = 'Too many requests, please try again later.' } = options;
  const hits = new Map<string, ClientRecord>();

  // Periodically clean up expired entries without holding open the Node process
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, record] of hits.entries()) {
      if (now > record.resetTime) {
        hits.delete(key);
      }
    }
  }, Math.min(windowMs, 60_000));

  if (cleanupTimer.unref) {
    cleanupTimer.unref();
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    if (process.env.NODE_ENV === 'test') {
      return next();
    }

    // Determine client identifier (IP or X-Forwarded-For)
    const ip =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.socket.remoteAddress ||
      'unknown';

    const now = Date.now();
    let record = hits.get(ip);

    if (!record || now > record.resetTime) {
      record = { count: 1, resetTime: now + windowMs };
      hits.set(ip, record);
      return next();
    }

    record.count += 1;

    if (record.count > (typeof max === 'function' ? max() : max)) {
      const retryAfterSeconds = Math.ceil((record.resetTime - now) / 1000);
      res.setHeader('Retry-After', retryAfterSeconds);
      res.status(429).json({ error: message });
      return;
    }

    next();
  };
}

// Brute-force protection for the auth endpoints: 30 requests per 15 minutes per IP in production.
// Development and test runs from one machine share a single IP, so the default is far looser there
// (otherwise a few test runs lock you out of your own login page). Override with AUTH_RATE_LIMIT_MAX.
const AUTH_MAX_PRODUCTION = 30;
const AUTH_MAX_DEVELOPMENT = 500;

export function authRateLimitMax(): number {
  const configured = Number(process.env.AUTH_RATE_LIMIT_MAX);
  if (Number.isInteger(configured) && configured > 0) return configured;
  return process.env.NODE_ENV === 'production' ? AUTH_MAX_PRODUCTION : AUTH_MAX_DEVELOPMENT;
}

// HOW IT WORKS - Login rate limit: at most 30 tries per 15 minutes per IP address (in production).
// This stops someone guessing passwords.
export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: authRateLimitMax,
  message: 'Too many authentication attempts. Please wait a few minutes before trying again.',
});
