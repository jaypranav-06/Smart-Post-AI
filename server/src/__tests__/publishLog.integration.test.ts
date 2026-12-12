import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, insertPost, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['log-a@example.com', 'log-b@example.com'];

describe('Publish log', () => {
  let a: TestUser;
  let b: TestUser;

  const logFor = async (user: TestUser, rows: { status: 'published' | 'failed'; meta?: string; error?: string; at: string }[]) => {
    const postId = await insertPost(user.id, await createBrief(user.token));
    const [sp] = await db('scheduled_posts')
      .insert({ user_id: user.id, post_id: postId, platform: 'instagram', variation_index: 0, scheduled_at: new Date().toISOString(), status: 'sent' })
      .returning('id');
    for (const r of rows) {
      await db('publish_log').insert({
        scheduled_post_id: sp.id,
        platform: 'instagram',
        status: r.status,
        meta_post_id: r.meta ?? null,
        error_message: r.error ?? null,
        published_at: r.at,
      });
    }
  };

  beforeAll(async () => {
    await db.migrate.latest();
    a = await registerUser(emails[0]);
    b = await registerUser(emails[1]);
    await logFor(a, [
      { status: 'failed', error: 'Simulated error', at: '2026-01-01T10:00:00Z' },
      { status: 'published', meta: '17123456789012345', at: '2026-01-02T10:00:00Z' },
    ]);
    await logFor(b, [{ status: 'published', meta: '17999999999999999', at: '2026-01-03T10:00:00Z' }]);
  });

  afterAll(async () => {
    await removeUsers(...emails);
    await db.destroy();
  });

  it('requires authentication', async () => {
    expect((await request(app).get('/api/publish-log')).status).toBe(401);
  });

  it("returns only the caller's entries, newest first, with Meta ID or error", async () => {
    const res = await request(app).get('/api/publish-log').set(auth(a.token));

    expect(res.status).toBe(200);
    expect(res.body.publish_log).toHaveLength(2);
    expect(res.body.publish_log[0]).toMatchObject({ status: 'published', meta_post_id: '17123456789012345', error_message: null });
    expect(res.body.publish_log[1]).toMatchObject({ status: 'failed', meta_post_id: null, error_message: 'Simulated error' });
  });

  it("does not leak another user's entries", async () => {
    const res = await request(app).get('/api/publish-log').set(auth(b.token));

    expect(res.body.publish_log).toHaveLength(1);
    expect(res.body.publish_log[0].meta_post_id).toBe('17999999999999999');
  });
});
