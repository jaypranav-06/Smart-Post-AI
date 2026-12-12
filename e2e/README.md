# Browser end-to-end checks

Drives headless Chrome through the real UI (no Playwright or Puppeteer — it talks to Chrome over the
DevTools protocol using Node's built-in `WebSocket`, so there is nothing to install).

```bash
npm run dev        # API :4000 and client :5173 must be running, with PostgreSQL up
npm run e2e        # browser checks through the real UI
```

**What it covers:** every route at desktop (1440px) and phone (390px) width with zero console errors, uncaught
exceptions, failed requests or horizontal overflow; routing and access control; register / login (any email
case) / logout / session reload; dashboard and navigation on desktop and phone; the History page (filter,
expand, delete with confirmation, empty state, load-failure and retry); "Load more" paging on History, Schedule and the Published tab (45 posts / 25 past schedules / 25 log rows seeded); the Schedule page (cancel, Published
tab, empty and load-failure states); brief and profile editing; layout and alignment (sidebar icon column and row heights, one shared title position and size, tablet icon rail, More-menu keyboard behaviour); and icons (every SVG outline, one stroke weight, decorative or labelled; every icon-only control named; no emoji or symbol stand-ins); and the admin console (search, add, edit,
delete, duplicate email, phone layout). It also checks that a page whose code fails to download shows a
recovery screen instead of a blank page.

**Requirements:** Node 22+ and Google Chrome (set `CHROME_PATH` if it is not in a standard location).
Override the URLs with `E2E_CLIENT_URL` / `E2E_API_URL`. `E2E_SHOTS=<dir>` saves a History screenshot.

**Data:** it runs against whatever database the dev server uses. It only creates users named
`e2e-*@example.test` (plus their briefs, posts and schedules) and deletes them when it finishes, even if a
check fails. If a run is killed hard, clear leftovers with
`delete from users where email like 'e2e-%@example.test';`.

**API sweep:** `npm run api:check` (`e2e/api-sweep.mjs`) exercises every endpoint over real HTTP against the running server, including malformed and oversized bodies, forged and stale tokens, concurrent sign-ups, over-long fields and unknown routes . It cleans up its `sweep-*@example.test` users.

The server's own tests (`npm run test:server`) are separate and use the `smartpost_test` database.
