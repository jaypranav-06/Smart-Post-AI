import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, insertPost, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['account-export@example.com', 'account-delete@example.com', 'account-other@example.com', 'account-admin@example.com'];

describe('Download my data and delete my account', () => {
  let user: TestUser;
  let other: TestUser;

  beforeAll(async () => {
    await db.migrate.latest();
    user = await registerUser(emails[0], 'Export Me');
    other = await registerUser(emails[2]);
    const briefId = await createBrief(user.token);
    const postId = await insertPost(user.id, briefId);
    await db('scheduled_posts').insert({ user_id: user.id, post_id: postId, platform: 'instagram', variation_index: 0, scheduled_at: new Date(Date.now() + 86400000), status: 'pending' });
    await createBrief(other.token);
  });

  afterAll(async () => {
    await removeUsers(...emails);
    await db.destroy();
  });

  it('exports only my own data, without secrets, as a download', async () => {
    const res = await request(app).get('/api/auth/me/export').set(auth(user.token));
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="smartpost-data-\d{4}-\d{2}-\d{2}\.json"/);
    expect(res.body.account).toMatchObject({ email: emails[0], name: 'Export Me' });
    expect(res.body.business_briefs).toHaveLength(1);
    expect(res.body.posts).toHaveLength(1);
    expect(res.body.scheduled_posts).toHaveLength(1);
    expect([...res.body.business_briefs, ...res.body.posts, ...res.body.scheduled_posts].every((r: { user_id: number }) => r.user_id === user.id)).toBe(true);
    expect(JSON.stringify(res.body)).not.toMatch(/password_hash|\$2[aby]\$/);
  });

  it('needs a login to export', async () => {
    expect((await request(app).get('/api/auth/me/export')).status).toBe(401);
  });

  it('refuses to delete with a wrong or missing password, without signing the user out', async () => {
    const wrong = await request(app).delete('/api/auth/me').set(auth(user.token)).send({ password: 'not-it' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toMatch(/not correct/);
    expect((await request(app).delete('/api/auth/me').set(auth(user.token)).send({})).status).toBe(400);
    expect(await db('users').where({ id: user.id }).first()).toBeDefined();
  });

  it('deletes the account and everything in it, and the old token stops working', async () => {
    const doomed = await registerUser(emails[1]);
    const briefId = await createBrief(doomed.token);
    await insertPost(doomed.id, briefId);

    const res = await request(app).delete('/api/auth/me').set(auth(doomed.token)).send({ password: doomed.password });
    expect(res.status).toBe(200);
    expect(await db('users').where({ id: doomed.id }).first()).toBeUndefined();
    expect(await db('business_briefs').where({ user_id: doomed.id })).toHaveLength(0);
    expect(await db('generated_posts').where({ user_id: doomed.id })).toHaveLength(0);
    expect((await request(app).get('/api/auth/me').set(auth(doomed.token))).status).toBe(401);
    // Someone else's data is untouched.
    expect(await db('business_briefs').where({ user_id: other.id })).toHaveLength(1);
  });

  it('does not let an admin delete their own account here', async () => {
    const admin = await registerUser(emails[3]);
    await db('users').where({ id: admin.id }).update({ role: 'admin' });
    const res = await request(app).delete('/api/auth/me').set(auth(admin.token)).send({ password: admin.password });
    expect(res.status).toBe(403);
    expect(await db('users').where({ id: admin.id }).first()).toBeDefined();
  });
});
