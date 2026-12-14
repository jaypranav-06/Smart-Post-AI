import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, insertPost, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['resched-a@example.com', 'resched-b@example.com'];
const hoursFromNow = (h: number) => new Date(Date.now() + h * 60 * 60 * 1000).toISOString();

describe('Rescheduling and schedules on the post history', () => {
  let a: TestUser;
  let b: TestUser;
  let postId: number;
  let scheduleId: number;

  beforeAll(async () => {
    await db.migrate.latest();
    a = await registerUser(emails[0]);
    b = await registerUser(emails[1]);
    postId = await insertPost(a.id, await createBrief(a.token), 'facebook');
    const res = await request(app)
      .post('/api/scheduled-posts')
      .set(auth(a.token))
      .send({ post_id: postId, platform: 'facebook', variation_index: 0, scheduled_at: hoursFromNow(24) });
    scheduleId = res.body.scheduled_post.id;
  });

  afterAll(async () => {
    await removeUsers(...emails);
    await db.destroy();
  });

  const patch = (token: string, id: number, scheduled_at: string) =>
    request(app).patch(`/api/scheduled-posts/${id}`).set(auth(token)).send({ scheduled_at });

  it('lists each post with its schedules', async () => {
    const res = await request(app).get('/api/posts').set(auth(a.token));
    const post = res.body.posts.find((p: { id: number }) => p.id === postId);
    expect(post.schedules).toEqual([
      expect.objectContaining({ id: scheduleId, platform: 'facebook', variation_index: 0, status: 'pending' }),
    ]);
  });

  it('moves a pending post to a new future time', async () => {
    const when = hoursFromNow(48);
    const res = await patch(a.token, scheduleId, when);
    expect(res.status).toBe(200);
    expect(new Date(res.body.scheduled_post.scheduled_at).toISOString()).toBe(when);
  });

  it('rejects a time in the past or a malformed time with 400', async () => {
    expect((await patch(a.token, scheduleId, new Date(Date.now() - 60_000).toISOString())).status).toBe(400);
    expect((await patch(a.token, scheduleId, 'tomorrow')).status).toBe(400);
  });

  it("returns 404 for someone else's scheduled post", async () => {
    expect((await patch(b.token, scheduleId, hoursFromNow(5))).status).toBe(404);
  });

  it('refuses to reschedule a post that was already sent', async () => {
    await db('scheduled_posts').where({ id: scheduleId }).update({ status: 'sent' });
    expect((await patch(a.token, scheduleId, hoursFromNow(5))).status).toBe(400);
  });
});
