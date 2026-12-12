import request from 'supertest';
import app from './testServer';
import db from '../db/connection';

describe('Business Brief and Post Endpoints', () => {
  const userCreds = {
    name: 'Brief Test User',
    email: 'brieftest@example.com',
    password: 'Password123',
  };
  let token: string;
  let briefId: number;
  let postId: number;

  beforeAll(async () => {
    await db.migrate.latest();
    // Register user and get token
    const res = await request(app).post('/api/auth/register').send(userCreds);
    token = res.body.token;
  });

  afterAll(async () => {
    await db('users').where('email', userCreds.email).del();
    await db.destroy();
  });

  it('POST /api/business-brief — creates a new business brief', async () => {
    const res = await request(app)
      .post('/api/business-brief')
      .set('Authorization', `Bearer ${token}`)
      .send({
        business_name: 'Test Coffee Roasters',
        industry: 'Food & Beverage',
        target_audience: 'Coffee enthusiasts',
        preferred_tone: 'casual',
        platforms: ['instagram', 'facebook'],
        usp: 'Small-batch single origin roasts',
      });

    expect(res.status).toBe(201);
    expect(res.body.brief).toHaveProperty('id');
    expect(res.body.brief.business_name).toBe('Test Coffee Roasters');
    briefId = res.body.brief.id;
  });

  it('GET /api/business-brief — retrieves user briefs', async () => {
    const res = await request(app)
      .get('/api/business-brief')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.briefs)).toBe(true);
    expect(res.body.briefs.length).toBeGreaterThanOrEqual(1);
  });

  it('PUT /api/business-brief/:id — updates an existing brief', async () => {
    const res = await request(app)
      .put(`/api/business-brief/${briefId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        business_name: 'Updated Coffee Roasters',
        preferred_tone: 'formal',
      });

    expect(res.status).toBe(200);
    expect(res.body.brief.business_name).toBe('Updated Coffee Roasters');
    expect(res.body.brief.preferred_tone).toBe('formal');
  });

  it('DELETE /api/posts/:id — deletes a generated post', async () => {
    // Insert a dummy generated post directly
    const user = await db('users').where('email', userCreds.email).first();
    const [inserted] = await db('generated_posts')
      .insert({
        user_id: user.id,
        brief_id: briefId,
        platform: 'instagram',
        variations: JSON.stringify(['Post variation 1', 'Post variation 2', 'Post variation 3']),
      })
      .returning('*');

    postId = inserted.id;

    const res = await request(app)
      .delete(`/api/posts/${postId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Post deleted successfully');

    const check = await db('generated_posts').where('id', postId).first();
    expect(check).toBeUndefined();
  });

  it('DELETE /api/business-brief/:id — deletes a brief', async () => {
    const res = await request(app)
      .delete(`/api/business-brief/${briefId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Brief deleted successfully');

    const check = await db('business_briefs').where('id', briefId).first();
    expect(check).toBeUndefined();
  });
});

