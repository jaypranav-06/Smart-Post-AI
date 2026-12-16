#!/usr/bin/env node
// Browser end-to-end checks for SmartPost.
//
//   npm run dev          (API on :4000 and client on :5173 must be running)
//   node e2e/run.mjs     set E2E_SHOTS=<dir> to save a screenshot of the History page
//
// It drives headless Chrome through the real UI. It creates its own users (e2e-*@example.test) in the dev
// database, seeds a little data for them, and deletes everything it created when it finishes.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { API, CLIENT, check, openPage, results, summary } from './lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stamp = Date.now();
const PW = 'E2e-Check-Pw-12345!';
const emails = { user: `e2e-user-${stamp}@example.test`, admin: `e2e-admin-${stamp}@example.test`, ui: `e2e-ui-${stamp}@example.test`, made: `e2e-made-${stamp}@example.test` };

// ── setup helpers ──────────────────────────────────────────────────────────
async function preflight() {
  for (const [name, url] of [['API', API.replace(/\/api$/, '/health')], ['client', CLIENT]]) {
    try { if (!(await fetch(url)).ok) throw new Error(String((await fetch(url)).status)); }
    catch (e) { console.error(`✗ ${name} is not reachable at ${url} (${e.message}). Start it with: npm run dev`); process.exit(2); }
  }
}

function dbUrl() {
  const env = fs.readFileSync(path.join(root, 'server/.env'), 'utf8');
  return env.match(/^DATABASE_URL=(.+)$/m)?.[1].trim();
}

const api = async (method, p, body, token) => {
  const res = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: res.status === 204 ? null : await res.json().catch(() => null) };
};

const fail = (e) => { console.error(e); process.exitCode = 1; };

// ── main ───────────────────────────────────────────────────────────────────
await preflight();
const requirePg = createRequire(path.join(root, 'server/package.json'));
const { Client } = requirePg('pg');
const db = new Client({ connectionString: dbUrl() });
await db.connect();
const q = (sql, params) => db.query(sql, params);

const pages = [];
const track = (p) => { pages.push(p); return p; };

