import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import db from '../db/connection';
import { emailField, nameField, passwordField } from '../validation';
import { escapeLike, pageInfo, paginationFields } from '../pagination';

// Admin stats
// Counts users, posts, scheduled and published posts, and AI calls for the admin dashboard.
export async function getStats(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const [{ count: totalUsers }] = await db('users').count('id as count');
    const [{ count: totalPosts }] = await db('generated_posts').count('id as count');
    const [{ count: totalScheduled }] = await db('scheduled_posts').count('id as count');
    const [{ count: totalPublished }] = await db('scheduled_posts').where({ status: 'sent' }).count('id as count');

    // Posts generated per day for the last 14 days
    const activity = await db('generated_posts')
      .select(db.raw("TO_CHAR(created_at, 'YYYY-MM-DD') as date"), db.raw('COUNT(*) as count'))
      .where('created_at', '>=', db.raw("NOW() - INTERVAL '14 days'"))
      .groupByRaw("TO_CHAR(created_at, 'YYYY-MM-DD')")
      .orderBy('date', 'asc');

    res.json({
      total_users: Number(totalUsers),
      total_posts: Number(totalPosts),
      total_scheduled: Number(totalScheduled),
      total_published: Number(totalPublished),
      activity: activity.map((r) => ({ date: String(r.date), count: Number(r.count) })),
      ai_usage: await aiUsageStats(),
    });
  } catch (err) {
    next(err);
  }
}

// AI usage (captions and tone checks): all-time and today's totals, calls per provider, and calls per day
// (split by provider) for the last 14 days.
async function aiUsageStats() {
  const totals = await db('ai_usage')
    .select(
      db.raw('COUNT(*) as calls'),
      db.raw("COUNT(*) FILTER (WHERE status = 'failed') as failed"),
      db.raw('COALESCE(SUM(total_tokens), 0) as tokens'),
      db.raw('COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE) as calls_today'),
      db.raw('COALESCE(SUM(total_tokens) FILTER (WHERE created_at >= CURRENT_DATE), 0) as tokens_today'),
      db.raw('COALESCE(AVG(duration_ms) FILTER (WHERE status = \'success\'), 0) as avg_ms'),
      db.raw('MIN(created_at) as since'),
    )
    .first();

  const daily = await db('ai_usage')
    .select(
      db.raw("TO_CHAR(created_at, 'YYYY-MM-DD') as date"),
      db.raw('COUNT(*) as calls'),
      db.raw("COUNT(*) FILTER (WHERE provider = 'gemini') as gemini"),
      db.raw("COUNT(*) FILTER (WHERE provider = 'groq') as groq"),
      db.raw('COALESCE(SUM(total_tokens), 0) as tokens'),
    )
    .where('created_at', '>=', db.raw("NOW() - INTERVAL '14 days'"))
    .groupByRaw("TO_CHAR(created_at, 'YYYY-MM-DD')")
    .orderBy('date', 'asc');

  // Calls per provider: Groq answers first, Gemini is the backup, so this shows how often the backup was needed.
  const providers = await db('ai_usage')
    .select('provider', db.raw('COUNT(*) as calls'), db.raw("COUNT(*) FILTER (WHERE status = 'failed') as failed"))
    .groupBy('provider');
  const byProvider = (['gemini', 'groq'] as const).map((provider) => {
    const row = providers.find((r) => r.provider === provider);
    return { provider, calls: Number(row?.calls ?? 0), failed: Number(row?.failed ?? 0) };
  });

  return {
    by_provider: byProvider,
    total_calls: Number(totals.calls),
    failed_calls: Number(totals.failed),
    total_tokens: Number(totals.tokens),
    calls_today: Number(totals.calls_today),
    tokens_today: Number(totals.tokens_today),
    avg_duration_ms: Math.round(Number(totals.avg_ms)),
    tracking_since: totals.since ? new Date(totals.since).toISOString() : null,
    activity: daily.map((r) => ({
      date: String(r.date),
      calls: Number(r.calls),
      gemini: Number(r.gemini),
      groq: Number(r.groq),
      tokens: Number(r.tokens),
    })),
  };
}

