import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import db from '../db/connection';

// Limits: the varchar columns hold 255 characters, and free-text fields are bounded too.
const optionalText = (max: number) => z.string().max(max, `Must be at most ${max} characters`).optional().nullable();

const briefSchema = z.object({
  business_name: z.string().trim().min(1, 'Business name is required').max(120, 'Business name must be at most 120 characters'),
  industry: z.string().trim().min(1, 'Industry is required').max(100, 'Industry must be at most 100 characters'),
  target_audience: z.string().trim().min(1, 'Target audience is required').max(500, 'Target audience must be at most 500 characters'),
  preferred_tone: z.enum(['formal', 'casual', 'question-based']),
  platforms: z
    .array(z.enum(['instagram', 'facebook']))
    .min(1, 'Select at least one platform')
    .transform((list) => [...new Set(list)]),
  products_services: optionalText(1000),
  usp: optionalText(500),
  brand_personality: optionalText(255),
  content_goal: optionalText(255),
  // Only admins may change this; see assertCanShare.
  is_shared: z.boolean().optional(),
});

// Sharing makes a brief visible (and usable for generation) to every account, so it is an admin-only switch.
function canShare(req: Request): boolean {
  return req.user!.role === 'admin';
}

// A brief you may change: your own, or (as an admin) one that has been shared with the team.
// An admin still cannot touch another user's private brief.
async function findEditableBrief(req: Request, id: string | string[]) {
  const userId = req.user!.id;
  const brief = await db('business_briefs').where({ id }).first();
  if (!brief) return undefined;
  if (brief.user_id === userId) return brief;
  if (req.user!.role === 'admin' && brief.is_shared) return brief;
  return undefined;
}

// Business brief save
// Saves a new business brief (name, industry, audience, tone) for this user.
export async function createBrief(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const data = briefSchema.parse(req.body);
    if (data.is_shared !== undefined && data.is_shared !== false && !canShare(req)) {
      res.status(403).json({ error: 'Only admins can share a brief with the team' });
      return;
    }

    const [brief] = await db('business_briefs')
      .insert({ ...data, user_id: userId })
      .returning('*');

    res.status(201).json({ brief });
  } catch (err) {
    next(err);
  }
}

// Brief sharing
// Returns the user's own briefs plus any brief an admin has shared with everyone.
export async function getBriefs(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    // Your own briefs plus anything an admin has shared with the team.
    const briefs = await db('business_briefs as b')
      .leftJoin('users as u', 'u.id', 'b.user_id')
      .where('b.user_id', userId)
      .orWhere('b.is_shared', true)
      .orderBy('b.created_at', 'desc')
      .select('b.*', 'u.name as owner_name');
    res.json({ briefs });
  } catch (err) {
    next(err);
  }
}

// Business brief edit
// Updates a brief. Only the owner can edit it; shared briefs only by admins.
export async function updateBrief(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;

    // Partial update — only fields provided in the body are changed
    const data = briefSchema.partial().parse(req.body);

    const existing = await findEditableBrief(req, id);
    if (!existing) {
      res.status(404).json({ error: 'Brief not found' });
      return;
    }
    if (data.is_shared !== undefined && data.is_shared !== existing.is_shared && !canShare(req)) {
      res.status(403).json({ error: 'Only admins can change whether a brief is shared' });
      return;
    }

    const [updated] = await db('business_briefs')
      .where({ id: existing.id })
      .update({ ...data, updated_at: db.fn.now() })
      .returning('*');

    res.json({ brief: updated });
  } catch (err) {
    next(err);
  }
}

export async function deleteBrief(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;

    const existing = await findEditableBrief(req, id);
    if (!existing) {
      res.status(404).json({ error: 'Brief not found' });
      return;
    }

    await db('business_briefs').where({ id: existing.id }).del();
    res.json({ message: 'Brief deleted successfully' });
  } catch (err) {
    next(err);
  }
}
