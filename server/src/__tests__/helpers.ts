import request from 'supertest';
import app from './testServer';
import db from '../db/connection';

// Shared setup for the integration suites. Not a test file itself (testMatch is *.test.ts).

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export type TestUser = { id: number; token: string; email: string; password: string };

export async function registerUser(email: string, name = 'Test User', password = 'Password123'): Promise<TestUser> {
  const res = await request(app).post('/api/auth/register').send({ name, email, password });
  if (res.status !== 201) throw new Error(`registerUser(${email}) failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { id: res.body.user.id, token: res.body.token, email, password };
}

export async function createBrief(token: string): Promise<number> {
  const res = await request(app)
    .post('/api/business-brief')
    .set(auth(token))
    .send({
      business_name: 'Helper Bakery',
      industry: 'Food & Beverage',
      target_audience: 'Local families',
      preferred_tone: 'casual',
      platforms: ['instagram', 'facebook'],
    });
  if (res.status !== 201) throw new Error(`createBrief failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.brief.id;
}

export async function insertPost(userId: number, briefId: number, platform: 'instagram' | 'facebook' = 'instagram'): Promise<number> {
  const [post] = await db('generated_posts')
    .insert({
      user_id: userId,
      brief_id: briefId,
      platform,
      variations: JSON.stringify(['Variation one', 'Variation two', 'Variation three']),
    })
    .returning('id');
  return post.id;
}

// Case-insensitive so a regression that stores a mixed-case email is still cleaned up.
export async function removeUsers(...emails: string[]): Promise<void> {
  await db('users').whereRaw('lower(email) = any(?)', [emails.map((e) => e.toLowerCase())]).del();
}
