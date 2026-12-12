# SmartPost

> BSc Computer Science Final Year Project — a social media post writer and scheduler for small businesses.

## Folder structure

```
smartpost/
├── client/          # React + TypeScript + Tailwind (Vite)
├── server/          # Express + TypeScript + PostgreSQL (Knex)
├── package.json     # Root scripts — runs both apps concurrently
└── README.md
```

## Prerequisites

- Node.js ≥ 18
- PostgreSQL running locally (or a connection string to a hosted instance)

## 1 — First-time setup

```bash
# Install all dependencies (client + server)
npm run install:all

# Copy the server env template and fill in your values
cp server/.env.example server/.env
```

Edit `server/.env` and set:
- `DATABASE_URL` — your dev Postgres connection string
- `TEST_DATABASE_URL` — a separate DB used only by tests
- `JWT_SECRET` — generate one with: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

## 2 — Database setup

```bash
# Create the dev and test databases in psql first:
# CREATE DATABASE smartpost_dev;
# CREATE DATABASE smartpost_test;

# Run migrations
npm run migrate:latest --prefix server

# (Optional) Seed with sample users
npm run seed --prefix server
```

Seed credentials (dev only; the login page no longer has fill buttons, so type them in).
**Running the seed deletes every existing user and brief first, so never run it on a database with real data.**
| Email | Password |
|---|---|
| alice@example.com | password123 |
| bob@example.com | password456 |

## 3 — Run both apps

```bash
# Starts the API on :4000 and the React dev server on :5173 simultaneously
npm run dev
```

Or run them separately:

```bash
npm run dev:server   # API only  → http://localhost:4000
npm run dev:client   # UI only   → http://localhost:5173
```

## 4 — Run tests

```bash
npm run test:server
```

The integration tests require `TEST_DATABASE_URL` to be set. They run migrations automatically, so the test DB just needs to exist.

## Password-reset email (Gmail)

Reset emails need an SMTP account. Until one is configured, development just prints the reset link in the
server console (production logs an error and never prints the link).

1. Turn on **2-Step Verification** for the Google account: https://myaccount.google.com/security
2. Create an **App Password** at https://myaccount.google.com/apppasswords. Your normal password does not work over SMTP.
3. In `server/.env` set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER=<your gmail address>` and `SMTP_PASS=<the 16-character App Password>`. Keep this file out of git.
4. Verify it, and send yourself a real test email:

```bash
node server/scripts/check-smtp.js you@example.com
```

5. Restart the API (`npm run dev`) so it picks up the new values.

## API overview

All routes are under `/api` except `/health`. "Bearer" = send `Authorization: Bearer <token>`. Errors are always JSON
(`{ "error": "…" }`); validation errors also carry `details`.

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/health` | — | Liveness **and** database check (503 if Postgres is unreachable) |
| POST | `/api/auth/register` | — | Create an account (email is trimmed and lowercased) |
| POST | `/api/auth/login` | — | Log in, returns a JWT |
| GET | `/api/auth/me` | Bearer | Current user |
| PATCH | `/api/auth/profile` | Bearer | Change name and/or email (returns a fresh token) |
| POST | `/api/auth/forgot-password` | — | Request a reset link (always answers 200, so accounts can't be probed) |
| POST | `/api/auth/reset-password` | — | Set a new password with a valid, unused token |
| GET / POST | `/api/business-brief` | Bearer | List / create briefs |
| PUT / DELETE | `/api/business-brief/:id` | Bearer | Update / delete a brief |
| POST | `/api/posts` | Bearer | Save a post you wrote (`brief_id`, `platform`, `text`) |
| GET | `/api/posts` | Bearer | The user's posts, newest first |
| GET | `/api/posts/stats` | Bearer | Counts: created, scheduled, published |
| DELETE | `/api/posts/:id` | Bearer | Delete a post |
| GET / POST | `/api/scheduled-posts` | Bearer | List / schedule a post for a future time |
| DELETE | `/api/scheduled-posts/:id` | Bearer | Cancel a pending scheduled post |
| GET | `/api/publish-log` | Bearer | Publish attempts (publishing is **simulated**, see Status) |
| GET | `/api/admin/stats` | Admin | Platform totals, 14-day activity |
| GET / POST | `/api/admin/users` | Admin | List / create users |
| PATCH / DELETE | `/api/admin/users/:id` | Admin | Update / delete a user |

**Pagination.** `GET /api/posts`, `/api/scheduled-posts`, `/api/publish-log` and `/api/admin/users` take `?limit=` (1–100, default 50) and `?offset=` and answer with `total`, `limit`, `offset` and `has_more` next to the list. Bad values are a 400, never silently clamped. Lists are stable (ties are broken by id), so paging never repeats or skips a row. Filters run on the server: `posts?platform=instagram|facebook`, `scheduled-posts?status=pending|past` (upcoming soonest-first, past newest-first), `admin/users?q=` (name or email, plain-text match). `GET /api/business-brief` is not paginated: a user has a handful of briefs and the UI needs them all.

Check all of it against your running server with `npm run api:check`.

## Status

Sprints 1–4 are complete. Sprint 5 (publishing) is complete **as a simulation**: the queue, scheduler, publish log and
UI work, but no request is sent to Meta, so nothing is posted to a real Instagram or Facebook account. Live Meta
publishing needs a verified Meta business app.

## Testing

```bash
npm run test:server   # 255 server tests (needs the smartpost_test database)
npm run dev           # then, in another terminal:
npm run e2e           # browser checks (headless Chrome)
npm run api:check     # 110 live checks of every endpoint, including hostile input
```

See `e2e/README.md` for what each covers and what they create and clean up.

## Security notes

- Passwords are hashed with bcrypt (12 salt rounds) and limited to 72 bytes, the most bcrypt reads.
- The JWT (7-day expiry) is kept in the browser's `localStorage`, so the session survives a refresh. The trade-off: script injected into the page could read it. An httpOnly cookie would be stronger.
- On every request the server confirms the account still exists and takes the **role from the database, not the token**, so a deleted user or a demoted admin loses access immediately.
- `password_hash` is never returned by any endpoint, and the same message is returned for an unknown email and a wrong password.
- Unexpected server errors return only "Internal server error"; details go to the server log, never the response.
- Login, register and password-reset routes are rate limited per IP (30 per 15 minutes in production; looser in development, override with `AUTH_RATE_LIMIT_MAX`). The limiter is in memory, so it resets on restart.
- Responses carry `nosniff` / `X-Frame-Options` / `Referrer-Policy` headers and no `X-Powered-By`.
