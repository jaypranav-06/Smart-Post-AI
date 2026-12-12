import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from './testServer';
import db from '../db/connection';
import * as health from '../health';
import { auth, createBrief, registerUser, removeUsers, TestUser } from './helpers';

jest.mock('../health', () => {
  const actual = jest.requireActual('../health');
  return { ...actual, checkDatabase: jest.fn(actual.checkDatabase) };
});

// Regression suite for what a live sweep of the API found: hostile or sloppy requests that used to produce
// 500s (with SQL in the body), crashes, or stale tokens that kept working.
const secret = process.env.JWT_SECRET as string;
const emails = ['hard-a@example.com', 'hard-race@example.com', 'hard-admin@example.com', 'hard-ghost@example.com', 'hard-limit@example.com'];

describe('API hardening', () => {
  let a: TestUser;
  let errorSpy: jest.SpyInstance;

  beforeAll(async () => {
    await db.migrate.latest();
    await removeUsers(...emails);
    a = await registerUser(emails[0]);
  });

  beforeEach(() => { errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(() => { errorSpy.mockRestore(); });

  afterAll(async () => {
    await removeUsers(...emails);
    await db.destroy();
  });

  // The sweep's rule for every error response: JSON, and nothing from the database or the framework.
  const clean = (res: request.Response) => {
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.text).not.toMatch(/password_hash|node_modules|violates|invalid input syntax|insert into|select |Unexpected end of JSON|\bat \w+ \(/i);
  };

  describe('service basics', () => {
    it('GET /health reports the database as ok', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok', db: 'ok' });
    });

    it('GET /health answers 503 when the database cannot be reached', async () => {
      (health.checkDatabase as jest.Mock).mockRejectedValueOnce(new Error('connection refused'));
      const res = await request(app).get('/health');
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ status: 'degraded', db: 'down' });
    });

    it.each([['GET', '/api/nope'], ['PUT', '/api/posts'], ['DELETE', '/api/business-brief'], ['POST', '/health'], ['GET', '/']])('%s %s → a JSON 404, not an HTML page', async (method, path) => {
      // Signed in, so the request reaches routing (anonymous calls to a protected area get 401 first).
      const res = await (request(app) as unknown as Record<string, (p: string) => request.Test>)[method.toLowerCase()](path).set(auth(a.token));
      expect(res.status).toBe(404);
      clean(res);
      expect(res.body).toEqual({ error: 'Not found' });
    });

    it('an anonymous call to a protected area is answered 401 whatever the path', async () => {
      expect((await request(app).put('/api/posts')).status).toBe(401);
    });

    it('does not advertise the framework, and sends anti-sniffing headers', async () => {
      const res = await request(app).get('/health');
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
    });

    it('answers a CORS preflight from the app origin and refuses other origins', async () => {
      const ok = await request(app).options('/api/posts').set('Origin', process.env.CLIENT_URL || 'http://localhost:5173').set('Access-Control-Request-Method', 'GET');
      expect(ok.status).toBeLessThan(300);
      expect(ok.headers['access-control-allow-origin']).toBe(process.env.CLIENT_URL || 'http://localhost:5173');
      const bad = await request(app).options('/api/posts').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'GET');
      expect(bad.headers['access-control-allow-origin']).not.toBe('https://evil.example');
      expect(bad.headers['access-control-allow-origin']).not.toBe('*');
    });
  });

  describe('request bodies', () => {
    const post = (body: string, type = 'application/json') => request(app).post('/api/auth/login').set('Content-Type', type).send(body);

    it('malformed JSON → 400 with a plain message', async () => {
      const res = await post('{"email": "a@b.c", "password": ');
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'Request body is not valid JSON' });
      clean(res);
    });

    it('a body over the 100 KB limit → 413, not 500', async () => {
      const res = await post(JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(200_000) }));
      expect(res.status).toBe(413);
      expect(res.body).toEqual({ error: 'Request body is too large' });
    });

    it.each([
      ['a JSON array', '[1,2,3]', 'application/json'],
      ['a JSON string', '"hello"', 'application/json'],
      ['form-encoded data', 'email=a@b.co&password=x', 'application/x-www-form-urlencoded'],
      ['plain text', 'hello', 'text/plain'],
      ['an empty body', '', 'application/json'],
      ['objects instead of strings (NoSQL-style injection)', JSON.stringify({ email: { $ne: null }, password: { $ne: null } }), 'application/json'],
    ])('%s → 400, nothing leaked', async (_l, body, type) => {
      const res = await post(body, type);
      expect(res.status).toBe(400);
      clean(res);
    });

    it('SQL-injection strings are just wrong credentials (401) or invalid input (400)', async () => {
      const res = await post(JSON.stringify({ email: "' OR 1=1 --@x.co", password: "' OR '1'='1" }));
      expect([400, 401]).toContain(res.status);
      clean(res);
    });
  });

  describe('tokens', () => {
    const claims = () => ({ id: a.id, name: 'x', email: a.email, role: 'admin' });
    const none = () => `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims())).toString('base64url')}.`;

    it.each([
      ['garbage', () => 'not.a.jwt'],
      ['signed with the wrong secret', () => jwt.sign(claims(), 'wrong-secret')],
      ['expired', () => jwt.sign(claims(), secret, { expiresIn: -10 })],
      ['unsigned (alg=none)', none],
      ['missing the id claim', () => jwt.sign({ name: 'x', role: 'admin' }, secret)],
      ['with a string id', () => jwt.sign({ ...claims(), id: '1 OR 1=1' }, secret)],
    ])('a token that is %s → 401', async (_l, make) => {
      const res = await request(app).get('/api/posts').set(auth(make()));
      expect(res.status).toBe(401);
      clean(res);
    });

    it('a correctly signed token cannot grant a role the database does not give', async () => {
      const res = await request(app).get('/api/admin/users').set(auth(jwt.sign(claims(), secret, { expiresIn: '1h' })));
      expect(res.status).toBe(403);
    });

    describe("a deleted user's still-valid token", () => {
      let ghost: TestUser;
      beforeAll(async () => {
        ghost = await registerUser(emails[3]);
        await removeUsers(emails[3]);
      });

      it.each([
        ['GET', '/api/auth/me'], ['GET', '/api/posts'], ['GET', '/api/posts/stats'], ['GET', '/api/business-brief'],
        ['GET', '/api/scheduled-posts'], ['GET', '/api/publish-log'], ['PATCH', '/api/auth/profile'], ['POST', '/api/business-brief'],
      ])('is refused on %s %s with 401 (not a 200, a crash or a foreign-key 500)', async (method, path) => {
        const res = await (request(app) as unknown as Record<string, (p: string) => request.Test>)[method.toLowerCase()](path)
          .set(auth(ghost.token))
          .send({ name: 'Zombie', business_name: 'G', industry: 'x', target_audience: 'y', preferred_tone: 'casual', platforms: ['instagram'] });
        expect(res.status).toBe(401);
        expect(res.body.error).toMatch(/no longer exists/i);
      });
    });
  });

  describe('concurrent sign-ups', () => {
    it('8 simultaneous registrations of one email: exactly one 201, the rest 409 — never a 500', async () => {
      const results = await Promise.all(
        Array.from({ length: 8 }, () => request(app).post('/api/auth/register').send({ name: 'Racer', email: emails[1], password: 'Password123' })),
      );
      const codes = results.map((r) => r.status).sort();

      expect(codes.filter((c) => c === 201)).toHaveLength(1);
      expect(codes.filter((c) => c === 409)).toHaveLength(7);
      for (const r of results.filter((x) => x.status === 409)) expect(r.body).toEqual({ error: 'Email already in use' });
      expect((await db('users').whereRaw('lower(email) = ?', [emails[1]])).length).toBe(1);
    });
  });

  describe('field limits (a 400 with a reason, not a database error)', () => {
    const register = (over: Record<string, unknown>) => request(app).post('/api/auth/register').send({ name: 'Limit', email: emails[4], password: 'Password123', ...over });

    it.each([
      ['a 101-character name', { name: 'n'.repeat(101) }, /at most 100/],
      ['a 255-character email', { email: `${'a'.repeat(245)}@example.com` }, /at most 254/],
      ['a 73-character password', { password: 'p'.repeat(73) }, /at most 72/],
      ['a password over 72 bytes made of multi-byte characters', { password: '€'.repeat(30) }, /at most 72/],
      ['a blank name', { name: '   ' }, /required/i],
    ])('register: %s', async (_l, over, message) => {
      const res = await register(over);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(message);
      clean(res);
    });

    it('register: a password of exactly 72 characters is fine, and 8 is the minimum', async () => {
      expect((await register({ password: 'p'.repeat(7) })).status).toBe(400);
      const ok = await register({ password: 'p'.repeat(72) });
      expect(ok.status).toBe(201);
      await removeUsers(emails[4]);
    });

    it('login: a password over 256 characters → 400', async () => {
      expect((await request(app).post('/api/auth/login').send({ email: a.email, password: 'x'.repeat(257) })).status).toBe(400);
    });

    it('profile: an over-long name → 400', async () => {
      const res = await request(app).patch('/api/auth/profile').set(auth(a.token)).send({ name: 'n'.repeat(101) });
      expect(res.status).toBe(400);
      clean(res);
    });

    it('reset-password: a 73-character password → 400, and the token stays usable', async () => {
      const token = 'h'.repeat(64);
      await db('password_reset_tokens').insert({ user_id: a.id, token, expires_at: new Date(Date.now() + 3_600_000) });

      expect((await request(app).post('/api/auth/reset-password').send({ token, password: 'p'.repeat(73) })).status).toBe(400);
      expect((await db('password_reset_tokens').where({ token }).first()).used).toBe(false);
    });

    describe('admin', () => {
      let admin: TestUser;
      beforeAll(async () => {
        admin = await registerUser(emails[2]);
        await db('users').where({ id: admin.id }).update({ role: 'admin' }); // role is read from the database on each request
      });

      it.each([
        ['create: an over-long name', () => request(app).post('/api/admin/users').set(auth(admin.token)).send({ name: 'n'.repeat(101), email: 'hard-made@example.com', password: 'Password123' })],
        ['create: a 73-character password', () => request(app).post('/api/admin/users').set(auth(admin.token)).send({ name: 'Ok', email: 'hard-made@example.com', password: 'p'.repeat(73) })],
        ['update: an over-long email', () => request(app).patch(`/api/admin/users/${a.id}`).set(auth(admin.token)).send({ email: `${'e'.repeat(250)}@example.com` })],
      ])('%s → 400', async (_l, send) => {
        const res = await send();
        expect(res.status).toBe(400);
        clean(res);
      });
    });

    describe('business brief', () => {
      const valid = { business_name: 'Limit Cafe', industry: 'Food & Beverage', target_audience: 'locals', preferred_tone: 'casual', platforms: ['instagram'] };
      const create = (over: Record<string, unknown>) => request(app).post('/api/business-brief').set(auth(a.token)).send({ ...valid, ...over });

      it.each([
        ['business_name', 121, /at most 120/], ['industry', 101, /at most 100/], ['target_audience', 501, /at most 500/],
        ['products_services', 1001, /at most 1000/], ['usp', 501, /at most 500/], ['brand_personality', 256, /at most 255/], ['content_goal', 256, /at most 255/],
      ])('%s over %i-1 characters → 400', async (field, length, message) => {
        const res = await create({ [field]: 'x'.repeat(length) });
        expect({ status: res.status, body: res.body }).toMatchObject({ status: 400 }); // shows the body if it ever isn't
        expect(res.body.error).toMatch(message);
        clean(res);
      });

      it('accepts values exactly at the limit', async () => {
        const res = await create({ business_name: 'b'.repeat(120), industry: 'i'.repeat(100), target_audience: 't'.repeat(500), usp: 'u'.repeat(500) });
        expect(res.status).toBe(201);
      });

      it('trims business_name and removes duplicate platforms', async () => {
        const res = await create({ business_name: '  Padded Name  ', platforms: ['facebook', 'instagram', 'facebook'] });
        expect(res.status).toBe(201);
        expect(res.body.brief.business_name).toBe('Padded Name');
        expect(res.body.brief.platforms).toEqual(['facebook', 'instagram']);
      });

      it('rejects an empty platform list and an unknown platform', async () => {
        expect((await create({ platforms: [] })).status).toBe(400);
        expect((await create({ platforms: ['myspace'] })).status).toBe(400);
      });

      it('PUT enforces the same limits', async () => {
        const id = await createBrief(a.token);
        const res = await request(app).put(`/api/business-brief/${id}`).set(auth(a.token)).send({ business_name: 'z'.repeat(121) });
        expect(res.status).toBe(400);
        clean(res);
      });
    });
  });
});
