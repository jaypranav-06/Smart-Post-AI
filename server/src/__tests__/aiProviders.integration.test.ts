import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['ai-providers@example.com'];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const geminiReply = (text: string) =>
  json({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 } });
const groqReply = (content: string) => json({ choices: [{ message: { content } }], usage: { total_tokens: 7 } });

// Answers each provider by URL, recording which were called.
function stubProviders(gemini: () => Response | Promise<Response>, groq: () => Response | Promise<Response>) {
  const called: string[] = [];
  jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
    const isGemini = String(url).includes('generativelanguage.googleapis.com');
    called.push(isGemini ? 'gemini' : 'groq');
    return isGemini ? gemini() : groq();
  });
  return called;
}

afterAll(() => db.destroy());

describe('Groq first, Gemini as backup', () => {
  let user: TestUser;
  let briefId: number;
  const saved = { gemini: process.env.GEMINI_API_KEY, groq: process.env.GROQ_API_KEY };

  beforeAll(async () => {
    await db.migrate.latest();
    user = await registerUser(emails[0]);
    briefId = await createBrief(user.token);
  });

  beforeEach(() => {
    process.env.GEMINI_API_KEY = 'gemini-test-key';
    process.env.GROQ_API_KEY = 'groq-test-key';
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await db('ai_usage').where({ user_id: user.id }).delete();
  });

  afterAll(async () => {
    process.env.GEMINI_API_KEY = saved.gemini;
    process.env.GROQ_API_KEY = saved.groq;
    await removeUsers(...emails);
  });

  const generate = () =>
    request(app).post('/api/posts/generate').set(auth(user.token)).send({ brief_id: briefId, platform: 'instagram', idea: 'bread' });
  const usage = () => db('ai_usage').where({ user_id: user.id }).orderBy('id').select('provider', 'purpose', 'status', 'error');

  it('uses Groq when it answers, without calling Gemini', async () => {
    const called = stubProviders(() => geminiReply('["x"]'), () => groqReply('["q1","q2","q3"]'));
    const res = await generate();
    expect(res.status).toBe(200);
    expect(res.body.variations).toEqual(['q1', 'q2', 'q3']);
    expect(called).toEqual(['groq']);
    expect(await usage()).toEqual([{ provider: 'groq', purpose: 'captions', status: 'success', error: null }]);
  });

  it.each([
    ['is rate limited', () => json({ error: { message: 'tokens per minute' } }, 429), /Groq rate limit reached \(per minute\)/],
    ['returns an HTTP error', () => json({}, 500), /Groq returned HTTP 500/],
    ['replies with something unusable', () => groqReply('no captions today'), /Groq reply was not a list of captions/],
    ['cannot be reached', () => Promise.reject(new Error('ECONNRESET')), /Could not reach Groq/],
  ])('falls back to Gemini when Groq %s', async (_label, groq, recorded) => {
    const called = stubProviders(() => geminiReply('["g1","g2","g3"]'), groq);
    const res = await generate();
    expect(res.status).toBe(200);
    expect(res.body.variations).toEqual(['g1', 'g2', 'g3']);
    expect(called).toEqual(['groq', 'gemini']);
    const rows = await usage();
    expect(rows.map((r) => [r.provider, r.status])).toEqual([['groq', 'failed'], ['gemini', 'success']]);
    expect(rows[0].error).toMatch(recorded);
  });

  it('shows admins the calls per provider, overall and per day', async () => {
    const admin = await registerUser('ai-providers-admin@example.com');
    await db('users').where({ id: admin.id }).update({ role: 'admin' });
    const statsFor = async () => (await request(app).get('/api/admin/stats').set(auth(admin.token))).body.ai_usage;
    const before = await statsFor();
    const count = (s: typeof before, p: string) => s.by_provider.find((x: { provider: string }) => x.provider === p);

    stubProviders(() => geminiReply('["g"]'), () => json({}, 500));
    await generate(); // Groq fails, Gemini answers

    const after = await statsFor();
    expect(count(after, 'groq')).toEqual({ provider: 'groq', calls: count(before, 'groq').calls + 1, failed: count(before, 'groq').failed + 1 });
    expect(count(after, 'gemini').calls).toBe(count(before, 'gemini').calls + 1);
    const today = after.activity[after.activity.length - 1];
    expect(today).toEqual(expect.objectContaining({ gemini: expect.any(Number), groq: expect.any(Number) }));
    expect(today.gemini + today.groq).toBe(today.calls);
    await removeUsers('ai-providers-admin@example.com');
  });

  it('uses only Groq when no Gemini key is set', async () => {
    process.env.GEMINI_API_KEY = '';
    const called = stubProviders(() => geminiReply('["g"]'), () => json({}, 500));
    expect((await generate()).status).toBe(502);
    expect(called).toEqual(['groq']);
  });

  it('goes straight to Gemini when no Groq key is set', async () => {
    process.env.GROQ_API_KEY = '';
    const called = stubProviders(() => geminiReply('["g1","g2","g3"]'), () => groqReply('["q"]'));
    expect((await generate()).status).toBe(200);
    expect(called).toEqual(['gemini']);
  });

  it("returns Gemini's error when both fail", async () => {
    stubProviders(() => json({ error: { message: 'quota' } }, 429), () => json({}, 500));
    const res = await generate();
    expect(res.status).toBe(429);
    expect(res.body.error).toMatch(/busy right now/);
  });

  it("shows Groq's daily-limit message when Groq is the only provider", async () => {
    process.env.GEMINI_API_KEY = '';
    stubProviders(() => geminiReply('["g"]'), () => json({ error: { message: 'requests per day (RPD)' } }, 429));
    const res = await generate();
    expect(res.status).toBe(429);
    expect(res.body.error).toMatch(/try again tomorrow/);
  });

  it('answers 503 when no provider is configured', async () => {
    process.env.GEMINI_API_KEY = '';
    process.env.GROQ_API_KEY = '';
    const res = await generate();
    expect(res.status).toBe(503);
  });

  it('sends a photo to Groq as an image URL', async () => {
    let sent: { messages: { content: unknown }[] } | undefined;
    jest.spyOn(global, 'fetch').mockImplementation(async (_url, init) => {
      sent = JSON.parse(String(init?.body));
      return groqReply('["a","b","c"]');
    });
    const image = 'data:image/png;base64,iVBORw0KGgo=';
    const res = await request(app).post('/api/posts/generate').set(auth(user.token)).send({ brief_id: briefId, platform: 'instagram', image });
    expect(res.status).toBe(200);
    expect(sent!.messages[1].content).toContainEqual({ type: 'image_url', image_url: { url: image } });
  });

  it('sends a photo to Gemini as inline image data when Gemini answers', async () => {
    process.env.GROQ_API_KEY = '';
    let sent: { contents: { parts: object[] }[] } | undefined;
    jest.spyOn(global, 'fetch').mockImplementation(async (_url, init) => {
      sent = JSON.parse(String(init?.body));
      return geminiReply('["a","b","c"]');
    });
    const image = 'data:image/png;base64,iVBORw0KGgo=';
    const res = await request(app).post('/api/posts/generate').set(auth(user.token)).send({ brief_id: briefId, platform: 'instagram', image });
    expect(res.status).toBe(200);
    expect(sent!.contents[0].parts).toContainEqual({ inline_data: { mime_type: 'image/png', data: 'iVBORw0KGgo=' } });
  });
});

