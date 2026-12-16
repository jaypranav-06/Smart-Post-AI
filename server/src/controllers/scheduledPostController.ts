import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import db from '../db/connection';
import { pageInfo, paginationFields } from '../pagination';

const createSchema = z.object({
  post_id: z.number().int().positive(),
  platform: z.enum(['instagram', 'facebook']),
  variation_index: z.number().int().min(0).max(2),
  scheduled_at: z.string().datetime({ message: 'scheduled_at must be a valid ISO 8601 datetime' }),
});

// Schedule time
// Saves a post with the date and time it should go out. The time must be in the future.
export async function createScheduledPost(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const data = createSchema.parse(req.body);

    if (new Date(data.scheduled_at) <= new Date()) {
      res.status(400).json({ error: 'scheduled_at must be in the future' });
      return;
    }

    const post = await db('generated_posts').where({ id: data.post_id, user_id: userId }).first();
    if (!post) {
      res.status(404).json({ error: 'Generated post not found' });
      return;
    }

    const [scheduled] = await db('scheduled_posts')
      .insert({
        user_id: userId,
        post_id: data.post_id,
        platform: data.platform,
        variation_index: data.variation_index,
        scheduled_at: data.scheduled_at,
        status: 'pending',
      })
      .returning('*');

    res.status(201).json({ scheduled_post: scheduled });
  } catch (err) {
    next(err);
  }
}

// status=pending → the upcoming queue (soonest first); status=past → sent/failed (most recent first);
// no status → everything, soonest first.
const listSchema = z.object({
  ...paginationFields,
  status: z.enum(['pending', 'past']).optional(),
});

export async function getScheduledPosts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const { limit, offset, status } = listSchema.parse(req.query);

    const base = () =>
      db('scheduled_posts as sp')
        .join('generated_posts as gp', 'sp.post_id', 'gp.id')
        .where('sp.user_id', userId)
        .modify((q) => {
          if (status === 'pending') q.where('sp.status', 'pending');
          if (status === 'past') q.whereIn('sp.status', ['sent', 'failed']);
        });
    const [{ count }] = await base().count('sp.id as count');
    const order = status === 'past' ? 'desc' : 'asc';

    const posts = await base()
      .orderBy([{ column: 'sp.scheduled_at', order }, { column: 'sp.id', order }])
      .limit(limit)
      .offset(offset)
      .select(
        'sp.id',
        'sp.post_id',
        'sp.platform',
        'sp.variation_index',
        'sp.scheduled_at',
        'sp.status',
        'sp.created_at',
        'gp.variations',
      );

    res.json({ scheduled_posts: posts, ...pageInfo(Number(count), { limit, offset }) });
  } catch (err) {
    next(err);
  }
}

const updateSchema = z.object({
  scheduled_at: z.string().datetime({ message: 'scheduled_at must be a valid ISO 8601 datetime' }),
});

// Moves a still-pending scheduled post to a new future time.
// Reschedule post
// Moves a scheduled post to a new date and time.
export async function updateScheduledPost(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const { id } = req.params;
    const data = updateSchema.parse(req.body);

    if (new Date(data.scheduled_at) <= new Date()) {
      res.status(400).json({ error: 'scheduled_at must be in the future' });
      return;
    }

    const existing = await db('scheduled_posts').where({ id, user_id: userId }).first();
    if (!existing) {
      res.status(404).json({ error: 'Scheduled post not found' });
      return;
    }

    // The status check is repeated in the update so a post the scheduler publishes meanwhile is never moved.
    const [updated] = await db('scheduled_posts')
      .where({ id, user_id: userId, status: 'pending' })
      .update({ scheduled_at: data.scheduled_at })
      .returning('*');
    if (!updated) {
      res.status(400).json({ error: 'Only pending posts can be rescheduled' });
      return;
    }

    res.json({ scheduled_post: updated });
  } catch (err) {
    next(err);
  }
}

// Cancel schedule
// Cancels a post that has not gone out yet.
export async function deleteScheduledPost(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const existing = await db('scheduled_posts').where({ id, user_id: userId }).first();
    if (!existing) {
      res.status(404).json({ error: 'Scheduled post not found' });
      return;
    }

    if (existing.status !== 'pending') {
      res.status(400).json({ error: 'Only pending posts can be cancelled' });
      return;
    }

    await db('scheduled_posts').where({ id, user_id: userId }).delete();
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}
