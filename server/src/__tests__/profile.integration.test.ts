import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from './testServer';
import db from '../db/connection';
import { auth, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['prof-a@example.com', 'prof-b@example.com', 'prof-renamed@example.com'];

describe('PATCH /api/auth/profile', () => {
  let a: TestUser;
  let b: TestUser;
  const patch = (token: string, body: Record<string, unknown>) =>
    request(app).patch('/api/auth/profile').set(auth(token)).send(body);

  beforeAll(async () => {
    await db.migrate.latest();
    a = await registerUser(emails[0], 'Profile A');
    b = await registerUser(emails[1], 'Profile B');
  });

  afterAll(async () => {
    await removeUsers(...emails);
    await db.destroy();
  });

  it('requires authentication', async () => {
    expect((await request(app).patch('/api/auth/profile').send({ name: 'x' })).status).toBe(401);
  });

  it('updates the name and returns a fresh token carrying the new name', async () => {
    const res = await patch(a.token, { name: 'Profile A Renamed' });

    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe('Profile A Renamed');
    expect(jwt.decode(res.body.token)).toMatchObject({ id: a.id, name: 'Profile A Renamed' });
    expect((await request(app).get('/api/auth/me').set(auth(res.body.token))).body.user.name).toBe('Profile A Renamed');
  });

  it('stores a changed email trimmed and lowercased, and the new address can log in', async () => {
    const res = await patch(a.token, { email: '  Prof-Renamed@Example.com ' });

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('prof-renamed@example.com');
    expect((await request(app).post('/api/auth/login').send({ email: 'PROF-RENAMED@example.com', password: a.password })).status).toBe(200);
  });

  it("returns 409 for another account's email in any case, and changes nothing", async () => {
    const res = await patch(a.token, { email: 'PROF-B@Example.com' });

    expect(res.status).toBe(409);
    expect((await db('users').where({ id: a.id }).first()).email).toBe('prof-renamed@example.com');
  });

  it('allows keeping your own email', async () => {
    expect((await patch(a.token, { email: 'prof-renamed@example.com' })).status).toBe(200);
  });

  it.each([
    ['an invalid email', { email: 'nope' }],
    ['an empty name', { name: '' }],
  ])('rejects %s with 400', async (_l, body) => {
    expect((await patch(b.token, body)).status).toBe(400);
  });

  // Mass-assignment guard: the profile form must never be able to grant admin or change the password.
  it('ignores role and password_hash fields in the body', async () => {
    const before = await db('users').where({ id: b.id }).first();

    const res = await patch(b.token, { name: 'Still Normal', role: 'admin', password_hash: 'pwned' });
    const after = await db('users').where({ id: b.id }).first();

    expect(res.status).toBe(200);
    expect(after.role).toBe('user');
    expect(after.password_hash).toBe(before.password_hash);
    expect(res.body.user.role).toBe('user');
  });
});
