import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { ensureAdmin } from '../scripts/ensureAdmin';
import { registerUser, removeUsers } from './helpers';

const adminEmail = 'ensure-admin@example.com';
const otherEmail = 'ensure-admin-other@example.com';

describe('ensureAdmin', () => {
  const saved = { ...process.env };

  beforeAll(async () => {
    await db.migrate.latest();
    await removeUsers(adminEmail, otherEmail);
  });

  afterEach(() => {
    process.env = { ...saved };
  });

  afterAll(async () => {
    await removeUsers(adminEmail, otherEmail);
    await db.destroy();
  });

  const login = (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password });

  it('does nothing when the variables are not set', async () => {
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD;
    expect(await ensureAdmin()).toBe('skipped');
  });

  it('rejects a password the sign-up rule would reject', async () => {
    process.env.ADMIN_EMAIL = adminEmail;
    process.env.ADMIN_PASSWORD = 'short';
    await expect(ensureAdmin()).rejects.toThrow(/at least 8/);
  });

  it('creates an admin who can sign in and use admin routes', async () => {
    process.env.ADMIN_EMAIL = ` ${adminEmail.toUpperCase()} `;
    process.env.ADMIN_PASSWORD = 'First-Admin-Pass-1';
    expect(await ensureAdmin()).toBe('created');

    const res = await login(adminEmail, 'First-Admin-Pass-1');
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('admin');
  });

  it('updates the password on a later run, leaving other users alone', async () => {
    await registerUser(otherEmail);
    process.env.ADMIN_EMAIL = adminEmail;
    process.env.ADMIN_PASSWORD = 'Second-Admin-Pass-2';
    expect(await ensureAdmin()).toBe('updated');

    expect((await login(adminEmail, 'First-Admin-Pass-1')).status).toBe(401);
    expect((await login(adminEmail, 'Second-Admin-Pass-2')).status).toBe(200);
    expect(await db('users').where({ email: otherEmail }).first('role')).toEqual({ role: 'user' });
  });
});
