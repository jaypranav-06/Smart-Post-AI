import { Request, Response, NextFunction } from 'express';
import { authRateLimitMax, createRateLimiter } from '../middleware/rateLimiter';

// The limiter is bypassed when NODE_ENV === 'test', so these tests run it as production.
const realEnv = process.env.NODE_ENV;

function call(limiter: ReturnType<typeof createRateLimiter>, ip: string, headers: Record<string, string> = {}) {
  const res = { setHeader: jest.fn(), status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  const next = jest.fn();
  const req = { headers, socket: { remoteAddress: ip } } as unknown as Request;
  limiter(req, res as unknown as Response, next as unknown as NextFunction);
  return { res, next };
}

describe('createRateLimiter', () => {
  let now: jest.SpyInstance;
  let t = 1_000_000;

  beforeEach(() => {
    process.env.NODE_ENV = 'production';
    t = 1_000_000;
    now = jest.spyOn(Date, 'now').mockImplementation(() => t);
  });

  afterEach(() => {
    now.mockRestore();
    process.env.NODE_ENV = realEnv;
  });

  it('allows up to max requests, then answers 429 with Retry-After and the message', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 3, message: 'Slow down' });

    for (let i = 0; i < 3; i++) expect(call(limiter, '1.1.1.1').next).toHaveBeenCalled();
    t += 20_000;
    const blocked = call(limiter, '1.1.1.1');

    expect(blocked.next).not.toHaveBeenCalled();
    expect(blocked.res.status).toHaveBeenCalledWith(429);
    expect(blocked.res.json).toHaveBeenCalledWith({ error: 'Slow down' });
    expect(blocked.res.setHeader).toHaveBeenCalledWith('Retry-After', 40);
  });

  it('starts a fresh window once the old one has expired', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1 });
    call(limiter, '1.1.1.1');
    expect(call(limiter, '1.1.1.1').res.status).toHaveBeenCalledWith(429);

    t += 60_001;

    expect(call(limiter, '1.1.1.1').next).toHaveBeenCalled();
  });

  it('counts each client separately', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1 });
    call(limiter, '1.1.1.1');

    expect(call(limiter, '1.1.1.1').res.status).toHaveBeenCalledWith(429);
    expect(call(limiter, '2.2.2.2').next).toHaveBeenCalled();
  });

  it('keys on the first X-Forwarded-For address when present', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1 });
    call(limiter, '10.0.0.1', { 'x-forwarded-for': '9.9.9.9, 10.0.0.1' });

    expect(call(limiter, '10.0.0.2', { 'x-forwarded-for': '9.9.9.9' }).res.status).toHaveBeenCalledWith(429);
    expect(call(limiter, '10.0.0.1').next).toHaveBeenCalled();
  });

  it('is bypassed entirely in the test environment', () => {
    process.env.NODE_ENV = 'test';
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1 });

    for (let i = 0; i < 5; i++) expect(call(limiter, '1.1.1.1').next).toHaveBeenCalled();
  });
});

describe('authRateLimitMax', () => {
  const saved = { NODE_ENV: process.env.NODE_ENV, AUTH_RATE_LIMIT_MAX: process.env.AUTH_RATE_LIMIT_MAX };

  afterEach(() => {
    process.env.NODE_ENV = saved.NODE_ENV;
    if (saved.AUTH_RATE_LIMIT_MAX === undefined) delete process.env.AUTH_RATE_LIMIT_MAX;
    else process.env.AUTH_RATE_LIMIT_MAX = saved.AUTH_RATE_LIMIT_MAX;
  });

  it('is strict (30) in production', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.AUTH_RATE_LIMIT_MAX;

    expect(authRateLimitMax()).toBe(30);
  });

  it.each(['development', 'test'])('is loose in %s so local runs do not lock you out', (env) => {
    process.env.NODE_ENV = env;
    delete process.env.AUTH_RATE_LIMIT_MAX;

    expect(authRateLimitMax()).toBeGreaterThanOrEqual(300);
  });

  it('can be overridden with AUTH_RATE_LIMIT_MAX, in any environment', () => {
    process.env.NODE_ENV = 'production';
    process.env.AUTH_RATE_LIMIT_MAX = '5';

    expect(authRateLimitMax()).toBe(5);
  });

  it.each(['abc', '0', '-3', '2.5', ''])('ignores an invalid override (%p) and uses the default', (bad) => {
    process.env.NODE_ENV = 'production';
    process.env.AUTH_RATE_LIMIT_MAX = bad;

    expect(authRateLimitMax()).toBe(30);
  });

  it('is read on every request, so it follows env changes made after startup', () => {
    process.env.NODE_ENV = 'production';
    process.env.AUTH_RATE_LIMIT_MAX = '1';
    const limiter = createRateLimiter({ windowMs: 60_000, max: authRateLimitMax });
    const hit = () => {
      const res = { setHeader: jest.fn(), status: jest.fn(), json: jest.fn() };
      res.status.mockReturnValue(res);
      limiter({ headers: {}, socket: { remoteAddress: '7.7.7.7' } } as unknown as Request, res as unknown as Response, jest.fn() as unknown as NextFunction);
      return res.status.mock.calls.length > 0;
    };

    expect(hit()).toBe(false);
    expect(hit()).toBe(true); // second request exceeds max=1
    process.env.AUTH_RATE_LIMIT_MAX = '100';
    expect(hit()).toBe(false); // raising the limit takes effect immediately
  });
});
