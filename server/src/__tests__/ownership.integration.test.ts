import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, insertPost, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['own-a@example.com', 'own-b@example.com', 'own-admin@example.com'];

describe('Ownership and id handling', () => {
  let a: TestUser;
  let b: TestUser;
  let admin: TestUser;
  let briefId: number;
  let postId: number;

  beforeAll(async () => {
    await db.migrate.latest();
    a = await registerUser(emails[0]);
    b = await registerUser(emails[1]);
    admin = await registerUser(emails[2]);
    await db('users').where({ id: admin.id }).update({ role: 'admin' });
    admin.token = (await request(app).post('/api/auth/login').send({ email: admin.email, password: admin.password })).body.token;
    briefId = await createBrief(a.token);
    postId = await insertPost(a.id, briefId);
  });

  afterAll(async () => {
    await removeUsers(...emails);
    await db.destroy();
  });

  describe("another user's data", () => {
    it("cannot update or delete someone else's brief", async () => {
      const put = await request(app).put(`/api/business-brief/${briefId}`).set(auth(b.token)).send({ business_name: 'Hijacked' });
      const del = await request(app).delete(`/api/business-brief/${briefId}`).set(auth(b.token));

      expect([put.status, del.status]).toEqual([404, 404]);
      expect((await db('business_briefs').where({ id: briefId }).first()).business_name).toBe('Helper Bakery');
    });

    it("cannot delete someone else's post", async () => {
      const del = await request(app).delete(`/api/posts/${postId}`).set(auth(b.token));

      expect(del.status).toBe(404);
      expect(await db('generated_posts').where({ id: postId }).first()).toBeDefined();
    });

    it("never lists another user's briefs or posts", async () => {
      const briefs = await request(app).get('/api/business-brief').set(auth(b.token));
      const posts = await request(app).get('/api/posts').set(auth(b.token));

      expect(briefs.body.briefs).toEqual([]);
      expect(posts.body.posts).toEqual([]);
    });
  });

  // Regression: ids went straight to SQL, so "abc" returned a 500 that leaked a database error message.
  describe('malformed ids', () => {
    const bad = ['abc', '1.5', '-1', '0', '99999999999', '1;drop table users'];
    const routes: [string, (id: string) => request.Test][] = [
      ['DELETE /api/posts/:id', (id) => request(app).delete(`/api/posts/${id}`).set(auth(a.token))],
      ['PUT /api/business-brief/:id', (id) => request(app).put(`/api/business-brief/${id}`).set(auth(a.token)).send({ industry: 'x' })],
      ['DELETE /api/business-brief/:id', (id) => request(app).delete(`/api/business-brief/${id}`).set(auth(a.token))],
      ['DELETE /api/scheduled-posts/:id', (id) => request(app).delete(`/api/scheduled-posts/${id}`).set(auth(a.token))],
      ['PATCH /api/admin/users/:id', (id) => request(app).patch(`/api/admin/users/${id}`).set(auth(admin.token)).send({ name: 'x' })],
      ['DELETE /api/admin/users/:id', (id) => request(app).delete(`/api/admin/users/${id}`).set(auth(admin.token))],
    ];

    it.each(routes)('%s answers 404 without leaking SQL errors', async (_name, call) => {
      for (const id of bad) {
        const res = await call(encodeURIComponent(id));

        expect({ id, status: res.status }).toEqual({ id, status: 404 });
        expect(JSON.stringify(res.body)).not.toMatch(/invalid input|syntax|out of range|select |update |delete /i);
      }
    });

    it('still works for a valid id', async () => {
      expect((await request(app).put(`/api/business-brief/${briefId}`).set(auth(a.token)).send({ industry: 'Cafe' })).status).toBe(200);
    });
  });
});
