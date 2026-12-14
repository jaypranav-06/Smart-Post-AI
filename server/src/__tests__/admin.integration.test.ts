import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, insertPost, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['adm-admin@example.com', 'adm-user@example.com', 'adm-target@example.com', 'adm-created@example.com'];
// Created inside individual tests; listed so afterAll removes them even when a test fails midway.
const scratchEmails = ['adm-temp@example.com', 'adm-gone@example.com', 'adm-victim@example.com', 'adm-x@example.com'];

describe('Admin API', () => {
  let admin: TestUser;
  let user: TestUser;
  let target: TestUser;

  // The role lives in the JWT, so re-login after changing it in the DB.
  const login = async (u: TestUser) =>
    (await request(app).post('/api/auth/login').send({ email: u.email, password: u.password })).body.token as string;

  beforeAll(async () => {
    await db.migrate.latest();
    await removeUsers(...emails, ...scratchEmails); // clear leftovers from an interrupted run
    admin = await registerUser(emails[0]);
    user = await registerUser(emails[1]);
    target = await registerUser(emails[2]);
    await db('users').where({ id: admin.id }).update({ role: 'admin' });
    admin.token = await login(admin);
    await insertPost(target.id, await createBrief(target.token));
  });

  afterAll(async () => {
    await removeUsers(...emails, ...scratchEmails);
    await db.destroy();
  });

  describe('access control', () => {
    it('returns 401 without a token', async () => {
      expect((await request(app).get('/api/admin/users')).status).toBe(401);
    });

    it.each([
      ['GET', '/api/admin/stats'],
      ['GET', '/api/admin/users'],
      ['POST', '/api/admin/users'],
      ['PATCH', '/api/admin/users/1'],
      ['DELETE', '/api/admin/users/1'],
    ])('returns 403 for a normal user on %s %s', async (method, path) => {
      const res = await request(app)[method.toLowerCase() as 'get'](path).set(auth(user.token));
      expect(res.status).toBe(403);
    });

    // Regression: the role was read from the token, so a demoted admin kept access until it expired.
    it('revokes admin access immediately when the role is removed in the database', async () => {
      const temp = await registerUser('adm-temp@example.com');
      await db('users').where({ id: temp.id }).update({ role: 'admin' });
      const token = await login(temp);
      expect((await request(app).get('/api/admin/users').set(auth(token))).status).toBe(200);

      await db('users').where({ id: temp.id }).update({ role: 'user' });

      expect((await request(app).get('/api/admin/users').set(auth(token))).status).toBe(403);
      await removeUsers('adm-temp@example.com');
    });

    it("rejects a deleted admin's still-valid token (the account no longer exists)", async () => {
      const temp = await registerUser('adm-gone@example.com');
      await db('users').where({ id: temp.id }).update({ role: 'admin' });
      const token = await login(temp);
      await removeUsers('adm-gone@example.com');

      expect((await request(app).get('/api/admin/users').set(auth(token))).status).toBe(401);
    });
  });

  describe('GET /stats and /users', () => {
    it('returns platform totals and 14-day activity', async () => {
      const res = await request(app).get('/api/admin/stats').set(auth(admin.token));

      expect(res.status).toBe(200);
      expect(res.body.total_users).toBeGreaterThanOrEqual(3);
      expect(res.body.total_posts).toBeGreaterThanOrEqual(1);
      expect(res.body.ai_usage).toEqual(expect.objectContaining({ total_calls: expect.any(Number), activity: expect.any(Array) }));
      expect(res.body.activity[0]).toEqual({ date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), count: expect.any(Number) });
    });

    it('lists users with post counts and never exposes password hashes', async () => {
      const res = await request(app).get('/api/admin/users').set(auth(admin.token));
      const row = res.body.users.find((u: { email: string }) => u.email === emails[2]);

      expect(res.status).toBe(200);
      expect(row.posts_generated).toBe(1);
      expect(JSON.stringify(res.body)).not.toContain('password_hash');
    });
  });

  describe('POST /users', () => {
    const body = { name: 'Created User', email: ' Adm-Created@Example.com ', password: 'Created-Pw-123' };

    it('creates a user with a normalised email and default role', async () => {
      const res = await request(app).post('/api/admin/users').set(auth(admin.token)).send(body);

      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ email: 'adm-created@example.com', role: 'user' });
      expect(res.body.user).not.toHaveProperty('password_hash');
      const login = await request(app).post('/api/auth/login').send({ email: 'adm-created@example.com', password: body.password });
      expect(login.status).toBe(200);
    });

    it('returns 409 for a duplicate email in any case', async () => {
      const res = await request(app).post('/api/admin/users').set(auth(admin.token)).send({ ...body, email: 'ADM-CREATED@example.com' });
      expect(res.status).toBe(409);
    });

    it.each([
      ['a short password', { password: 'short' }],
      ['an invalid email', { email: 'nope' }],
      ['a missing name', { name: '' }],
      ['an unknown role', { role: 'superuser' }],
    ])('rejects %s with 400', async (_l, override) => {
      const res = await request(app).post('/api/admin/users').set(auth(admin.token)).send({ ...body, email: 'adm-x@example.com', ...override });
      expect(res.status).toBe(400);
    });
  });

  describe('PATCH /users/:id', () => {
    const patch = (id: number | string, data: Record<string, unknown>) =>
      request(app).patch(`/api/admin/users/${id}`).set(auth(admin.token)).send(data);

    it('updates name, role and password', async () => {
      const res = await patch(target.id, { name: 'Renamed', role: 'admin', password: 'Another-Pw-123' });

      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({ name: 'Renamed', role: 'admin' });
      const login = await request(app).post('/api/auth/login').send({ email: target.email, password: 'Another-Pw-123' });
      expect(login.status).toBe(200);
      await patch(target.id, { role: 'user' });
    });

    it('returns 409 when the email belongs to another user', async () => {
      expect((await patch(target.id, { email: emails[1] })).status).toBe(409);
    });

    it('returns 400 when an admin tries to demote themselves', async () => {
      const res = await patch(admin.id, { role: 'user' });
      expect(res.status).toBe(400);
      expect((await db('users').where({ id: admin.id }).first()).role).toBe('admin');
    });

    it('returns 404 for an unknown user', async () => {
      expect((await patch(999999, { name: 'Ghost' })).status).toBe(404);
    });
  });

  describe('DELETE /users/:id', () => {
    const del = (id: number | string) => request(app).delete(`/api/admin/users/${id}`).set(auth(admin.token));

    it('refuses to delete your own account', async () => {
      expect((await del(admin.id)).status).toBe(400);
      expect(await db('users').where({ id: admin.id }).first()).toBeDefined();
    });

    it("deletes another user along with their data", async () => {
      const victim = await registerUser('adm-victim@example.com');
      await insertPost(victim.id, await createBrief(victim.token));

      expect((await del(victim.id)).status).toBe(200);
      expect(await db('users').where({ id: victim.id }).first()).toBeUndefined();
      expect(await db('generated_posts').where({ user_id: victim.id }).first()).toBeUndefined();
    });

    it('returns 404 for an unknown user', async () => {
      expect((await del(999999)).status).toBe(404);
    });
  });
});