describe('Tone check', () => {
  let user: TestUser;
  let other: TestUser;
  let briefId: number;
  const emailsTone = ['tone-user@example.com', 'tone-other@example.com'];
  const saved = process.env.GROQ_API_KEY;

  beforeAll(async () => {
    await db.migrate.latest();
    process.env.GROQ_API_KEY = 'groq-test-key';
    user = await registerUser(emailsTone[0]);
    other = await registerUser(emailsTone[1]);
    briefId = await createBrief(user.token);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    process.env.GROQ_API_KEY = saved;
    await db('ai_usage').whereIn('user_id', [user.id, other.id]).delete();
    await removeUsers(...emailsTone);
  });

  const check = (token: string, body: Record<string, unknown>) =>
    request(app).post('/api/posts/tone').set(auth(token)).send({ brief_id: briefId, platform: 'instagram', ...body });

  it.each([
    [9, 'On tone'],
    [6, 'Close'],
    [3, 'Off tone'],
  ])('scores %i as "%s" with feedback', async (score, verdict) => {
    jest.spyOn(global, 'fetch').mockResolvedValue(groqReply(JSON.stringify({ score, feedback: ['Use fewer exclamation marks', 'Mention the 4am bake'] })));
    const res = await check(user.token, { text: 'Fresh bread!!!' });
    expect(res.status).toBe(200);
    expect(res.body.tone).toEqual({ score, verdict, feedback: ['Use fewer exclamation marks', 'Mention the 4am bake'] });
  });

  it('records the call as a tone check', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(groqReply('{"score": 7, "feedback": "Good"}'));
    expect((await check(user.token, { text: 'Hello' })).body.tone.feedback).toEqual(['Good']);
    const row = await db('ai_usage').where({ user_id: user.id }).orderBy('id', 'desc').first();
    expect(row).toMatchObject({ purpose: 'tone', provider: 'groq', status: 'success' });
  });

  it.each([
    ['no score', '{"feedback": ["x"]}'],
    ['a score out of range', '{"score": 14, "feedback": []}'],
    ['not JSON', 'Looks fine to me'],
  ])('rejects a reply with %s', async (_label, content) => {
    jest.spyOn(global, 'fetch').mockResolvedValue(groqReply(content));
    const res = await check(user.token, { text: 'Hello' });
    expect(res.status).toBe(502);
    expect(res.body.error).toMatch(/tone check/);
  });

  it('needs some text', async () => {
    expect((await check(user.token, { text: '   ' })).status).toBe(400);
  });

  it("cannot use someone else's private brief", async () => {
    const spy = jest.spyOn(global, 'fetch');
    expect((await check(other.token, { text: 'Hello' })).status).toBe(404);
    expect(spy).not.toHaveBeenCalled();
  });

  it('needs a login', async () => {
    expect((await request(app).post('/api/posts/tone').send({ brief_id: briefId, platform: 'instagram', text: 'x' })).status).toBe(401);
  });
});
