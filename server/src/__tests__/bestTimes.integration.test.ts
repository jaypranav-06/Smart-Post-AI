import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, registerUser, removeUsers, TestUser } from './helpers';
import { bestTimesFor } from '../services/bestTimeService';

const emails = ['best-times@example.com', 'best-times-other@example.com'];

describe('Best time to post', () => {
  let user: TestUser;
  let other: TestUser;
  let briefId: number;

  beforeAll(async () => {
    await db.migrate.latest();
    user = await registerUser(emails[0]);
    other = await registerUser(emails[1]);
    briefId = await createBrief(user.token); // Food & Beverage
  });

  afterAll(async () => {
    await removeUsers(...emails);
    await db.destroy();
  });

  const get = (token: string, query: Record<string, unknown>) => request(app).get('/api/posts/best-times').query(query).set(auth(token));

  it('gives platform times when there is no brief', async () => {
    const ig = await get(user.token, { platform: 'instagram' });
    const fb = await get(user.token, { platform: 'facebook' });
    expect(ig.status).toBe(200);
    expect(ig.body).toEqual(bestTimesFor('instagram'));
    expect(fb.body).toEqual(bestTimesFor('facebook'));
    expect(ig.body.windows).not.toEqual(fb.body.windows);
  });

  it("uses the brief's industry", async () => {
    const res = await get(user.token, { platform: 'instagram', brief_id: briefId });
    expect(res.status).toBe(200);
    expect(res.body.reason).toMatch(/lunch and dinner/);
  });

  it('every window is a valid day and 24-hour time', () => {
    for (const industry of [undefined, 'Food & Beverage', 'Retail & E-commerce', 'Health & Wellness', 'Professional Services', 'Technology', 'Education', 'Travel & Hospitality', 'Beauty & Fashion', 'Other']) {
      for (const platform of ['instagram', 'facebook'] as const) {
        const { windows, reason } = bestTimesFor(platform, industry);
        expect(windows.length).toBeGreaterThanOrEqual(3);
        expect(reason.length).toBeGreaterThan(10);
        for (const w of windows) {
          expect(w.day).toBeGreaterThanOrEqual(0);
          expect(w.day).toBeLessThanOrEqual(6);
          expect(w.time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
        }
      }
    }
  });

  it('falls back to the platform times for an unlisted industry', () => {
    expect(bestTimesFor('facebook', 'Other')).toEqual(bestTimesFor('facebook'));
  });

  it("rejects a bad platform and someone else's private brief", async () => {
    expect((await get(user.token, { platform: 'tiktok' })).status).toBe(400);
    expect((await get(other.token, { platform: 'instagram', brief_id: briefId })).status).toBe(404);
  });

  it('needs a login', async () => {
    expect((await request(app).get('/api/posts/best-times').query({ platform: 'instagram' })).status).toBe(401);
  });
});
