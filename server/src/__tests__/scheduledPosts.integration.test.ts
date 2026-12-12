import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, insertPost, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['sched-a@example.com', 'sched-b@example.com'];
const inOneDay = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

describe('Scheduled posts', () => {
  let a: TestUser;
  let b: TestUser;
  let postId: number;

  beforeAll(async () => {
    await db.migrate.latest();
    a = await registerUser(emails[0]);
    b = await registerUser(emails[1]);
    postId = await insertPost(a.id, await createBrief(a.token));
  });

  afterAll(async () => {
    await removeUsers(...emails);
    await db.destroy();
  });

  const create = (token: string, body: Record<string, unknown>) =>
    request(app).post('/api/scheduled-posts').set(auth(token)).send(body);
  const valid = () => ({ post_id: postId, platform: 'instagram', variation_index: 1, scheduled_at: inOneDay() });

  it('requires authentication', async () => {
    expect((await request(app).get('/api/scheduled-posts')).status).toBe(401);
    expect((await request(app).post('/api/scheduled-posts').send(valid())).status).toBe(401);
  });

  it('creates a pending scheduled post for a future time', async () => {
    const res = await create(a.token, valid());

    expect(res.status).toBe(201);
    expect(res.body.scheduled_post).toMatchObject({ post_id: postId, platform: 'instagram', variation_index: 1, status: 'pending' });
  });

  it('rejects a time in the past with 400', async () => {
    const res = await create(a.token, { ...valid(), scheduled_at: new Date(Date.now() - 60_000).toISOString() });
    expect({ status: res.status, body: res.body }).toMatchObject({ status: 400 }); // shows the body if it ever isn't
  });

  it.each([
    ['a malformed datetime', { scheduled_at: 'tomorrow' }],
    ['an unknown platform', { platform: 'tiktok' }],
    ['a variation_index above 2', { variation_index: 3 }],
    ['a non-integer post_id', { post_id: 'abc' }],
  ])('rejects %s with 400', async (_label, override) => {
    expect((await create(a.token, { ...valid(), ...override })).status).toBe(400);
  });

  it("returns 404 when scheduling someone else's post", async () => {
    expect((await create(b.token, valid())).status).toBe(404);
  });

  it('lists only the caller\'s scheduled posts, with their variations, soonest first', async () => {
    await create(a.token, { ...valid(), scheduled_at: new Date(Date.now() + 60 * 60 * 1000).toISOString() });

    const res = await request(app).get('/api/scheduled-posts').set(auth(a.token));
    const times = res.body.scheduled_posts.map((p: { scheduled_at: string }) => new Date(p.scheduled_at).getTime());

    expect(res.status).toBe(200);
    expect(res.body.scheduled_posts.length).toBeGreaterThanOrEqual(2);
    expect(res.body.scheduled_posts[0].variations).toEqual(['Variation one', 'Variation two', 'Variation three']);
    expect(times).toEqual([...times].sort((x, y) => x - y));

    const other = await request(app).get('/api/scheduled-posts').set(auth(b.token));
    expect(other.body.scheduled_posts).toEqual([]);
  });

  describe('cancelling', () => {
    const insertScheduled = async (status: 'pending' | 'sent' | 'failed') => {
      const [row] = await db('scheduled_posts')
        .insert({ user_id: a.id, post_id: postId, platform: 'facebook', variation_index: 0, scheduled_at: inOneDay(), status })
        .returning('id');
      return row.id as number;
    };

    it('deletes a pending post (204) and a second cancel is 404', async () => {
      const id = await insertScheduled('pending');

      expect((await request(app).delete(`/api/scheduled-posts/${id}`).set(auth(a.token))).status).toBe(204);
      expect(await db('scheduled_posts').where({ id }).first()).toBeUndefined();
      expect((await request(app).delete(`/api/scheduled-posts/${id}`).set(auth(a.token))).status).toBe(404);
    });

    it.each(['sent', 'failed'] as const)('refuses to cancel a %s post with 400', async (status) => {
      const id = await insertScheduled(status);

      expect((await request(app).delete(`/api/scheduled-posts/${id}`).set(auth(a.token))).status).toBe(400);
      expect(await db('scheduled_posts').where({ id }).first()).toBeDefined();
    });

    it("returns 404 when cancelling someone else's post and leaves it intact", async () => {
      const id = await insertScheduled('pending');

      expect((await request(app).delete(`/api/scheduled-posts/${id}`).set(auth(b.token))).status).toBe(404);
      expect(await db('scheduled_posts').where({ id }).first()).toBeDefined();
    });
  });
});
