import request from 'supertest';
import app from './testServer';
import db from '../db/connection';

// Integration tests — hit the real test DB via supertest
// Requires TEST_DATABASE_URL in .env.test and the migrations to have been run

beforeAll(async () => {
  await db.migrate.latest();
});

afterAll(async () => {
  // Tear down test data and close the connection pool
  // lower() so a regression that stores a mixed-case duplicate is still cleaned up
  await db('users').whereRaw('lower(email) in (?, ?)', ['integration@example.com', 'case.normal@example.com']).del();
  await db.destroy();
});

describe('Auth flow: register → login → me', () => {
  const credentials = { name: 'Integration User', email: 'integration@example.com', password: 'TestPass123' };
  let token: string;

  it('POST /api/auth/register — creates a user and returns a JWT', async () => {
    const res = await request(app).post('/api/auth/register').send(credentials);

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('token');
    expect(res.body.user.email).toBe(credentials.email);
    // Ensure password_hash is never returned
    expect(res.body.user).not.toHaveProperty('password_hash');

    token = res.body.token;
  });

  it('POST /api/auth/register — rejects duplicate email with 409', async () => {
    const res = await request(app).post('/api/auth/register').send(credentials);
    expect(res.status).toBe(409);
  });

  it('POST /api/auth/login — returns a JWT for valid credentials', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: credentials.email, password: credentials.password });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('token');
    token = res.body.token;
  });

  it('POST /api/auth/login — rejects wrong password with 401', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: credentials.email, password: 'wrongpassword' });

    expect(res.status).toBe(401);
  });

  it('GET /api/auth/me — returns the authenticated user', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(credentials.email);
    expect(res.body.user).not.toHaveProperty('password_hash');
  });

  it('GET /api/auth/me — rejects unauthenticated requests with 401', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });
});

// Regression: emails were compared exactly, so registering as "Me@Mail.com" and logging in as
// "me@mail.com" failed with "Invalid credentials", and the same address could register twice.
describe('Email normalisation', () => {
  const password = 'TestPass123';

  it('stores the email trimmed and lowercased on register', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Case User', email: '  Case.Normal@Example.com ', password });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('case.normal@example.com');
  });

  it('logs in regardless of the letter case or surrounding spaces typed', async () => {
    for (const email of ['case.normal@example.com', 'CASE.NORMAL@EXAMPLE.COM', ' Case.Normal@Example.com ']) {
      const res = await request(app).post('/api/auth/login').send({ email, password });
      expect(res.status).toBe(200);
    }
  });

  it('still rejects a wrong password', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'CASE.NORMAL@EXAMPLE.COM', password: 'wrongpassword' });

    expect(res.status).toBe(401);
  });

  it('rejects registering the same address again in a different case with 409', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Case Dup', email: 'CASE.normal@example.COM', password });

    expect(res.status).toBe(409);
  });
});
