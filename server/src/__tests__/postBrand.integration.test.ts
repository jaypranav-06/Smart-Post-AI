import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, insertPost, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['post-brand@example.com'];

describe('Brand on the post history', () => {
  let user: TestUser;
  let bakery: number;
  let cafe: number;

  beforeAll(async () => {
    await db.migrate.latest();
    user = await registerUser(emails[0]);
    bakery = await createBrief(user.token);
    cafe = await createBrief(user.token);
    await db('business_briefs').where({ id: cafe }).update({ business_name: 'Corner Cafe', preferred_tone: 'formal' });
    await insertPost(user.id, bakery, 'instagram');
    await insertPost(user.id, cafe, 'facebook');
  });

  afterAll(async () => {
    await removeUsers(...emails);
    await db.destroy();
  });

  const list = (query: Record<string, unknown> = {}) => request(app).get('/api/posts').query(query).set(auth(user.token));

  it('names the brand and tone each post was written for', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    const brands = res.body.posts.map((p: { brief_id: number; brief_name: string; brief_tone: string }) => [p.brief_id, p.brief_name, p.brief_tone]);
    expect(brands).toEqual(expect.arrayContaining([[bakery, 'Helper Bakery', 'casual'], [cafe, 'Corner Cafe', 'formal']]));
  });

  it('filters by brand, alone or with a platform', async () => {
    const cafeOnly = await list({ brief_id: cafe });
    expect(cafeOnly.body.total).toBe(1);
    expect(cafeOnly.body.posts[0].brief_name).toBe('Corner Cafe');

    expect((await list({ brief_id: cafe, platform: 'instagram' })).body.total).toBe(0);
    expect((await list({ brief_id: bakery, platform: 'instagram' })).body.total).toBe(1);
  });

  it('rejects a malformed brand id with 400', async () => {
    expect((await list({ brief_id: 'abc' })).status).toBe(400);
  });
});
