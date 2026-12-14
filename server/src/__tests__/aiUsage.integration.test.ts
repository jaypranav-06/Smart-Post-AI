import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import { auth, createBrief, registerUser, removeUsers, TestUser } from './helpers';

const emails = ['ai-usage-user@example.com', 'ai-usage-admin@example.com'];

// Stands in for Groq: one canned reply per call.
function stubGroq(reply: { ok: boolean; status?: number; content?: string; usage?: object } | 'network-error') {
  return jest.spyOn(global, 'fetch').mockImplementation(async () => {
    if (reply === 'network-error') throw new Error('getaddrinfo ENOTFOUND');
    return new Response(
      JSON.stringify({ choices: [{ message: { content: reply.content ?? '' } }], usage: reply.usage }),
      { status: reply.ok ? 200 : reply.status ?? 500, headers: { 'content-type': 'application/json' } },
    );
  });
}

describe('AI usage tracking', () => {
  let user: TestUser;
  let admin: TestUser;
  let briefId: number;
  const savedKey = process.env.GROQ_API_KEY;

  beforeAll(async () => {
    await db.migrate.latest();
    process.env.GROQ_API_KEY = 'test-key';
    user = await registerUser(emails[0]);
    admin = await registerUser(emails[1]);
    await db('users').where({ id: admin.id }).update({ role: 'admin' });
    briefId = await createBrief(user.token);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    process.env.GROQ_API_KEY = savedKey;
    await db('ai_usage').where({ user_id: user.id }).delete();
    await removeUsers(...emails);
    await db.destroy();
  });

  const generate = () =>
    request(app).post('/api/posts/generate').set(auth(user.token)).send({ brief_id: briefId, platform: 'instagram', idea: 'bread' });
  const rows = () => db('ai_usage').where({ user_id: user.id }).orderBy('id');

  it('records a successful call with its token counts', async () => {
    stubGroq({ ok: true, content: '["one","two","three"]', usage: { prompt_tokens: 120, completion_tokens: 80, total_tokens: 200 } });
    expect((await generate()).status).toBe(200);

    const [row] = await rows();
    expect(row).toMatchObject({ status: 'success', prompt_tokens: 120, completion_tokens: 80, total_tokens: 200, error: null });
  });

  it.each([
    ['an HTTP error from Groq', { ok: false, status: 401 } as const, /HTTP 401/],
    ['an unreachable Groq', 'network-error' as const, /Could not reach Groq/],
    ['a reply that is not captions', { ok: true, content: 'sorry, no' } as const, /not a list/],
  ])('records %s as a failed call', async (_label, reply, error) => {
    const before = (await rows()).length;
    stubGroq(reply);
    expect((await generate()).status).toBe(502);

    const after = await rows();
    expect(after).toHaveLength(before + 1);
    expect(after[after.length - 1].status).toBe('failed');
    expect(after[after.length - 1].error).toMatch(error);
  });

  it.each([
    ['daily', 'Rate limit reached for model `x` on requests per day (RPD): Limit 100, Used 100', /try again tomorrow/, /daily/],
    ['per-minute', 'Rate limit reached for model `x` on tokens per minute (TPM): Limit 8000, Used 7990', /wait a minute/, /per minute/],
  ])('turns a %s Groq rate limit into a friendly 429', async (_label, groqMessage, userMessage, recorded) => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { message: groqMessage, type: 'requests', code: 'rate_limit_exceeded' } }), { status: 429 }),
    );
    const res = await generate();
    expect(res.status).toBe(429);
    expect(res.body.error).toMatch(userMessage);

    const all = await rows();
    expect(all[all.length - 1]).toMatchObject({ status: 'failed' });
    expect(all[all.length - 1].error).toMatch(recorded);
    // Keep the per-user count used below unchanged.
    await db('ai_usage').where({ id: all[all.length - 1].id }).delete();
  });

  it('shows the totals to admins and the per-user count in the user list', async () => {
    const stats = await request(app).get('/api/admin/stats').set(auth(admin.token));
    expect(stats.status).toBe(200);
    expect(stats.body.ai_usage.total_calls).toBeGreaterThanOrEqual(4);
    expect(stats.body.ai_usage.failed_calls).toBeGreaterThanOrEqual(3);
    expect(stats.body.ai_usage.total_tokens).toBeGreaterThanOrEqual(200);
    expect(stats.body.ai_usage.calls_today).toBeGreaterThanOrEqual(4);

    const users = await request(app).get('/api/admin/users').query({ q: emails[0] }).set(auth(admin.token));
    expect(users.body.users[0].ai_calls).toBe(4);
  });

  it('keeps the usage rows when the user is deleted', async () => {
    const ids = (await rows()).map((r) => r.id);
    await removeUsers(emails[0]);
    const kept = await db('ai_usage').whereIn('id', ids);
    expect(kept).toHaveLength(4);
    expect(kept.every((r) => r.user_id === null)).toBe(true);
    await db('ai_usage').whereIn('id', ids).delete();
  });
});
