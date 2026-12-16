import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import authRoutes from './routes/auth';
import briefRoutes from './routes/brief';
import postRoutes from './routes/posts';
import scheduledPostRoutes from './routes/scheduledPosts';
import publishLogRoutes from './routes/publishLog';
import adminRoutes from './routes/admin';
import { checkDatabase } from './health';
import { errorHandler } from './middleware/errorHandler';
import { processDuePosts, startScheduler } from './services/schedulerService';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

// Don't advertise the framework, and stop browsers from guessing content types or framing API responses.
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
// Caption generation may carry a photo (resized in the browser), so that one route accepts up to 4 MB, under
// Vercel's 4.5 MB request limit. Everything else keeps the small limit; a body parsed here is not parsed again.
app.use('/api/posts/generate', express.json({ limit: '4mb' }));
app.use(express.json({ limit: '100kb' })); // explicit: larger bodies are answered with 413

// HOW IT WORKS - API routes: each web address is sent to its own route file.
// For example /api/posts goes to the posts routes, /api/admin to the admin routes.
app.use('/api/auth', authRoutes);
app.use('/api/business-brief', briefRoutes);
app.use('/api/posts', postRoutes);
app.use('/api/scheduled-posts', scheduledPostRoutes);
app.use('/api/publish-log', publishLogRoutes);
app.use('/api/admin', adminRoutes);

// Health check for deployment smoke tests and load balancers. It checks the database too: a process that
// is up but cannot reach Postgres is not healthy, and must answer 503 so it gets taken out of rotation.
app.get('/health', async (_req, res) => {
  try {
    await checkDatabase();
    res.json({ status: 'ok', db: 'ok' });
  } catch {
    res.status(503).json({ status: 'degraded', db: 'down' });
  }
});

// One scheduler pass, triggered from outside. On Vercel the process does not stay alive between requests, so the
// in-process timer cannot run; an external cron service calls this every minute instead, sending
// "Authorization: Bearer <CRON_SECRET>". Without CRON_SECRET set the endpoint is disabled.
function hasCronSecret(header: string | undefined): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

// HOW IT WORKS - Cron on Vercel: an outside service calls this every minute to publish due posts.
app.get('/api/cron/publish', async (req, res) => {
  if (!hasCronSecret(req.headers.authorization)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  await processDuePosts();
  res.json({ status: 'ok' });
});

// Anything that matched no route: JSON like every other response, not Express's HTML page.
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// errorHandler must be the last middleware registered so it catches errors from all routes
app.use(errorHandler);

// On Vercel the app is exported to the serverless function in api/index.js instead of listening on a port.
if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL) {
  // HOW IT WORKS - Server start: the server listens on a port (4000) and starts the scheduler.
  app.listen(PORT, () => {
    console.log(`SmartPost API running on http://localhost:${PORT}`);
    startScheduler();
  });
}

export default app;
