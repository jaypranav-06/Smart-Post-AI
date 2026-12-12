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
import { startScheduler } from './services/schedulerService';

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
app.use(express.json({ limit: '100kb' })); // explicit: larger bodies are answered with 413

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

// Anything that matched no route: JSON like every other response, not Express's HTML page.
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// errorHandler must be the last middleware registered so it catches errors from all routes
app.use(errorHandler);

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(`SmartPost API running on http://localhost:${PORT}`);
    startScheduler();
  });
}

export default app;
