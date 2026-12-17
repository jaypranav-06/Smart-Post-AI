import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import db from '../db/connection';
import { AppError } from '../errors';
import { pageInfo, paginationFields } from '../pagination';
import { generateCaptions } from '../services/captionService';
import { checkTone } from '../services/toneService';
import { bestTimesFor } from '../services/bestTimeService';

// Instagram captions are capped at 2,200 characters; Facebook posts can be much longer.
const MAX_INSTAGRAM_CHARS = 2200;
const MAX_POST_CHARS = 5000;

const createSchema = z.object({
  brief_id: z.number().int().positive(),
  platform: z.enum(['instagram', 'facebook']),
  text: z.string().trim().min(1, 'Write something for the post').max(MAX_POST_CHARS, `Posts can be at most ${MAX_POST_CHARS} characters`),
});

// Saves a post the user wrote. It is stored as a one-item list of "variations" so scheduling and publishing
// (which pick a variation by index) work the same way for every post.
export async function createPost(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const data = createSchema.parse(req.body);

    if (data.platform === 'instagram' && data.text.length > MAX_INSTAGRAM_CHARS) {
      throw new AppError(400, `Instagram posts can be at most ${MAX_INSTAGRAM_CHARS} characters`);
    }

    // Your own brief, or one an admin has shared with the team.
    const brief = await db('business_briefs')
      .where({ id: data.brief_id })
      .andWhere((q) => q.where({ user_id: userId }).orWhere({ is_shared: true }))
      .first();

    if (!brief) {
      res.status(404).json({ error: 'Business brief not found' });
      return;
    }

    const variations = [data.text];
    const [post] = await db('generated_posts')
      .insert({
        user_id: userId,
        brief_id: data.brief_id,
        platform: data.platform,
        variations: JSON.stringify(variations),
      })
      .returning('*');

    res.status(201).json({ post: { ...post, variations } });
  } catch (err) {
    next(err);
  }
}

// Input limit
// Idea up to 500 characters, photo up to about 3 MB, at most 12 caption options.
const generateSchema = z.object({
  brief_id: z.number().int().positive(),
  platform: z.enum(['instagram', 'facebook']),
  idea: z.string().trim().max(500, 'Idea must be at most 500 characters').optional().default(''),
  // Captions already on screen; new suggestions are asked to differ from these.
  // UNIQUE 3: "More options" that don't repeat (up to 12 captions)
  avoid: z.array(z.string().max(5000)).max(12, 'You already have the maximum number of options').optional().default([]),
  // Optional photo for the post, already resized in the browser. About 3 MB of base64 is ~2.2 MB of image.
  // UNIQUE 4: Captions from a photo (only JPEG, PNG or WebP, max ~3 MB)
  image: z
    .string()
    .max(3_000_000, 'Image is too large. Please use a smaller photo.')
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/, 'Image must be a JPEG, PNG or WebP photo')
    .optional(),
});

// Drafts caption variants (with hashtags) for the user to pick from and edit. Nothing is saved here.
// Caption generate
// Load the brief, ask the AI for 3 captions, send them back to the browser.
export async function generatePosts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const data = generateSchema.parse(req.body);
    const brief = await db('business_briefs')
      .where({ id: data.brief_id })
      .andWhere((q) => q.where({ user_id: userId }).orWhere({ is_shared: true }))
      .first();
    if (!brief) {
      res.status(404).json({ error: 'Business brief not found' });
      return;
    }
    const variations = await generateCaptions(brief, data.platform, data.idea, { avoid: data.avoid, userId, image: data.image });
    res.json({ variations });
  } catch (err) {
    next(err);
  }
}

const toneSchema = z.object({
  brief_id: z.number().int().positive(),
  platform: z.enum(['instagram', 'facebook']),
  text: z.string().trim().min(1, 'Write or pick a caption first').max(MAX_POST_CHARS, `Posts can be at most ${MAX_POST_CHARS} characters`),
});

