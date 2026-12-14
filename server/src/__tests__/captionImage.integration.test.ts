import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['caption-image@example.com'];
const tinyPng =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('Captions written for a photo', () => {
  let user: TestUser;
  let briefId: number;
  let sent: { model: string; messages: { role: string; content: unknown }[] }[];
  const savedKey = process.env.GROQ_API_KEY;

  beforeAll(async () => {
    await db.migrate.latest();
    process.env.GROQ_API_KEY = 'test-key';
    user = await registerUser(emails[0]);
    briefId = await createBrief(user.token);
  });

  beforeEach(() => {
    sent = [];
    jest.spyOn(global, 'fetch').mockImplementation(async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ choices: [{ message: { content: '["a","b","c"]' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    process.env.GROQ_API_KEY = savedKey;
    await db('ai_usage').where({ user_id: user.id }).delete();
    await removeUsers(...emails);
    await db.destroy();
  });

  const generate = (extra: Record<string, unknown>) =>
    request(app).post('/api/posts/generate').set(auth(user.token)).send({ brief_id: briefId, platform: 'instagram', idea: '', ...extra });

  it('sends the photo to the vision model and asks for captions that match it', async () => {
    const res = await generate({ image: tinyPng });
    expect(res.status).toBe(200);
    expect(res.body.variations).toEqual(['a', 'b', 'c']);

    const [body] = sent;
    expect(body.model).toBe(process.env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b');
    expect(body.messages[1].content).toEqual([
      expect.objectContaining({ type: 'text' }),
      { type: 'image_url', image_url: { url: tinyPng } },
    ]);
    expect(String(body.messages[0].content)).toMatch(/photo for the post is attached/);
  });

  it('keeps the text model and a plain prompt when there is no photo', async () => {
    expect((await generate({})).status).toBe(200);
    expect(sent[0].model).not.toBe('qwen/qwen3.8-27b');
    expect(typeof sent[0].messages[1].content).toBe('string');
  });

  it.each([
    ['a non-image data URL', 'data:text/html;base64,PGgxPmhpPC9oMT4='],
    ['a plain URL', 'https://example.com/photo.jpg'],
    ['an unsupported format', 'data:image/gif;base64,R0lGODlhAQABAAAAACw='],
  ])('rejects %s with 400 without calling the AI', async (_label, image) => {
    expect((await generate({ image })).status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it('accepts a photo far larger than the normal 100 KB body limit', async () => {
    const big = `data:image/jpeg;base64,${'A'.repeat(1_500_000)}`;
    expect((await generate({ image: big })).status).toBe(200);
  });

  it('still limits other routes to small bodies', async () => {
    const res = await request(app)
      .post('/api/posts')
      .set(auth(user.token))
      .send({ brief_id: briefId, platform: 'instagram', text: 'x'.repeat(200_000) });
    expect(res.status).toBe(413);
  });
});
