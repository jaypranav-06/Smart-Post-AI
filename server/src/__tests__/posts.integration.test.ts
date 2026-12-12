import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, registerUser, removeUsers, TestUser } from './helpers';

afterAll(async () => {
  await db.destroy();
});

describe('Writing, listing and stats', () => {
  const emails = ['write-a@example.com', 'write-b@example.com'];
  let a: TestUser;
  let b: TestUser;
  let briefId: number;
  const write = (token: string, body: Record<string, unknown>) =>
    request(app).post('/api/posts').set(auth(token)).send(body);

  beforeAll(async () => {
    await db.migrate.latest();
    a = await registerUser(emails[0]);
    b = await registerUser(emails[1]);
    briefId = await createBrief(a.token);
  });

  afterAll(async () => {
    await removeUsers(...emails);
  });

  it('requires authentication', async () => {
    expect((await request(app).post('/api/posts').send({ brief_id: briefId, platform: 'instagram', text: 'Hello' })).status).toBe(401);
  });

  it('saves the written text as the post\'s single variation', async () => {
    const res = await write(a.token, { brief_id: briefId, platform: 'facebook', text: '  Fresh bread at 7 am  ' });

    expect(res.status).toBe(201);
    expect(res.body.post).toMatchObject({ platform: 'facebook', variations: ['Fresh bread at 7 am'], brief_id: briefId, user_id: a.id });
    const row = await db('generated_posts').where({ id: res.body.post.id }).first();
    expect(row.variations).toEqual(['Fresh bread at 7 am']);
  });

  it.each([
    ['an unknown platform', { platform: 'tiktok' }],
    ['empty text', { text: '' }],
    ['text of only spaces', { text: '   ' }],
    ['missing text', { text: undefined }],
    ['text over 5000 characters', { text: 'x'.repeat(5001) }],
    ['a non-integer brief_id', { brief_id: 'abc' }],
  ])('rejects %s with 400 and stores nothing', async (_label, override) => {
    const before = await db('generated_posts').where({ user_id: a.id }).count('id as c').first();

    const res = await write(a.token, { brief_id: briefId, platform: 'instagram', text: 'Hello', ...override });

    expect(res.status).toBe(400);
    expect((await db('generated_posts').where({ user_id: a.id }).count('id as c').first())?.c).toBe(before?.c);
  });

  it('limits Instagram posts to 2200 characters but lets Facebook posts be longer', async () => {
    const longText = 'x'.repeat(2201);

    const instagram = await write(a.token, { brief_id: briefId, platform: 'instagram', text: longText });
    const exactly = await write(a.token, { brief_id: briefId, platform: 'instagram', text: 'y'.repeat(2200) });
    const facebook = await write(a.token, { brief_id: briefId, platform: 'facebook', text: longText });

    expect(instagram.status).toBe(400);
    expect(instagram.body.error).toMatch(/2200/);
    expect(exactly.status).toBe(201);
    expect(facebook.status).toBe(201);
  });

  it("returns 404 for someone else's brief and stores nothing", async () => {
    const before = await db('generated_posts').where({ user_id: b.id }).count('id as c').first();

    const res = await write(b.token, { brief_id: briefId, platform: 'instagram', text: 'Not mine' });

    expect(res.status).toBe(404);
    expect((await db('generated_posts').where({ user_id: b.id }).count('id as c').first())?.c).toBe(before?.c);
  });

  it("lists only the caller's posts, newest first", async () => {
    await write(a.token, { brief_id: briefId, platform: 'instagram', text: 'Another one' });

    const res = await request(app).get('/api/posts').set(auth(a.token));
    const times = res.body.posts.map((p: { created_at: string }) => new Date(p.created_at).getTime());

    expect(res.status).toBe(200);
    expect(res.body.posts.length).toBeGreaterThanOrEqual(2);
    expect(times).toEqual([...times].sort((x, y) => y - x));
    expect((await request(app).get('/api/posts').set(auth(b.token))).body.posts).toEqual([]);
  });

  it('counts written, pending-scheduled and sent posts per user in /stats', async () => {
    const postId = (await db('generated_posts').where({ user_id: a.id }).first()).id;
    const row = (status: string) => ({ user_id: a.id, post_id: postId, platform: 'instagram', variation_index: 0, scheduled_at: new Date().toISOString(), status });
    await db('scheduled_posts').insert([row('pending'), row('pending'), row('sent'), row('failed')]);

    const res = await request(app).get('/api/posts/stats').set(auth(a.token));
    const written = (await db('generated_posts').where({ user_id: a.id }).count('id as c').first())?.c;

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ posts_generated: Number(written), posts_scheduled: 2, posts_published: 1 });
    expect((await request(app).get('/api/posts/stats').set(auth(b.token))).body).toEqual({ posts_generated: 0, posts_scheduled: 0, posts_published: 0 });
  });
});