const listUsersSchema = z.object({
  ...paginationFields,
  q: z.string().trim().max(100, 'q must be at most 100 characters').optional(),
});

// Admin users list
// Lists users for the admin, with search and pages.
export async function getUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { limit, offset, q } = listUsersSchema.parse(req.query);

    // q matches name or email, case-insensitively, as plain text (no wildcards)
    const matching = () =>
      db('users').modify((qb) => {
        if (q) {
          const pattern = `%${escapeLike(q)}%`;
          qb.where((w) => w.whereILike('name', pattern).orWhereILike('email', pattern));
        }
      });
    const [{ count }] = await matching().count('id as count');
    type UserRow = { id: number; name: string; email: string; role: string; created_at: Date; updated_at: Date };
    const users: UserRow[] = await matching()
      .select('id', 'name', 'email', 'role', 'created_at', 'updated_at')
      .orderBy([{ column: 'created_at', order: 'desc' }, { column: 'id', order: 'desc' }])
      .limit(limit)
      .offset(offset);

    // Attach per-user post counts, for just the users on this page
    const postCounts = await db('generated_posts')
      .whereIn('user_id', users.map((u) => u.id))
      .select('user_id')
      .count('id as count')
      .groupBy('user_id');

    const countMap: Record<number, number> = {};
    for (const row of postCounts) {
      countMap[row.user_id as number] = Number(row.count);
    }

    // AI calls per user on this page
    const aiCalls = await db('ai_usage')
      .whereIn('user_id', users.map((u) => u.id))
      .select('user_id')
      .count('id as count')
      .groupBy('user_id');
    const aiMap: Record<number, number> = {};
    for (const row of aiCalls) {
      aiMap[row.user_id as number] = Number(row.count);
    }

    const result = users.map((u) => ({ ...u, posts_generated: countMap[u.id] ?? 0, ai_calls: aiMap[u.id] ?? 0 }));
    res.json({ users: result, ...pageInfo(Number(count), { limit, offset }) });
  } catch (err) {
    next(err);
  }
}

const createUserSchema = z.object({
  name: nameField,
  email: emailField('Invalid email'),
  password: passwordField,
  role: z.enum(['user', 'admin']).default('user'),
});

// Admin add user
// Lets an admin create a new account.
export async function createUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { name, email, password, role } = createUserSchema.parse(req.body);

    const existing = await db('users').where({ email }).first();
    if (existing) {
      res.status(409).json({ error: 'Email already in use' });
      return;
    }

    const password_hash = await bcrypt.hash(password, 12);
    const [user] = await db('users')
      .insert({ name, email, password_hash, role })
      .returning(['id', 'name', 'email', 'role', 'created_at', 'updated_at']);

    res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
}

const updateUserSchema = z.object({
  name: nameField.optional(),
  email: emailField('Invalid email').optional(),
  role: z.enum(['user', 'admin']).optional(),
  password: passwordField.optional(),
});

export async function updateUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const data = updateUserSchema.parse(req.body);

    if (Number(id) === req.user!.id && data.role && data.role !== 'admin') {
      res.status(400).json({ error: 'You cannot revoke your own admin role' });
      return;
    }

    if (data.email) {
      const conflict = await db('users').where({ email: data.email }).whereNot({ id }).first();
      if (conflict) {
        res.status(409).json({ error: 'Email already in use' });
        return;
      }
    }

    const update: Record<string, unknown> = { updated_at: db.fn.now() };
    if (data.name) update.name = data.name;
    if (data.email) update.email = data.email;
    if (data.role) update.role = data.role;
    if (data.password) update.password_hash = await bcrypt.hash(data.password, 12);

    const [user] = await db('users')
      .where({ id })
      .update(update)
      .returning(['id', 'name', 'email', 'role', 'created_at', 'updated_at']);

    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    res.json({ user });
  } catch (err) {
    next(err);
  }
}

// Admin delete user
// Lets an admin delete an account (not their own).
export async function deleteUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;

    if (Number(id) === req.user!.id) {
      res.status(400).json({ error: 'You cannot delete your own admin account' });
      return;
    }

    const deleted = await db('users').where({ id }).delete();
    if (!deleted) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    res.json({ message: 'User deleted' });
  } catch (err) {
    next(err);
  }
}
