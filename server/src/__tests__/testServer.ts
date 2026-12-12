import http from 'http';
import app from '../index';

// One long-lived server per test file, instead of supertest's default of starting and tearing down a server
// for every single request (~1,000 per run). That churn raced with responses still being flushed and showed up
// as random `read ECONNRESET` failures and a jest that never exited. supertest accepts a listening server and
// then neither starts nor stops anything itself.
const server = http.createServer(app).listen(0, '127.0.0.1');

afterAll(
  () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
);

export default server;
