// Live sweep of every API endpoint against the RUNNING server (npm run dev), including hostile input:
// malformed/oversized bodies, forged and stale tokens, concurrent sign-ups, over-long fields, unknown routes.
// It creates users named sweep-*@example.test in the dev
// database and deletes them when it finishes.   Run:  node e2e/api-sweep.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(root + '/server/package.json');
const jwt = req('jsonwebtoken'); const { Client } = req('pg');
const env = fs.readFileSync(root + '/server/.env', 'utf8');
const secret = env.match(/^JWT_SECRET=(.+)$/m)[1].trim();
const db = new Client({ connectionString: env.match(/^DATABASE_URL=(.+)$/m)[1].trim() }); await db.connect();
const BASE = process.env.E2E_API_BASE || 'http://localhost:4000';
const stamp = Date.now(), PW = 'Sweep-Pw-12345!';
const results = [];
const rec = (area, name, ok, detail = '') => { results.push({ area, name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  [${area}] ${name}${ok ? '' : '  — ' + detail}`); };
async function call(method, path, { token, body, raw, headers = {} } = {}) {
  const h = { ...headers }; if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined && !raw) h['Content-Type'] = 'application/json';
  const r = await fetch(BASE + path, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, headers: r.headers, text, json };
}
const isJson = (r) => (r.headers.get('content-type') || '').includes('application/json');
const noLeak = (r) => !/password_hash|node_modules|at \w+ \(|SELECT |INSERT |UPDATE |violates|invalid input syntax|syntax error|stack/i.test(r.text);
const email = (n) => `sweep-${n}-${stamp}@example.test`;
const mk = async (n, role = 'user') => { const r = await call('POST', '/api/auth/register', { body: { name: `Sweep ${n}`, email: email(n), password: PW } }); if (role === 'admin') { await db.query(`update users set role='admin' where id=$1`, [r.json.user.id]); const l = await call('POST', '/api/auth/login', { body: { email: email(n), password: PW } }); return { id: r.json.user.id, token: l.json.token }; } return { id: r.json.user.id, token: r.json.token }; };

try {
  // ───────────── A. service and protocol basics
  let r = await call('GET', '/health');
  rec('basics', 'GET /health → 200 JSON {status:ok}', r.status === 200 && r.json?.status === 'ok', r.text);
  rec('basics', '/health also reports database state', r.json && 'db' in r.json, 'liveness only; a dead database still says ok');
  r = await call('GET', '/api/does-not-exist');
  rec('basics', 'unknown /api route → 404 as JSON (not an HTML page)', r.status === 404 && isJson(r), `${r.status} ${r.headers.get('content-type')}`);
  r = await call('GET', '/definitely/not/here');
  rec('basics', 'unknown non-API path → 404', r.status === 404);
  r = await call('GET', '/health');
  rec('basics', 'does not advertise "X-Powered-By: Express"', !r.headers.get('x-powered-by'), r.headers.get('x-powered-by'));
  rec('basics', 'sends X-Content-Type-Options: nosniff', r.headers.get('x-content-type-options') === 'nosniff', String(r.headers.get('x-content-type-options')));
  r = await call('OPTIONS', '/api/posts', { headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } });
  rec('cors', 'preflight from the app origin is allowed', r.status < 300 && r.headers.get('access-control-allow-origin') === 'http://localhost:5173', `${r.status} ${r.headers.get('access-control-allow-origin')}`);
  r = await call('OPTIONS', '/api/posts', { headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
  rec('cors', 'preflight from another origin gets no allow-origin header', r.headers.get('access-control-allow-origin') !== 'https://evil.example' && r.headers.get('access-control-allow-origin') !== '*', String(r.headers.get('access-control-allow-origin')));

  // ───────────── B. request bodies
  r = await call('POST', '/api/auth/login', { raw: '{"email": "a@b.c", "password": ', headers: { 'Content-Type': 'application/json' } });
  rec('body', 'malformed JSON → 400 JSON, no internals', r.status === 400 && isJson(r) && noLeak(r), `${r.status} ${r.text.slice(0, 120)}`);
  r = await call('POST', '/api/auth/login', { raw: 'x'.repeat(2 * 1024 * 1024), headers: { 'Content-Type': 'application/json' } });
  rec('body', 'oversized body (2 MB) → 413, not 500', r.status === 413, `${r.status} ${r.text.slice(0, 100)}`);
  r = await call('POST', '/api/auth/login', { raw: JSON.stringify([1, 2, 3]), headers: { 'Content-Type': 'application/json' } });
  rec('body', 'JSON array instead of object → 400', r.status === 400 && noLeak(r), `${r.status} ${r.text.slice(0, 100)}`);
  r = await call('POST', '/api/auth/login', { raw: 'email=a@b.c&password=x', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  rec('body', 'form-encoded body → 400 (no crash)', r.status === 400 && noLeak(r), `${r.status} ${r.text.slice(0, 100)}`);
  r = await call('POST', '/api/auth/login', { raw: '', headers: { 'Content-Type': 'application/json' } });
  rec('body', 'empty body → 400', r.status === 400 && noLeak(r), `${r.status} ${r.text.slice(0, 100)}`);
  r = await call('POST', '/api/auth/login', { body: { email: { $ne: null }, password: { $ne: null } } });
  rec('body', 'NoSQL-style object injection in email/password → 400', r.status === 400, `${r.status}`);
  r = await call('POST', '/api/auth/login', { body: { email: "' OR 1=1 --@x.co", password: "' OR '1'='1" } });
  rec('body', 'SQL-injection strings → 400/401, nothing leaked', [400, 401].includes(r.status) && noLeak(r), `${r.status} ${r.text.slice(0, 100)}`);

  // ───────────── C. auth endpoints
  const A = await mk('a'); const B = await mk('b');
  r = await call('POST', '/api/auth/register', { body: { name: 'Dup', email: email('a').toUpperCase(), password: PW } });
  rec('auth', 'register: duplicate email in other case → 409', r.status === 409, String(r.status));
  const raceEmail = email('race');
  const race = await Promise.all(Array.from({ length: 8 }, () => call('POST', '/api/auth/register', { body: { name: 'Racer', email: raceEmail, password: PW } })));
  const codes = race.map((x) => x.status).sort();
  rec('auth', '8 simultaneous registrations of one email → exactly one 201, the rest 409 (no 500)', codes.filter((c) => c === 201).length === 1 && codes.every((c) => c === 201 || c === 409), codes.join(','));
  r = await call('POST', '/api/auth/register', { body: { name: 'x'.repeat(300), email: email('longname'), password: PW } });
  rec('auth', 'register with a 300-character name → 400 (not a 500 from the database)', r.status === 400 && noLeak(r), `${r.status} ${r.text.slice(0, 120)}`);
  r = await call('POST', '/api/auth/register', { body: { name: 'Ok', email: `${'a'.repeat(250)}@example.test`, password: PW } });
  rec('auth', 'register with a 250-character email local part → 400, not 500', r.status === 400 && noLeak(r), `${r.status} ${r.text.slice(0, 120)}`);
  r = await call('POST', '/api/auth/register', { body: { name: 'Pw', email: email('pwlong'), password: 'p'.repeat(5000) } });
  rec('auth', 'register with a 5000-character password → 400 (bcrypt truncates at 72 bytes)', r.status === 400, `${r.status}`);
  r = await call('POST', '/api/auth/login', { body: { email: email('a'), password: PW } });
  rec('auth', 'login → 200 {user, token}, no password_hash', r.status === 200 && r.json.token && r.json.user && !('password_hash' in r.json.user) && noLeak(r));
  const u1 = await call('POST', '/api/auth/login', { body: { email: email('a'), password: 'wrong-wrong' } });
  const u2 = await call('POST', '/api/auth/login', { body: { email: 'nobody-x@example.test', password: 'wrong-wrong' } });
  rec('auth', 'wrong password and unknown email are indistinguishable (same status and body)', u1.status === 401 && u2.status === 401 && u1.text === u2.text, `${u1.text} vs ${u2.text}`);
  r = await call('GET', '/api/auth/me', { token: A.token });
  rec('auth', 'GET /me → current user', r.status === 200 && r.json.user.email === email('a'));

  // ───────────── D. token handling
  const forge = (opts, payload = { id: A.id, name: 'x', email: email('a'), role: 'admin' }, key = secret) => jwt.sign(payload, key, opts);
  const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ id: A.id, role: 'admin' })).toString('base64url')}.`;
  for (const [name, token] of [['no token', undefined], ['"Bearer" with nothing', ''], ['garbage', 'not.a.jwt'], ['signed with the wrong secret', forge({}, undefined, 'wrong-secret')], ['expired', forge({ expiresIn: -10 })], ['alg=none (unsigned)', none]]) {
    r = await call('GET', '/api/posts', { token: token === '' ? undefined : token, headers: token === '' ? { Authorization: 'Bearer ' } : {} });
    rec('token', `${name} → 401`, r.status === 401 && noLeak(r), `${r.status}`);
  }
  r = await call('GET', '/api/admin/users', { token: forge({ expiresIn: '1h' }) });
  rec('token', 'a validly signed token claiming role=admin for a normal user is refused by /api/admin', r.status === 403, String(r.status));

  const ghost = await mk('ghost');
  await db.query('delete from users where id=$1', [ghost.id]);
  const ghostCalls = [['GET', '/api/auth/me'], ['GET', '/api/posts'], ['GET', '/api/posts/stats'], ['GET', '/api/business-brief'], ['GET', '/api/scheduled-posts'], ['GET', '/api/publish-log']];
  for (const [m, p] of ghostCalls) { r = await call(m, p, { token: ghost.token }); rec('token', `deleted user's token on ${m} ${p} → 401`, r.status === 401, `${r.status} ${r.text.slice(0, 80)}`); }
  r = await call('POST', '/api/business-brief', { token: ghost.token, body: { business_name: 'G', industry: 'x', target_audience: 'y', preferred_tone: 'casual', platforms: ['instagram'] } });
  rec('token', "deleted user's token cannot create data (no FK 500)", r.status === 401, `${r.status} ${r.text.slice(0, 100)}`);
  r = await call('PATCH', '/api/auth/profile', { token: ghost.token, body: { name: 'Zombie' } });
  rec('token', "deleted user's token on PATCH /profile → 401 (not 500)", r.status === 401, `${r.status} ${r.text.slice(0, 100)}`);

  // ───────────── E. briefs
  const brief = { business_name: 'Sweep Cafe', industry: 'Food & Beverage', target_audience: 'locals', preferred_tone: 'casual', platforms: ['instagram', 'facebook'] };
  r = await call('POST', '/api/business-brief', { token: A.token, body: brief });
  const briefId = r.json?.brief?.id;
  rec('brief', 'POST → 201 with the stored brief', r.status === 201 && briefId && r.json.brief.business_name === 'Sweep Cafe', `${r.status}`);
  r = await call('POST', '/api/business-brief', { token: A.token, body: { ...brief, business_name: 'x'.repeat(300) } });
  rec('brief', 'business_name of 300 chars → 400 (column is varchar(255))', r.status === 400 && noLeak(r), `${r.status} ${r.text.slice(0, 120)}`);
  r = await call('POST', '/api/business-brief', { token: A.token, body: { ...brief, industry: 'i'.repeat(300) } });
  rec('brief', 'industry of 300 chars → 400', r.status === 400 && noLeak(r), `${r.status} ${r.text.slice(0, 120)}`);
  r = await call('POST', '/api/business-brief', { token: A.token, body: { ...brief, usp: 'u'.repeat(50000) } });
  rec('brief', 'a 50,000-character usp is bounded (400)', r.status === 400, `${r.status}`);
  r = await call('POST', '/api/business-brief', { token: A.token, body: { ...brief, platforms: ['instagram', 'instagram', 'instagram'] } });
  rec('brief', 'duplicate platforms are rejected or de-duplicated', r.status === 400 || (r.status === 201 && r.json.brief.platforms.length === 1), `${r.status} ${JSON.stringify(r.json?.brief?.platforms)}`);
  r = await call('PUT', `/api/business-brief/${briefId}`, { token: A.token, body: { business_name: 'z'.repeat(300) } });
  rec('brief', 'PUT with an over-long field → 400', r.status === 400 && noLeak(r), `${r.status}`);
  r = await call('PUT', `/api/business-brief/${briefId}`, { token: A.token, body: { business_name: 'Sweep Cafe 2' } });
  rec('brief', 'PUT partial update → 200', r.status === 200 && r.json.brief.business_name === 'Sweep Cafe 2');
  r = await call('PUT', `/api/business-brief/${briefId}`, { token: A.token, body: {} });
  rec('brief', 'PUT with an empty body is harmless (200 or 400, never 500)', [200, 400].includes(r.status), String(r.status));
  r = await call('GET', '/api/business-brief', { token: B.token });
  rec('brief', "another user never sees A's briefs", r.status === 200 && r.json.briefs.length === 0);

  // ───────────── F. posts
  r = await call('POST', '/api/posts', { token: A.token, body: { brief_id: briefId, platform: 'instagram', text: 'API sweep: autumn menu' } });
  const post = r.json?.post;
  rec('posts', 'POST /posts → 201 with the text stored as the one version', r.status === 201 && post?.variations?.length === 1 && post.variations[0] === 'API sweep: autumn menu', `${r.status} ${r.text.slice(0, 150)}`);
  for (const [name, body] of [['unknown platform', { brief_id: briefId, platform: 'tiktok', text: 'x' }], ['string brief_id', { brief_id: 'x', platform: 'instagram', text: 'x' }], ['empty text', { brief_id: briefId, platform: 'instagram', text: '' }], ['text over 5000 chars', { brief_id: briefId, platform: 'facebook', text: 't'.repeat(5001) }], ['Instagram text over 2200 chars', { brief_id: briefId, platform: 'instagram', text: 't'.repeat(2201) }], ['missing body', {}]]) {
    r = await call('POST', '/api/posts', { token: A.token, body }); rec('posts', `create: ${name} → 400`, r.status === 400 && noLeak(r), String(r.status));
  }
  r = await call('POST', '/api/posts', { token: B.token, body: { brief_id: briefId, platform: 'instagram', text: 'x' } });
  rec('posts', "create with someone else's brief → 404", r.status === 404);
  if (post) {
    r = await call('GET', '/api/posts', { token: A.token });
    const mine = r.json?.posts?.find((p) => p.id === post.id);
    rec('posts', 'GET / lists the post', r.status === 200 && !!mine);
    r = await call('GET', '/api/posts/stats', { token: A.token });
    rec('posts', 'GET /stats counts it', r.status === 200 && r.json.posts_generated >= 1 && typeof r.json.posts_scheduled === 'number' && typeof r.json.posts_published === 'number');

    // ───────────── G. scheduling
    const at = (ms) => new Date(Date.now() + ms).toISOString();
    r = await call('POST', '/api/scheduled-posts', { token: A.token, body: { post_id: post.id, platform: 'instagram', variation_index: 0, scheduled_at: at(86400000) } });
    const sp = r.json?.scheduled_post;
    rec('schedule', 'POST → 201 pending', r.status === 201 && sp?.status === 'pending');
    r = await call('POST', '/api/scheduled-posts', { token: A.token, body: { post_id: post.id, platform: 'instagram', variation_index: 0, scheduled_at: at(-60000) } });
    rec('schedule', 'a time in the past → 400', r.status === 400);
    r = await call('POST', '/api/scheduled-posts', { token: A.token, body: { post_id: post.id, platform: 'instagram', variation_index: 0, scheduled_at: '2026-13-45T99:99:99Z' } });
    rec('schedule', 'an impossible date → 400', r.status === 400 && noLeak(r), `${r.status} ${r.text.slice(0, 100)}`);
    r = await call('POST', '/api/scheduled-posts', { token: A.token, body: { post_id: post.id, platform: 'facebook', variation_index: 0, scheduled_at: '9999-12-31T23:59:59.000Z' } });
    rec('schedule', 'a date in year 9999 is accepted or rejected cleanly (no 500)', [201, 400].includes(r.status), `${r.status} ${r.text.slice(0, 100)}`);
    if (r.status === 201) await call('DELETE', `/api/scheduled-posts/${r.json.scheduled_post.id}`, { token: A.token });
    r = await call('POST', '/api/scheduled-posts', { token: B.token, body: { post_id: post.id, platform: 'instagram', variation_index: 0, scheduled_at: at(86400000) } });
    rec('schedule', "scheduling someone else's post → 404", r.status === 404);
    r = await call('GET', '/api/scheduled-posts', { token: A.token });
    rec('schedule', 'GET lists with the variation text joined in', r.status === 200 && r.json.scheduled_posts.some((x) => x.id === sp.id && Array.isArray(x.variations)));
    r = await call('DELETE', `/api/scheduled-posts/${sp.id}`, { token: B.token });
    rec('schedule', "another user can't cancel it (404)", r.status === 404);
    r = await call('DELETE', `/api/scheduled-posts/${sp.id}`, { token: A.token });
    rec('schedule', 'DELETE → 204 no content', r.status === 204 && r.text === '');
    r = await call('DELETE', `/api/scheduled-posts/${sp.id}`, { token: A.token });
    rec('schedule', 'cancelling twice → 404', r.status === 404);

    // ───────────── H. publish log
    r = await call('GET', '/api/publish-log', { token: A.token });
    rec('publish-log', 'GET → 200 {publish_log: []}', r.status === 200 && Array.isArray(r.json.publish_log));

    // delete post
    r = await call('DELETE', `/api/posts/${post.id}`, { token: B.token });
    rec('posts', "another user can't delete the post (404)", r.status === 404);
    r = await call('DELETE', `/api/posts/${post.id}`, { token: A.token });
    rec('posts', 'DELETE → 200', r.status === 200);
  }
  r = await call('DELETE', `/api/business-brief/${briefId}`, { token: A.token });
  rec('brief', 'DELETE → 200', r.status === 200);

  // ───────────── I. profile
  r = await call('PATCH', '/api/auth/profile', { token: A.token, body: { name: 'n'.repeat(300) } });
  rec('profile', 'a 300-character name → 400 (not a database 500)', r.status === 400 && noLeak(r), `${r.status} ${r.text.slice(0, 100)}`);
  r = await call('PATCH', '/api/auth/profile', { token: A.token, body: { name: 'Sweep A2' } });
  rec('profile', 'rename → 200 with a fresh token', r.status === 200 && r.json.token && r.json.user.name === 'Sweep A2');
  r = await call('PATCH', '/api/auth/profile', { token: A.token, body: { email: email('b') } });
  rec('profile', "taking another account's email → 409", r.status === 409);

  // ───────────── J. password reset
  r = await call('POST', '/api/auth/forgot-password', { body: { email: email('a') } });
  rec('reset', 'forgot-password (known) → 200 generic', r.status === 200 && /If that email exists/.test(r.text));
  r = await call('POST', '/api/auth/forgot-password', { body: { email: 'nobody-here@example.test' } });
  rec('reset', 'forgot-password (unknown) → identical 200', r.status === 200 && /If that email exists/.test(r.text));
  r = await call('POST', '/api/auth/forgot-password', { body: { email: 'x'.repeat(400) + '@example.test' } });
  rec('reset', 'forgot-password with a 400-char email → 400/200, never 500', [200, 400].includes(r.status), String(r.status));
  await new Promise((s) => setTimeout(s, 800));
  const tok = (await db.query(`select token from password_reset_tokens t join users u on u.id=t.user_id where u.email=$1 order by t.id desc limit 1`, [email('a')])).rows[0]?.token;
  rec('reset', 'a reset token was stored for the known user', Boolean(tok));
  r = await call('POST', '/api/auth/reset-password', { body: { token: tok, password: 'p'.repeat(5000) } });
  rec('reset', 'reset with a 5000-char password → 400', r.status === 400, String(r.status));
  r = await call('POST', '/api/auth/reset-password', { body: { token: tok, password: 'New-Sweep-Pw-1!' } });
  rec('reset', 'reset with a valid token → 200', r.status === 200);
  r = await call('POST', '/api/auth/reset-password', { body: { token: tok, password: 'Again-Sweep-Pw-1!' } });
  rec('reset', 'the same token cannot be reused → 400', r.status === 400);
  r = await call('POST', '/api/auth/login', { body: { email: email('a'), password: 'New-Sweep-Pw-1!' } });
  rec('reset', 'login with the new password → 200', r.status === 200);

  // ───────────── K. admin
  const AD = await mk('admin', 'admin');
  r = await call('GET', '/api/admin/stats', { token: AD.token });
  rec('admin', 'GET /stats → totals and activity', r.status === 200 && typeof r.json.total_users === 'number' && Array.isArray(r.json.activity));
  r = await call('GET', '/api/admin/users', { token: AD.token });
  rec('admin', 'GET /users → list with posts_generated, no hashes', r.status === 200 && r.json.users.length > 0 && 'posts_generated' in r.json.users[0] && noLeak(r));
  r = await call('POST', '/api/admin/users', { token: AD.token, body: { name: 'n'.repeat(300), email: email('adm-long'), password: PW } });
  rec('admin', 'create user with a 300-char name → 400', r.status === 400 && noLeak(r), `${r.status} ${r.text.slice(0, 100)}`);
  r = await call('POST', '/api/admin/users', { token: AD.token, body: { name: 'Made', email: email('made'), password: PW, role: 'user' } });
  const madeId = r.json?.user?.id;
  rec('admin', 'POST /users → 201', r.status === 201 && madeId);
  r = await call('PATCH', `/api/admin/users/${madeId}`, { token: AD.token, body: { name: 'Made 2', role: 'admin' } });
  rec('admin', 'PATCH /users/:id → 200', r.status === 200 && r.json.user.role === 'admin');
  r = await call('PATCH', `/api/admin/users/${AD.id}`, { token: AD.token, body: { role: 'user' } });
  rec('admin', 'an admin cannot demote themselves → 400', r.status === 400);
  r = await call('DELETE', `/api/admin/users/${AD.id}`, { token: AD.token });
  rec('admin', 'an admin cannot delete themselves → 400', r.status === 400);
  r = await call('DELETE', `/api/admin/users/${madeId}`, { token: AD.token });
  rec('admin', 'DELETE /users/:id → 200', r.status === 200);
  r = await call('GET', '/api/admin/users', { token: A.token });
  rec('admin', 'a normal user gets 403', r.status === 403);

  // ───────────── K2. pagination contract
  for (const [name, path] of [['limit=0', '/api/posts?limit=0'], ['limit=101', '/api/posts?limit=101'], ['limit=abc', '/api/posts?limit=abc'], ['offset=-1', '/api/posts?offset=-1'], ['unknown status', '/api/scheduled-posts?status=sent'], ['unknown platform', '/api/posts?platform=tiktok'], ['publish-log limit=1000', '/api/publish-log?limit=1000'], ['admin users limit=0', '/api/admin/users?limit=0'], ['admin q too long', `/api/admin/users?q=${'x'.repeat(101)}`]]) {
    r = await call('GET', path, { token: AD.token }); rec('paging', `${name} → 400 with a reason (never silently clamped)`, r.status === 400 && noLeak(r) && /limit|offset|status|platform|q /i.test(r.text), `${r.status} ${r.text.slice(0, 100)}`);
  }
  r = await call('GET', '/api/admin/users?limit=1', { token: AD.token });
  rec('paging', 'admin users: limit=1 → one row plus total, limit, offset, has_more', r.status === 200 && r.json.users.length === 1 && r.json.total >= 2 && r.json.limit === 1 && r.json.offset === 0 && r.json.has_more === true, r.text.slice(0, 120));
  r = await call('GET', `/api/admin/users?q=${encodeURIComponent('%')}`, { token: AD.token });
  rec('paging', 'a "%" search matches literally, not as a wildcard (no user here has one)', r.status === 200 && r.json.total === 0, `${r.status} total=${r.json?.total}`);
  for (const path of ['/api/posts', '/api/scheduled-posts', '/api/publish-log']) { r = await call('GET', path, { token: A.token }); rec('paging', `${path} carries total/limit/offset/has_more`, r.status === 200 && ['total', 'limit', 'offset', 'has_more'].every((k) => k in r.json), r.text.slice(0, 100)); }

  // ───────────── L. every protected route refuses anonymous callers
  const protectedRoutes = [['GET', '/api/auth/me'], ['PATCH', '/api/auth/profile'], ['GET', '/api/business-brief'], ['POST', '/api/business-brief'], ['PUT', '/api/business-brief/1'], ['DELETE', '/api/business-brief/1'], ['POST', '/api/posts'], ['GET', '/api/posts'], ['GET', '/api/posts/stats'], ['DELETE', '/api/posts/1'], ['GET', '/api/scheduled-posts'], ['POST', '/api/scheduled-posts'], ['DELETE', '/api/scheduled-posts/1'], ['GET', '/api/publish-log'], ['GET', '/api/admin/stats'], ['GET', '/api/admin/users'], ['POST', '/api/admin/users'], ['PATCH', '/api/admin/users/1'], ['DELETE', '/api/admin/users/1']];
  const bad = []; for (const [m, p] of protectedRoutes) { const x = await call(m, p, m === 'GET' || m === 'DELETE' ? {} : { body: {} }); if (x.status !== 401) bad.push(`${m} ${p}→${x.status}`); }
  rec('access', `all ${protectedRoutes.length} protected routes return 401 without a token`, bad.length === 0, bad.join(' | '));
} catch (e) { console.error('SWEEP CRASHED:', e); process.exitCode = 1; }
finally {
  await db.query(`delete from users where email like $1`, [`sweep-%-${stamp}@example.test`]);
  const left = (await db.query(`select count(*) from users where email like 'sweep-%'`)).rows[0].count;
  await db.end();
  const bad = results.filter((x) => !x.ok);
  console.log(`\n${results.length - bad.length}/${results.length} API checks passed${bad.length ? `, ${bad.length} FAILED` : ''}   (sweep users left in DB: ${left})`);
}
