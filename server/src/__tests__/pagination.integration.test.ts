import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, insertPost, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['pg-a@example.com', 'pg-b@example.com', 'pg-admin@example.com', 'pg-needle1@example.com', 'pg-needle2@example.com', 'pg-percent@example.com', 'pg-under@example.com'];

describe('Pagination on the list endpoints', () => {
  let a: TestUser;
  let b: TestUser;
  let admin: TestUser;
  let briefId: number;
  let postId: number;

  const get = (path: string, token = a.token) => request(app).get(path).set(auth(token));
  const ids = (rows: { id: number }[]) => rows.map((r) => r.id);

  beforeAll(async () => {
    await db.migrate.latest();
    await removeUsers(...emails);
    a = await registerUser(emails[0]);
    b = await registerUser(emails[1]);
    briefId = await createBrief(a.token);

    // 120 posts in three batches that share identical timestamps, so page boundaries fall inside a tie.
    const stamps = ['2026-01-01T10:00:00Z', '2026-01-02T10:00:00Z', '2026-01-03T10:00:00Z'];
    await db('generated_posts').insert(
      Array.from({ length: 120 }, (_, i) => ({
        user_id: a.id,
        brief_id: briefId,
        platform: i % 3 === 0 ? 'facebook' : 'instagram', // 40 facebook, 80 instagram
        variations: JSON.stringify([`post ${i}`, 'two', 'three']),
        created_at: stamps[Math.floor(i / 40)],
      })),
    );
    postId = await insertPost(a.id, briefId); // a 121st post, newest of all
  });

  afterAll(async () => {
    await removeUsers(...emails);
    await db.destroy();
  });

  describe('GET /api/posts', () => {
    it('defaults to 50 rows and says how many there are in total', async () => {
      const res = await get('/api/posts');

      expect(res.status).toBe(200);
      expect(res.body.posts).toHaveLength(50);
      expect(res.body).toMatchObject({ total: 121, limit: 50, offset: 0, has_more: true });
    });

    it('returns the requested slice, and has_more turns false on the last page', async () => {
      const res = await get('/api/posts?limit=10&offset=115');

      expect(res.body.posts).toHaveLength(6);
      expect(res.body).toMatchObject({ total: 121, limit: 10, offset: 115, has_more: false });
      expect((await get('/api/posts?offset=500')).body).toMatchObject({ posts: [], total: 121, has_more: false });
    });

    it('is newest first', async () => {
      const res = await get('/api/posts?limit=100');
      const times = res.body.posts.map((p: { created_at: string }) => new Date(p.created_at).getTime());

      expect(res.body.posts[0].id).toBe(postId);
      expect(times).toEqual([...times].sort((x, y) => y - x));
    });

    // Many rows share a created_at; without an id tie-breaker Postgres may order them differently per query,
    // so a row could appear on two pages or none.
    it('walking every page returns every post exactly once, even across tied timestamps', async () => {
      const seen: number[] = [];
      for (let offset = 0; offset < 121; offset += 25) {
        seen.push(...ids((await get(`/api/posts?limit=25&offset=${offset}`)).body.posts));
      }

      expect(seen).toHaveLength(121);
      expect(new Set(seen).size).toBe(121);
    });

    it('accepts the maximum of 100', async () => {
      expect((await get('/api/posts?limit=100')).body.posts).toHaveLength(100);
    });

    it.each([
      ['limit=0', /limit/], ['limit=101', /limit/], ['limit=-5', /limit/], ['limit=abc', /limit/], ['limit=1.5', /limit/], ['limit=', /limit/],
      ['limit=1&limit=2', /limit/], ['offset=-1', /offset/], ['offset=abc', /offset/], ['offset=1.5', /offset/], ['offset=2000000', /offset/],
    ])('rejects ?%s with a 400 that names the problem (never silently clamps)', async (query, message) => {
      const res = await get(`/api/posts?${query}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(message);
      expect(res.text).not.toMatch(/select |violates|invalid input syntax/i);
    });

    it('filters by platform on the server, so total and paging reflect the filter', async () => {
      const fb = await get('/api/posts?platform=facebook&limit=100');
      const ig = await get('/api/posts?platform=instagram&limit=10');

      expect(fb.body.total).toBe(40);
      expect(fb.body.posts.every((p: { platform: string }) => p.platform === 'facebook')).toBe(true);
      expect(ig.body).toMatchObject({ total: 81, has_more: true }); // 80 seeded + the helper post (instagram)
      expect((await get('/api/posts?platform=tiktok')).status).toBe(400);
    });

    it("never includes another user's posts", async () => {
      expect((await get('/api/posts', b.token)).body).toMatchObject({ posts: [], total: 0, has_more: false });
    });

    it('requires authentication', async () => {
      expect((await request(app).get('/api/posts?limit=5')).status).toBe(401);
    });
  });

  describe('GET /api/scheduled-posts', () => {
    const sched = (offsetHours: number, status: string) => ({
      user_id: a.id, post_id: postId, platform: 'instagram', variation_index: 0, status,
      scheduled_at: new Date(Date.now() + offsetHours * 3_600_000).toISOString(),
    });

    beforeAll(async () => {
      await db('scheduled_posts').insert([
        ...[1, 2, 3, 4, 5, 6].map((h) => sched(h, 'pending')),      // 6 upcoming
        ...[-1, -2, -3, -4].map((h) => sched(h, 'sent')),           // 4 sent
        ...[-5].map((h) => sched(h, 'failed')),                     // 1 failed
      ]);
    });

    it('status=pending is the upcoming queue, soonest first', async () => {
      const res = await get('/api/scheduled-posts?status=pending');
      const times = res.body.scheduled_posts.map((p: { scheduled_at: string }) => new Date(p.scheduled_at).getTime());

      expect(res.body.total).toBe(6);
      expect(res.body.scheduled_posts.every((p: { status: string }) => p.status === 'pending')).toBe(true);
      expect(times).toEqual([...times].sort((x, y) => x - y));
    });

    it('status=past is sent + failed, most recent first, and pages', async () => {
      const first = await get('/api/scheduled-posts?status=past&limit=2');
      const rest = await get('/api/scheduled-posts?status=past&limit=2&offset=2');
      const times = [...first.body.scheduled_posts, ...rest.body.scheduled_posts].map((p: { scheduled_at: string }) => new Date(p.scheduled_at).getTime());

      expect(first.body).toMatchObject({ total: 5, has_more: true });
      expect(first.body.scheduled_posts.every((p: { status: string }) => p.status !== 'pending')).toBe(true);
      expect(times).toEqual([...times].sort((x, y) => y - x));
    });

    it('with no status it returns everything, soonest first, with the total', async () => {
      const res = await get('/api/scheduled-posts');
      const times = res.body.scheduled_posts.map((p: { scheduled_at: string }) => new Date(p.scheduled_at).getTime());

      expect(res.body.total).toBe(11);
      expect(times).toEqual([...times].sort((x, y) => x - y));
      expect(res.body.scheduled_posts[0].variations).toHaveLength(3);
    });

    it('rejects an unknown status and bad limits with 400', async () => {
      expect((await get('/api/scheduled-posts?status=sent')).status).toBe(400);
      expect((await get('/api/scheduled-posts?limit=0')).status).toBe(400);
    });

    it("keeps users apart", async () => {
      expect((await get('/api/scheduled-posts?status=pending', b.token)).body.total).toBe(0);
    });
  });

  describe('GET /api/publish-log', () => {
    beforeAll(async () => {
      const [sp] = await db('scheduled_posts').where({ user_id: a.id, status: 'sent' }).limit(1);
      await db('publish_log').insert(
        Array.from({ length: 7 }, (_, i) => ({
          scheduled_post_id: sp.id, platform: 'instagram', status: 'published', meta_post_id: `17${i}`, published_at: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
        })),
      );
    });

    it('pages the log newest first, with totals', async () => {
      const p1 = await get('/api/publish-log?limit=3');
      const p3 = await get('/api/publish-log?limit=3&offset=6');

      expect(p1.body).toMatchObject({ total: 7, limit: 3, offset: 0, has_more: true });
      expect(p1.body.publish_log.map((e: { meta_post_id: string }) => e.meta_post_id)).toEqual(['176', '175', '174']);
      expect(p3.body.publish_log).toHaveLength(1);
      expect(p3.body.has_more).toBe(false);
    });

    it('rejects bad paging and isolates users', async () => {
      expect((await get('/api/publish-log?limit=1000')).status).toBe(400);
      expect((await get('/api/publish-log', b.token)).body).toMatchObject({ publish_log: [], total: 0 });
    });
  });

  describe('GET /api/admin/users', () => {
    beforeAll(async () => {
      admin = await registerUser(emails[2], 'Pg Admin');
      await db('users').where({ id: admin.id }).update({ role: 'admin' });
      await registerUser(emails[3], 'Zed Needle');
      await registerUser(emails[4], 'plain with NEEDLE inside');
      await registerUser(emails[5], '100% Real');
      await registerUser(emails[6], 'snake_case person');
    });

    const users = (path: string) => get(path, admin.token);

    it('searches name or email, case-insensitively, and the total counts only matches', async () => {
      const byName = await users('/api/admin/users?q=needle');
      expect(ids(byName.body.users).length).toBe(2);
      expect(byName.body.total).toBe(2);

      const byEmail = await users('/api/admin/users?q=PG-NEEDLE1');
      expect(byEmail.body.users.map((u: { email: string }) => u.email)).toEqual([emails[3]]);
    });

    it('treats % and _ in the search as plain characters, not wildcards', async () => {
      const percent = await users('/api/admin/users?q=%25'); // "%"
      const under = await users('/api/admin/users?q=_');

      expect(percent.body.users.map((u: { email: string }) => u.email)).toEqual([emails[5]]);
      expect(under.body.users.map((u: { email: string }) => u.email).sort()).toEqual(expect.arrayContaining([emails[6]]));
      expect(under.body.users.every((u: { name: string; email: string }) => (u.name + u.email).includes('_'))).toBe(true);
    });

    it('a search with no match is an empty page, not an error', async () => {
      expect((await users('/api/admin/users?q=zzz-nobody')).body).toMatchObject({ users: [], total: 0, has_more: false });
    });

    it('a blank search means no filter, and an over-long one is a 400', async () => {
      expect((await users('/api/admin/users?q=%20%20')).body.total).toBeGreaterThanOrEqual(7);
      expect((await users(`/api/admin/users?q=${'x'.repeat(101)}`)).status).toBe(400);
    });

    it('pages the matches and attaches the right post counts to the users on each page', async () => {
      const all = await users('/api/admin/users?limit=100');
      const page1 = await users('/api/admin/users?limit=3');
      const page2 = await users('/api/admin/users?limit=3&offset=3');

      expect(all.body.total).toBe(page1.body.total);
      expect(page1.body.users).toHaveLength(3);
      expect(page1.body).toMatchObject({ limit: 3, offset: 0, has_more: true });
      expect(new Set([...ids(page1.body.users), ...ids(page2.body.users)]).size).toBe(6); // no overlap
      const userA = all.body.users.find((u: { id: number }) => u.id === a.id);
      expect(userA.posts_generated).toBe(121);
      for (const u of [...page1.body.users, ...page2.body.users]) {
        expect(u.posts_generated).toBe(all.body.users.find((x: { id: number }) => x.id === u.id).posts_generated);
      }
    });

    it('rejects bad paging, and normal users still get 403', async () => {
      expect((await users('/api/admin/users?limit=0')).status).toBe(400);
      expect((await get('/api/admin/users', b.token)).status).toBe(403);
    });
  });

  it('every list response carries the same paging fields', async () => {
    for (const path of ['/api/posts', '/api/scheduled-posts', '/api/publish-log']) {
      const body = (await get(path)).body;
      expect(Object.keys(body)).toEqual(expect.arrayContaining(['total', 'limit', 'offset', 'has_more']));
    }
  });
});