try {
  // Users: a normal user with data, an admin, and a blank user (for empty states).
  const user = (await api('POST', '/auth/register', { name: 'E2E User', email: emails.user, password: PW })).body;
  const admin = (await api('POST', '/auth/register', { name: 'E2E Admin', email: emails.admin, password: PW })).body;
  const blank = (await api('POST', '/auth/register', { name: 'E2E Blank', email: emails.ui, password: PW })).body;
  await q(`update users set role='admin' where id=$1`, [admin.user.id]);
  const adminToken = (await api('POST', '/auth/login', { email: emails.admin, password: PW })).body.token; // role is in the JWT

  const brief = (await api('POST', '/business-brief', { business_name: 'Maple & Rye Bakery', industry: 'Food & Beverage', target_audience: 'Local families', preferred_tone: 'casual', platforms: ['instagram', 'facebook'], usp: 'Baked at 4am' }, user.token)).body.brief;
  const mkPost = async (platform, variations) => (await q(
    `insert into generated_posts(user_id, brief_id, platform, variations) values($1,$2,$3,$4) returning id`,
    [user.user.id, brief.id, platform, JSON.stringify(variations)],
  )).rows[0].id;
  const p1 = await mkPost('instagram', ['Fresh sourdough at 4am', 'Early birds get the best crust', 'Weekend plans? Start with a warm loaf']);
  const p2 = await mkPost('facebook', ['Holiday cakes open for orders', 'Baked to order', 'Planning a celebration?']);
  await mkPost('facebook', ['Disposable one', 'Disposable two', 'Disposable three']);
  const sched = async (post, platform, when, status) => (await q(`insert into scheduled_posts(user_id, post_id, platform, variation_index, scheduled_at, status) values($1,$2,$3,0,${when},$4) returning id`, [user.user.id, post, platform, status])).rows[0].id;
  await sched(p1, 'instagram', `now() + interval '2 days'`, 'pending');
  await sched(p1, 'instagram', `now() + interval '3 days'`, 'pending');
  const sent = await sched(p1, 'facebook', `now() - interval '1 day'`, 'sent');
  const failed = await sched(p2, 'facebook', `now() - interval '3 hours'`, 'failed');
  await q(`insert into publish_log(scheduled_post_id, platform, status, meta_post_id) values($1,'facebook','published','174307366690471438')`, [sent]);
  await q(`insert into publish_log(scheduled_post_id, platform, status, error_message) values($1,'facebook','failed','Simulated Meta API error')`, [failed]);

  // ── 1. Page audit: every route, desktop + phone ──────────────────────────
  console.log('\n— Page audit (console errors, uncaught exceptions, failed requests, horizontal overflow)');
  const plan = [
    [null, '/login'], [null, '/register'], [null, '/reset-password'], [null, '/privacy'], [user.token, '/privacy'],
    [user.token, '/dashboard'], [user.token, '/brief'], [user.token, '/create'], [user.token, '/history'], [user.token, '/schedule'], [user.token, '/profile'],
    [adminToken, '/admin'], [blank.token, '/history'], [blank.token, '/schedule'],
  ];
  for (const [vp, dims] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, mobile: true }]]) {
    for (const [token, route] of plan) {
      const pg = track(await openPage({ ...dims, token }));
      await pg.goto(route);
      await pg.sleep(900);
      const overflow = await pg.ev('document.documentElement.scrollWidth - innerWidth');
      const problems = [...pg.log.exceptions, ...pg.log.console, ...pg.log.http];
      check(`${vp.padEnd(7)} ${route.padEnd(15)} ${token ? (token === adminToken ? '(admin)' : token === blank.token ? '(blank)' : '(user) ') : '(anon) '} clean`, problems.length === 0 && overflow <= 0, JSON.stringify({ problems, overflow }));
      pg.close();
    }
  }

  // ── 2. Routing and access control ────────────────────────────────────────
  console.log('\n— Routing');
  {
    const pg = track(await openPage());
    await pg.goto('/dashboard');
    check('logged-out /dashboard redirects to /login', (await pg.path()) === '/login');
    await pg.goto('/nope-404');
    check('unknown URL does not render a blank page', (await pg.text()).length > 20);
    pg.close();
    const u = track(await openPage({ token: user.token }));
    await u.goto('/admin');
    check('normal user is kept out of /admin', (await u.path()) === '/dashboard');
    u.close();
  }

  // ── 3. Auth through the real forms ───────────────────────────────────────
  console.log('\n— Auth flows');
  {
    const pg = track(await openPage());
    await pg.goto('/register');
    check('register page has one <h1>', (await pg.ev(`document.querySelectorAll('h1').length`)) === 1);
    await pg.type('input[type=email]', emails.made); await pg.type('input[placeholder="Full Name"]', 'Made Here'); await pg.type('input[placeholder^="Password"]', PW);
    await pg.click('Sign up', 'button');
    check('register → /dashboard, greets by first name', await pg.waitFor(async () => (await pg.path()) === '/dashboard' && (await pg.has('Hey, Made.'))));
    await pg.goto('/dashboard');
    check('session survives a reload', (await pg.path()) === '/dashboard');
    await pg.click('More'); await pg.sleep(300); await pg.click('Log out');
    check('log out → /login', await pg.waitFor(async () => (await pg.path()) === '/login'));
    await pg.type('input[type=email]', emails.made.toUpperCase()); await pg.type('input[type=password]', PW);
    await pg.click('Log in', 'button[type=submit]');
    check('login works with an UPPER-case email', await pg.waitFor(async () => (await pg.path()) === '/dashboard'));
    await pg.click('More'); await pg.sleep(300); await pg.click('Log out');
    await pg.waitFor(async () => (await pg.path()) === '/login');
    await pg.type('input[type=email]', emails.made); await pg.type('input[type=password]', 'wrong-password-1');
    await pg.click('Log in', 'button[type=submit]'); await pg.sleep(1200);
    check('wrong password stays on /login with a visible error', (await pg.path()) === '/login' && (/Invalid credentials|incorrect/i.test(await pg.text())));
    await pg.click('Forgot password'); await pg.sleep(400);
    check('forgot-password panel opens', await pg.has('Enter your email'));
    pg.close();
  }

  // ── 4. Dashboard and navigation ──────────────────────────────────────────
  console.log('\n— Dashboard and navigation');
  {
    const pg = track(await openPage({ token: user.token }));
    await pg.goto('/dashboard');
    check('dashboard shows real stats (3 generated, 2 scheduled, 1 published)', (await pg.ev(`[...document.querySelectorAll('p')].filter(p => /^\\d+$/.test(p.innerText.trim())).map(p => p.innerText.trim()).slice(0, 3).join(',')`)) === '3,2,1');
    check('dashboard has a Your posts card', await pg.has('Your posts'));
    const cards = await pg.ev(`[...document.querySelectorAll('main a[href^="/"]')].map(b => Math.round(b.getBoundingClientRect().top))`);
    check('cards in the same row are top-aligned', cards.length >= 2 && Math.abs(cards[0] - cards[1]) <= 1 && cards.length === 4, JSON.stringify(cards));
    await pg.click('Your posts', 'main a');
    check('card → /history', await pg.waitFor(async () => (await pg.path()) === '/history'));
    check('sidebar lists History', await pg.has('History'));
    pg.close();

    const mob = track(await openPage({ width: 390, height: 844, mobile: true, token: user.token }));
    await mob.goto('/dashboard');
    const hrefs = await mob.ev(`[...document.querySelectorAll('nav[aria-label=Primary] a')].map(a => a.getAttribute('href'))`);
    check('phone nav has History and no Admin for a normal user', hrefs.includes('/history') && !hrefs.includes('/admin'), JSON.stringify(hrefs));
    for (const [href, text] of [['/history', 'Your posts'], ['/schedule', 'Scheduled Posts'], ['/brief', 'brief'], ['/create', 'Write a post'], ['/dashboard', 'Hey,']]) {
      await mob.ev(`document.querySelector('nav[aria-label=Primary] a[href="${href}"]').click()`); await mob.sleep(900);
      check(`phone nav → ${href}`, (await mob.path()) === href && (await mob.has(text)));
    }
    mob.close();
    const adm = track(await openPage({ width: 390, height: 844, mobile: true, token: adminToken }));
    await adm.goto('/dashboard');
    check('phone nav shows Admin for an admin', (await adm.ev(`!!document.querySelector('nav[aria-label=Primary] a[href="/admin"]')`)));
    adm.close();
  }

  // ── 5. History page ──────────────────────────────────────────────────────
  console.log('\n— History');
  {
    const pg = track(await openPage({ token: user.token }));
    const entries = () => pg.ev(`document.querySelectorAll('main ul > li').length`);
    await pg.goto('/history');
    check('lists all 3 posts', (await entries()) === 3);
    await pg.click('instagram', '[role=tab]'); await pg.sleep(900);
    check('Instagram filter → 1 post', (await entries()) === 1);
    await pg.click('facebook', '[role=tab]'); await pg.sleep(900);
    check('Facebook filter → 2 posts', (await entries()) === 2);
    await pg.click('all', '[role=tab]'); await pg.sleep(900);
    check('All filter → 3 posts', (await entries()) === 3);
    check('a collapsed card shows only its first version', !(await pg.has('Early birds get the best crust')));
    // Each version also has a "Schedule" toggle with aria-expanded, so pick the show-all button by its text.
    await pg.ev(`[...[...document.querySelectorAll('main ul > li')].find(l => l.innerText.includes('Fresh sourdough at 4am')).querySelectorAll('button[aria-expanded]')].find(b => /^Show /.test(b.innerText.trim())).click()`); await pg.sleep(300);
    if (process.env.E2E_SHOTS) await pg.shot(path.join(process.env.E2E_SHOTS, 'history-expanded.png'));
    check('expanding shows all versions of the post', (await pg.has('Early birds get the best crust')) && (await pg.has('Weekend plans?')));
    // delete the disposable post: cancel first, then confirm
    const del = (label) => pg.ev(`(() => { const li = [...document.querySelectorAll('main ul > li')].find(l => l.innerText.includes('Disposable one')); const b = [...li.querySelectorAll('button')].find(b => b.innerText.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);
    await del('Delete'); await pg.sleep(250);
    check('delete asks for confirmation', await pg.has('Delete this post?'));
    await del('Cancel'); await pg.sleep(250);
    check('cancelling keeps the post', (await entries()) === 3);
    await del('Delete'); await pg.sleep(250); await del('Yes, delete'); await pg.sleep(900);
    check('confirmed delete removes it', (await entries()) === 2 && !(await pg.has('Disposable one')));
    check('and it is gone server-side', (await api('GET', '/posts', null, user.token)).body.posts.length === 2);
    // error state + retry
    await pg.send('Network.setBlockedURLs', { urls: [`${CLIENT}/api/posts?limit=*`] }); // not a looser pattern: that would also block src/api/posts.ts in dev
    await pg.goto('/history');
    check("load failure shows \"Couldn't load\" instead of an empty library", (await pg.has("Couldn't load your posts")) && !(await pg.has('No posts yet')));
    await pg.send('Network.setBlockedURLs', { urls: [] });
    await pg.click('Try again'); await pg.sleep(1200);
    check('Try again recovers', (await entries()) === 2);
    pg.close();

    // A page's code failing to download (dev: its module file) must not leave a blank screen.
    const broken = track(await openPage({ token: user.token }));
    await broken.send('Network.setBlockedURLs', { urls: ['*/pages/HistoryPage*'] });
    await broken.goto('/history');
    check('a page chunk that fails to load shows a recovery screen, not a blank page', (await broken.has('Something went wrong loading this page')) && (await broken.has('Reload page')));
    broken.close();

    const empty = track(await openPage({ token: blank.token }));
    await empty.goto('/history');
    check('a user with no posts sees the empty state and a CTA', (await empty.has('No posts yet')) && (await empty.has('Write a post')));
    empty.close();
  }

  // ── 6. Schedule page ─────────────────────────────────────────────────────
  console.log('\n— Schedule');
  {
    const pg = track(await openPage({ token: user.token }));
    const cancels = () => pg.ev(`[...document.querySelectorAll('button')].filter(b => b.innerText.trim() === 'Cancel').length`);
    await pg.goto('/schedule');
    check('queue shows 2 cancellable pending posts', (await cancels()) === 2);
    await pg.click('Cancel', 'button'); await pg.sleep(1000);
    check('cancel removes one', (await cancels()) === 1);
    await pg.click('Published'); await pg.sleep(500);
    check('Published tab shows the Meta ID and the failure reason', (await pg.has('174307366690471438')) && (await pg.has('Simulated Meta API error')));
    await pg.send('Network.setBlockedURLs', { urls: [`${CLIENT}/api/scheduled-posts?*`] });
    await pg.goto('/schedule');
    check('load failure shows an error, not "No scheduled posts yet"', (await pg.has("Couldn't load your scheduled posts")) && !(await pg.has('No scheduled posts yet')));
    pg.close();
    const empty = track(await openPage({ token: blank.token }));
    await empty.goto('/schedule');
    check('empty state for a user with nothing scheduled', await empty.has('No scheduled posts yet'));
    empty.close();
  }

  // ── 7. Brief, profile ────────────────────────────────────────────────────
  console.log('\n— Brief and profile');
  {
    const pg = track(await openPage({ token: user.token }));
    await pg.goto('/brief');
    check('brief form loads saved values', (await pg.ev(`document.querySelector('input').value`)) === 'Maple & Rye Bakery');
    await pg.type('input', 'Maple & Rye Cafe');
    await pg.click('Update brief'); await pg.sleep(1300);
    check('brief edit saves', (await api('GET', '/business-brief', null, user.token)).body.briefs[0].business_name === 'Maple & Rye Cafe');
    await pg.goto('/brief');
    await pg.click('Add Brand'); await pg.sleep(400);
    check('"+ Add Brand" opens an empty form', (await pg.ev(`document.querySelector('input').value`)) === '');
    await pg.goto('/profile');
    await pg.type('input[type=text],input:not([type])', 'E2E Renamed');
    await pg.click('Save changes'); await pg.sleep(1300);
    check('profile name saves', (await api('GET', '/auth/me', null, user.token)).body.user.name === 'E2E Renamed');
    pg.close();
  }

  // ── 8. Admin ─────────────────────────────────────────────────────────────
  console.log('\n— Admin');
  {
    const pg = track(await openPage({ token: adminToken }));
    const rows = () => pg.ev(`[...document.querySelectorAll('tbody tr:not(figure tr)')].filter(r => r.innerText.trim() && !/No users/.test(r.innerText)).length`);
    await pg.goto('/admin');
    const n0 = await rows();
    check('lists users', n0 >= 4, `rows=${n0}`);
    await pg.type('input[placeholder^="Search"]', 'e2e-admin'); await pg.sleep(1200);
    check('search filters rows', (await rows()) === 1);
    await pg.type('input[placeholder^="Search"]', 'zzz-nope'); await pg.sleep(1200);
    check('no match shows the empty state', await pg.has('No users found'));
    await pg.type('input[placeholder^="Search"]', ''); await pg.sleep(1200);
    check('posts-per-day and AI-calls-per-provider charts each span 14 days', (await pg.ev(`[...document.querySelectorAll('figure[data-chart]')].map(f => f.querySelectorAll('[role=listitem]').length).join(',')`)) === '14,14');
    check('the AI chart has a Gemini / Groq legend', (await pg.ev(`[...document.querySelectorAll('figure[data-chart] [aria-label=Legend]')].map(l => l.innerText).join('|')`)).includes('Gemini'));
    check('AI calls are shown per provider', await pg.ev(`(t => t.includes('groq calls') && t.includes('gemini calls (backup)'))(document.body.innerText.toLowerCase())`));
    await pg.click('Add user', 'button'); await pg.sleep(400);
    const fill = async (name, email) => { await pg.type('input[placeholder="Full name"]', name); await pg.type('input[placeholder="Email"]', email); await pg.type('input[placeholder^="Password"]', PW); };
    await fill('Modal Made', emails.made.replace('e2e-made', 'e2e-modal').toUpperCase());
    await pg.clickLast(/^Add user$/); await pg.sleep(1200);
    check('admin can add a user (email stored lowercase)', (await rows()) === n0 + 1 && (await pg.has(emails.made.replace('e2e-made', 'e2e-modal'))));
    await pg.click('Add user', 'button'); await pg.sleep(400);
    await fill('Dup', emails.made.replace('e2e-made', 'e2e-modal'));
    await pg.clickLast(/^Add user$/); await pg.sleep(1000);
    check('a duplicate email shows an error and adds no row', (await pg.has('Email already in use')) && (await rows()) === n0 + 1);
    await pg.clickLast(/^Cancel$/); await pg.sleep(300);
    const rowBtn = (needle, label) => pg.ev(`(() => { const r = [...document.querySelectorAll('tbody tr:not(figure tr)')].find(r => r.innerText.includes(${JSON.stringify(needle)})); const b = r && [...r.querySelectorAll('button')].find(b => b.innerText.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);
    await rowBtn('e2e-modal', 'Edit'); await pg.sleep(400);
    await pg.type('input[placeholder="Full name"]', 'Modal Edited');
    await pg.clickLast(/^(Save|Update|Save changes)$/); await pg.sleep(1100);
    check('admin can edit a user', await pg.has('Modal Edited'));
    await rowBtn('e2e-modal', 'Delete'); await pg.sleep(300);
    check('delete asks for confirmation', await pg.has('Sure?'));
    await rowBtn('e2e-modal', 'Yes, delete'); await pg.sleep(1100);
    check('confirmed delete removes the user', (await rows()) === n0 && !(await pg.has('e2e-modal')));
    check('no Delete button on your own row', (await pg.ev(`(() => { const r = [...document.querySelectorAll('tbody tr:not(figure tr)')].find(r => r.innerText.includes('e2e-admin')); return ![...r.querySelectorAll('button')].some(b => b.innerText.trim() === 'Delete'); })()`)));
    pg.close();
    const mob = track(await openPage({ width: 390, height: 844, mobile: true, token: adminToken }));
    await mob.goto('/admin');
    const visible = await mob.ev(`[...document.querySelectorAll('tbody tr:not(figure tr)')][0] && [...document.querySelectorAll('tbody tr:not(figure tr)')][0].querySelectorAll('button').length > 0`);
    check('on a phone the admin can still reach Edit/Delete', visible);
    mob.close();
  }

  // ── 8a. Pagination ───────────────────────────────────────────────────────
  console.log('\n— Pagination ("Load more")');
  {
    const big = (await api('POST', '/auth/register', { name: 'E2E Paged', email: `e2e-paged-${stamp}@example.test`, password: PW })).body;
    const bigBrief = (await api('POST', '/business-brief', { business_name: 'Paged Cafe', industry: 'Food', target_audience: 'locals', preferred_tone: 'casual', platforms: ['instagram', 'facebook'] }, big.token)).body.brief;
    // 45 posts (30 instagram, 15 facebook), 25 past schedules, 25 publish-log rows
    await q(`insert into generated_posts(user_id, brief_id, platform, variations, created_at)
             select $1, $2, case when g % 3 = 0 then 'facebook' else 'instagram' end, '["post body","two","three"]', now() - (g || ' minutes')::interval from generate_series(1, 45) g`, [big.user.id, bigBrief.id]);
    const anchor = (await q(`select id from generated_posts where user_id=$1 limit 1`, [big.user.id])).rows[0].id;
    await q(`insert into scheduled_posts(user_id, post_id, platform, variation_index, scheduled_at, status)
             select $1, $2, 'instagram', 0, now() - (g || ' hours')::interval, case when g % 2 = 0 then 'sent' else 'failed' end from generate_series(1, 25) g`, [big.user.id, anchor]);
    await q(`insert into publish_log(scheduled_post_id, platform, status, meta_post_id, published_at)
             select sp.id, 'instagram', 'published', '17' || sp.id, now() - (sp.id % 1000 || ' minutes')::interval from scheduled_posts sp where sp.user_id=$1`, [big.user.id]);

    const pg = track(await openPage({ token: big.token }));
    const entries = () => pg.ev(`document.querySelectorAll('main ul > li').length`);
    await pg.goto('/history');
    check('History loads one page (20 of 45), not everything', (await entries()) === 20 && (await pg.has('Showing 20 of 45')));
    await pg.click('Load more'); await pg.sleep(900);
    check('Load more appends the next page (40 of 45)', (await entries()) === 40 && (await pg.has('Showing 40 of 45')));
    await pg.click('Load more'); await pg.sleep(900);
    check('the last page shows all 45 and the button disappears', (await entries()) === 45 && (await pg.has('Showing 45 of 45')) && !(await pg.has('Load more')));
    await pg.click('facebook', '[role=tab]'); await pg.sleep(1000);
    check('switching to Facebook restarts at page one, filtered on the server (15 posts)', (await entries()) === 15 && (await pg.has('Showing 15 of 15')) && !(await pg.has('Load more')));
    await pg.click('instagram', '[role=tab]'); await pg.sleep(1000);
    check('Instagram: 20 of 30, with more to load', (await entries()) === 20 && (await pg.has('Showing 20 of 30')));
    await pg.close();

    const sc = track(await openPage({ token: big.token }));
    await sc.goto('/schedule');
    check('Schedule: past posts are paged (Showing 20 of 25)', await sc.has('Showing 20 of 25'));
    await sc.click('Load more'); await sc.sleep(900);
    check('Schedule: Load more shows all 25 past posts', await sc.has('Showing 25 of 25'));
    await sc.click('Published'); await sc.sleep(500);
    check('Published tab is paged too (20 of 25) and the badge shows the real total', (await sc.has('Showing 20 of 25')) && (await sc.has('25')));
    await sc.click('Load more'); await sc.sleep(900);
    check('Published: Load more shows all 25', await sc.has('Showing 25 of 25'));
    await sc.close();
  }

  // ── 8b. Layout and alignment ─────────────────────────────────────────────
  console.log('\n— Layout and alignment');
  {
    const probe = `(() => {
      const R = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; };
      const side = document.querySelector('aside');
      const rows = side ? [...side.querySelectorAll('nav a, button[aria-haspopup]')].map((a) => ({ icon: R(a.querySelector('span.grid')), label: (l => l && getComputedStyle(l).display !== 'none' ? R(l) : null)(a.querySelector('span.hidden')), row: R(a) })) : [];
      const h1 = document.querySelector('main h1');
      return { sideW: side && Math.round(side.getBoundingClientRect().width), rows, h1: R(h1), h1fs: h1 && getComputedStyle(h1).fontSize, h1n: document.querySelectorAll('h1').length, mainR: R(document.querySelector('main')).r, vw: innerWidth };
    })()`;
    const one = (arr) => new Set(arr).size === 1;
    for (const [name, dims, sideW, labels] of [['desktop 1440px', { width: 1440, height: 900 }, 256, true], ['tablet 768px', { width: 768, height: 900 }, 72, false]]) {
      const side = track(await openPage({ ...dims, token: adminToken }));
      await side.goto('/dashboard');
      const d = await side.ev(probe);
      check(`${name}: sidebar is ${sideW}px${labels ? '' : ' (icon rail)'}`, d.sideW === sideW, `got ${d.sideW}`);
      check(`${name}: every sidebar icon sits in one column, in a 24px box`, one(d.rows.map((r) => r.icon.l)) && one(d.rows.map((r) => r.icon.w)) && d.rows[0].icon.w === 24, JSON.stringify(d.rows.map((r) => r.icon)));
      check(`${name}: every sidebar row is the same height`, one(d.rows.map((r) => r.row.h)), JSON.stringify(d.rows.map((r) => r.row.h)));
      if (labels) check(`${name}: every label starts at the same x`, one(d.rows.map((r) => r.label?.l)), JSON.stringify(d.rows.map((r) => r.label?.l)));
      await side.close();

      const lefts = [], tops = [], sizes = [];
      for (const [tok, rt] of [[user.token, '/dashboard'], [user.token, '/create'], [user.token, '/history'], [user.token, '/schedule'], [user.token, '/brief'], [user.token, '/profile']]) {
        const pg = track(await openPage({ ...dims, token: tok }));
        await pg.goto(rt);
        const x = await pg.ev(probe);
        check(`${name}: ${rt} has exactly one <h1> and fits the viewport`, x.h1n === 1 && x.mainR <= x.vw, JSON.stringify({ h1: x.h1n, mainR: x.mainR, vw: x.vw }));
        lefts.push(x.h1.l); tops.push(x.h1.t); if (rt !== '/dashboard') sizes.push(x.h1fs);
        await pg.close();
      }
      check(`${name}: all page titles share one left edge and one top`, one(lefts) && one(tops), JSON.stringify({ lefts, tops }));
      check(`${name}: standard page titles are one size`, one(sizes), JSON.stringify(sizes));
    }
    const pg = track(await openPage({ token: user.token }));
    await pg.goto('/history');
    check('the active page is marked aria-current in the sidebar', (await pg.ev(`document.querySelector('aside a[aria-current=page]')?.title`)) === 'History');
    await pg.click('More'); await pg.sleep(250);
    check('More opens a menu', await pg.has('Log out'));
    await pg.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' }); await pg.sleep(250);
    check('Escape closes the More menu', !(await pg.has('Log out')));
    await pg.click('More'); await pg.sleep(250);
    await pg.ev(`document.querySelector('main').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`); await pg.sleep(250);
    check('clicking elsewhere closes the More menu', !(await pg.has('Log out')));
    await pg.close();
  }

  // ── 8c. Icons ────────────────────────────────────────────────────────────
  console.log('\n— Icons');
  {
    const iconProbe = `(() => {
      const svgs = [...document.querySelectorAll('svg')];
      const problems = [];
      for (const s of svgs) {
        if (s.getAttribute('aria-hidden') !== 'true' && s.getAttribute('role') !== 'img') problems.push('svg is neither decorative nor labelled');
        if (s.getAttribute('stroke-width') !== '1.75') problems.push('stroke-width ' + s.getAttribute('stroke-width'));
        if (s.getAttribute('fill') !== 'none' || s.getAttribute('stroke') !== 'currentColor') problems.push('not an outline icon');
        const b = s.getBoundingClientRect();
        if (Math.abs(b.width - b.height) > 0.5) problems.push('not square: ' + b.width + 'x' + b.height);
      }
      const unnamed = [...document.querySelectorAll('a, button')].filter((e) => e.offsetParent !== null && !e.innerText.trim() && !e.getAttribute('aria-label') && !e.getAttribute('title')).length;
      const symbols = (document.body.innerText.match(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2190-\u21FF\u25CF\u2726]/gu) || []).join('');
      return { count: svgs.length, problems: [...new Set(problems)], unnamed, symbols };
    })()`;
    let total = 0;
    for (const [vp, dims] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, mobile: true }]]) {
      for (const [tok, rt] of [[user.token, '/dashboard'], [user.token, '/history'], [user.token, '/schedule'], [user.token, '/brief'], [user.token, '/profile'], [blank.token, '/history'], [adminToken, '/admin'], [null, '/login'], [null, '/register'], [null, '/reset-password']]) {
        const pg = track(await openPage({ ...dims, token: tok }));
        await pg.goto(rt);
        const r = await pg.ev(iconProbe);
        total += r.count;
        check(`${vp.padEnd(7)} ${rt.padEnd(15)} icons consistent, labelled, no emoji/symbol stand-ins (${r.count} svg)`, r.problems.length === 0 && r.unnamed === 0 && r.symbols === '', JSON.stringify(r));
        await pg.close();
      }
    }
    check('icons were actually found and checked', total > 40, `only ${total} svgs inspected`);
  }

  // ── 9. Generate → pick → save → schedule ─────────────────────────────────
  {
    console.log('\n— Generate captions → pick one → save → schedule');
    const pg = track(await openPage({ token: user.token }));
    // Fake the AI so the run is fast, free and does not use up the generation limit.
    await pg.mock('*/api/posts/generate*', { variations: ['Launching our holiday gingerbread loaf', 'Second caption option'] });
    await pg.mock('*/api/posts/tone*', { tone: { score: 8, verdict: 'On tone', feedback: ['Warm and friendly, like the brief asks'] } });
    await pg.goto('/create');
    await pg.type('textarea', 'holiday gingerbread loaf');
    const saveDisabled = () => pg.ev(`[...document.querySelectorAll('button[type=submit]')].find(b => b.innerText.includes('Save post'))?.disabled`);
    check('Save post is disabled before captions are generated', (await saveDisabled()) === true);
    check('a hint says to generate captions first', await pg.has('Generate captions first'));
    await pg.click('Generate captions');
    check('generated captions appear', await pg.waitFor(async () => pg.has('Second caption option'), 15000));
    check('Save post is enabled once captions are generated', (await saveDisabled()) === false);
    check('the create page says what is sent to the AI and links the privacy notice', (await pg.has('sent to Groq (or Google Gemini as backup)')) && (await pg.ev(`!!document.querySelector('main a[href="/privacy"]')`)));
    await pg.click('Launching our holiday gingerbread loaf', 'button');
    check('a selected caption offers a tone check', await pg.click('Check tone'));
    check('the tone check shows a score, verdict and feedback', await pg.waitFor(async () => (await pg.has('Tone 8/10 · On tone')) && pg.has('Warm and friendly'), 8000));
    await pg.click('Save post');
    check('the saved post appears with a schedule box', await pg.waitFor(async () => pg.has('Schedule this post'), 15000));
    check('the saved text is shown', await pg.has('Launching our holiday gingerbread loaf'));
    check('best times to post are suggested', await pg.waitFor(async () => pg.has('Best times to post'), 8000));
    check('three upcoming best times are offered', (await pg.ev(`[...document.querySelectorAll('p')].find(p => p.innerText === 'Best times to post').parentElement.querySelectorAll('button').length`)) === 3);
    // The custom date picker has quick picks; "Tomorrow 9 AM" is always in the future.
    check('a time can be picked', await pg.click('Tomorrow 9 AM'));
    await pg.click('Schedule', 'button');
    check('scheduling succeeds', await pg.waitFor(async () => pg.has('Scheduled successfully'), 15000));
    check('the new post appears in History', (await api('GET', '/posts', null, user.token)).body.posts.length === 3);
    pg.close();
  }
  // ── 10. Your data: download, delete account ──────────────────────────────
  {
    console.log('\n— Your data: download and delete account');
    const exported = await api('GET', '/auth/me/export', null, user.token);
    check('data download has the account, briefs and posts, and no password hash', exported.status === 200 && exported.body.account.email === emails.user && exported.body.posts.length >= 1 && !JSON.stringify(exported.body).includes('password_hash'));

    const goner = (await api('POST', '/auth/register', { name: 'E2E Goner', email: emails.made.replace('made', 'goner'), password: PW })).body;
    const pg = track(await openPage({ token: goner.token }));
    await pg.goto('/profile');
    check('the profile shows Your data with download and delete', (await pg.has('Download my data')) && (await pg.has('Delete my account')));
    await pg.click('Delete account');
    await pg.type('#delete-password', 'wrong-password');
    await pg.click('Permanently delete my account');
    check('a wrong password is refused and keeps you signed in', await pg.waitFor(async () => pg.has('not correct'), 8000) && (await pg.path()) === '/profile');
    await pg.type('#delete-password', PW);
    await pg.click('Permanently delete my account');
    check('deleting signs you out', await pg.waitFor(async () => (await pg.path()) === '/login', 8000));
    check('and the account is gone', (await api('GET', '/auth/me', null, goner.token)).status === 401);
    await pg.close();

    const adminPg = track(await openPage({ token: adminToken }));
    await adminPg.goto('/profile');
    check("an admin's profile says it can't be deleted there", await adminPg.has("Admin accounts can't be deleted here"));
    await adminPg.close();
  }
} catch (e) {
  fail(e);
} finally {
  await Promise.all(pages.map((p) => p.close()));
  // Everything cascades from users, so removing the e2e users removes briefs, posts, schedules and logs.
  await q(`delete from users where email like 'e2e-%@example.test'`).catch(fail);
  await db.end();
}

const { passed, total } = summary();
console.log(`\n${passed}/${total} checks passed`);
if (passed !== total || process.exitCode) process.exit(1);
