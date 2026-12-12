import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['share-admin@example.com', 'share-admin2@example.com', 'share-user@example.com', 'share-other@example.com'];
const body = {
  business_name: 'Team Brand',
  industry: 'Technology',
  target_audience: 'Everyone',
  preferred_tone: 'formal',
  platforms: ['instagram'],
};

describe('Sharing briefs across the team', () => {
  let admin: TestUser;
  let admin2: TestUser;
  let member: TestUser;
  let other: TestUser;

  async function makeAdmin(u: TestUser) {
    await db('users').where({ id: u.id }).update({ role: 'admin' });
    u.token = (await request(app).post('/api/auth/login').send({ email: u.email, password: u.password })).body.token;
  }

  beforeAll(async () => {
    await db.migrate.latest();
    [admin, admin2, member, other] = await Promise.all(emails.map((e) => registerUser(e)));
    await makeAdmin(admin);
    await makeAdmin(admin2);
  });

  afterAll(async () => {
    await removeUsers(...emails);
    await db.destroy();
  });

  const create = (u: TestUser, extra: object = {}) => request(app).post('/api/business-brief').set(auth(u.token)).send({ ...body, ...extra });

  it('briefs are private by default', async () => {
    const res = await create(admin);
    expect(res.status).toBe(201);
    expect(res.body.brief.is_shared).toBe(false);
    const list = await request(app).get('/api/business-brief').set(auth(member.token));
    expect(list.body.briefs.map((b: { id: number }) => b.id)).not.toContain(res.body.brief.id);
  });

  it('an admin can share a brief, and every account then lists it with the owner name', async () => {
    const { brief } = (await create(admin, { is_shared: true })).body;
    expect(brief.is_shared).toBe(true);
    for (const u of [member, other, admin2]) {
      const list = (await request(app).get('/api/business-brief').set(auth(u.token))).body.briefs;
      const found = list.find((b: { id: number }) => b.id === brief.id);
      expect(found).toBeDefined();
      expect(found.owner_name).toBe('Test User');
    }
  });

  it('a non-admin cannot share a brief, on create or update', async () => {
    expect((await create(member, { is_shared: true })).status).toBe(403);
    const own = (await create(member)).body.brief;
    const put = await request(app).put(`/api/business-brief/${own.id}`).set(auth(member.token)).send({ is_shared: true });
    expect(put.status).toBe(403);
    expect((await db('business_briefs').where({ id: own.id }).first()).is_shared).toBe(false);
  });

  it('a non-admin can send is_shared:false and edit their own brief normally', async () => {
    const own = (await create(member, { is_shared: false })).body.brief;
    const put = await request(app).put(`/api/business-brief/${own.id}`).set(auth(member.token)).send({ business_name: 'Renamed' });
    expect(put.status).toBe(200);
  });

  it('members can write posts for a shared brief but cannot edit or delete it', async () => {
    const { brief } = (await create(admin, { is_shared: true })).body;
    const gen = await request(app).post('/api/posts').set(auth(member.token)).send({ brief_id: brief.id, platform: 'instagram', text: 'Team announcement' });
    expect(gen.status).toBe(201);
    expect(gen.body.post.brief_id).toBe(brief.id);

    const put = await request(app).put(`/api/business-brief/${brief.id}`).set(auth(member.token)).send({ business_name: 'Hijacked' });
    const del = await request(app).delete(`/api/business-brief/${brief.id}`).set(auth(member.token));
    expect([put.status, del.status]).toEqual([404, 404]);
    expect((await db('business_briefs').where({ id: brief.id }).first()).business_name).toBe('Team Brand');
  });

  it('a private brief cannot be used by someone else to write a post', async () => {
    const { brief } = (await create(admin)).body;
    const gen = await request(app).post('/api/posts').set(auth(member.token)).send({ brief_id: brief.id, platform: 'instagram', text: 'Team announcement' });
    expect(gen.status).toBe(404);
  });

  it('another admin can edit and unshare a shared brief, but not a private one', async () => {
    const shared = (await create(admin, { is_shared: true })).body.brief;
    const priv = (await create(admin)).body.brief;

    const edit = await request(app).put(`/api/business-brief/${shared.id}`).set(auth(admin2.token)).send({ business_name: 'Edited by admin2', is_shared: false });
    expect(edit.status).toBe(200);
    expect(edit.body.brief.is_shared).toBe(false);

    const blocked = await request(app).put(`/api/business-brief/${priv.id}`).set(auth(admin2.token)).send({ business_name: 'Nope' });
    expect(blocked.status).toBe(404);
  });

  it('rejects a non-boolean is_shared', async () => {
    expect((await create(admin, { is_shared: 'yes' })).status).toBe(400);
  });
});