// Scores a draft against the brief's tone: a score out of 10, a verdict and short feedback. Nothing is saved.
// UNIQUE FEATURE: tone check endpoint (POST /api/posts/tone)
export async function checkPostTone(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const data = toneSchema.parse(req.body);
    const brief = await db('business_briefs')
      .where({ id: data.brief_id })
      .andWhere((q) => q.where({ user_id: userId }).orWhere({ is_shared: true }))
      .first();
    if (!brief) {
      res.status(404).json({ error: 'Business brief not found' });
      return;
    }
    res.json({ tone: await checkTone(brief, data.platform, data.text, userId) });
  } catch (err) {
    next(err);
  }
}

const bestTimesSchema = z.object({
  platform: z.enum(['instagram', 'facebook']),
  brief_id: z.coerce.number().int().positive().optional(),
});

// Suggested weekly posting times for a platform, tuned to the brief's industry when one is given.
export async function getBestTimes(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const { platform, brief_id } = bestTimesSchema.parse(req.query);
    let industry: string | undefined;
    if (brief_id) {
      const brief = await db('business_briefs')
        .where({ id: brief_id })
        .andWhere((q) => q.where({ user_id: userId }).orWhere({ is_shared: true }))
        .first('industry');
      if (!brief) {
        res.status(404).json({ error: 'Business brief not found' });
        return;
      }
      industry = brief.industry;
    }
    res.json(bestTimesFor(platform, industry));
  } catch (err) {
    next(err);
  }
}

const listSchema = z.object({
  ...paginationFields,
  platform: z.enum(['instagram', 'facebook']).optional(),
  brief_id: z.coerce.number().int().positive().optional(),
});

// Own data only
// Every query is filtered by the logged-in user's id.
export async function getPosts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const { limit, offset, platform, brief_id } = listSchema.parse(req.query);

    // Each post is joined to its brand brief so the history can say which brand voice it was written for.
    const filtered = () =>
      db('generated_posts as gp')
        .join('business_briefs as b', 'b.id', 'gp.brief_id')
        .where('gp.user_id', userId)
        .modify((q) => {
          if (platform) q.where('gp.platform', platform);
          if (brief_id) q.where('gp.brief_id', brief_id);
        });
    const [{ count }] = await filtered().count('gp.id as count');
    // id breaks ties between rows created in the same instant, so pages never skip or repeat a row
    const rows = await filtered()
      .select('gp.*', 'b.business_name as brief_name', 'b.preferred_tone as brief_tone')
      .orderBy([{ column: 'gp.created_at', order: 'desc' }, { column: 'gp.id', order: 'desc' }])
      .limit(limit)
      .offset(offset);

    // Each post carries its schedules so the history can show what is queued and let the user change the time.
    const schedules = rows.length
      ? await db('scheduled_posts')
          .whereIn('post_id', rows.map((p: { id: number }) => p.id))
          .andWhere({ user_id: userId })
          .orderBy([{ column: 'scheduled_at', order: 'asc' }, { column: 'id', order: 'asc' }])
          .select('id', 'post_id', 'platform', 'variation_index', 'scheduled_at', 'status')
      : [];
    const posts = rows.map((p: { id: number }) => ({
      ...p,
      schedules: schedules.filter((s: { post_id: number }) => s.post_id === p.id),
    }));

    res.json({ posts, ...pageInfo(Number(count), { limit, offset }) });
  } catch (err) {
    next(err);
  }
}

export async function getStats(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;

    const [{ count: postsGenerated }] = await db('generated_posts')
      .where({ user_id: userId })
      .count('id as count');

    const [{ count: postsScheduled }] = await db('scheduled_posts')
      .where({ user_id: userId, status: 'pending' })
      .count('id as count');

    const [{ count: postsPublished }] = await db('scheduled_posts')
      .where({ user_id: userId, status: 'sent' })
      .count('id as count');

    res.json({
      posts_generated: Number(postsGenerated),
      posts_scheduled: Number(postsScheduled),
      posts_published: Number(postsPublished),
    });
  } catch (err) {
    next(err);
  }
}

export async function deletePost(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const existing = await db('generated_posts').where({ id, user_id: userId }).first();
    if (!existing) {
      res.status(404).json({ error: 'Post not found' });
      return;
    }

    await db('generated_posts').where({ id, user_id: userId }).del();
    res.json({ message: 'Post deleted successfully' });
  } catch (err) {
    next(err);
  }
}
