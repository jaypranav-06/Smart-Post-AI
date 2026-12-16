import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import db from '../db/connection';

// Everything SmartPost stores about the signed-in user, as a JSON download (right of access / data portability).
// The password hash and reset tokens are left out: they are secrets, not the user's data.
// HOW IT WORKS - Download my data: collects the user's account, briefs, posts and AI calls into one JSON file (no password).
export async function exportMyData(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const [account, briefs, posts, schedules, publishLog, aiUsage] = await Promise.all([
      db('users').where({ id: userId }).select('id', 'name', 'email', 'role', 'created_at', 'updated_at').first(),
      db('business_briefs').where({ user_id: userId }).orderBy('id'),
      db('generated_posts').where({ user_id: userId }).orderBy('id'),
      db('scheduled_posts').where({ user_id: userId }).orderBy('id'),
      db('publish_log as l')
        .join('scheduled_posts as s', 's.id', 'l.scheduled_post_id')
        .where('s.user_id', userId)
        .select('l.*')
        .orderBy('l.id'),
      db('ai_usage')
        .where({ user_id: userId })
        .select('created_at', 'provider', 'purpose', 'model', 'status', 'total_tokens')
        .orderBy('id'),
    ]);

    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Disposition', `attachment; filename="smartpost-data-${date}.json"`);
    res.json({
      exported_at: new Date().toISOString(),
      account,
      business_briefs: briefs,
      posts,
      scheduled_posts: schedules,
      publish_log: publishLog,
      ai_usage: aiUsage,
    });
  } catch (err) {
    next(err);
  }
}

const deleteSchema = z.object({
  password: z.string().min(1, 'Enter your password to confirm').max(200),
});

// Permanently deletes the signed-in user and, through the database's cascades, their briefs, posts, schedules,
// publish log and reset tokens. AI usage rows stay (without the user) so the admin's totals remain accurate.
// HOW IT WORKS - Delete my account: checks the password, then deletes the user and everything linked to them.
export async function deleteMyAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const { password } = deleteSchema.parse(req.body);
    const user = await db('users').where({ id: userId }).first();
    if (!user) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    // An admin's briefs can be shared with everyone, so removing an admin is left to another admin.
    if (user.role === 'admin') {
      res.status(403).json({ error: 'Admin accounts cannot be deleted here. Ask another admin to remove it.' });
      return;
    }
    if (!(await bcrypt.compare(password, user.password_hash))) {
      // 400, not 401: the app signs the user out on any 401.
      res.status(400).json({ error: 'That password is not correct' });
      return;
    }
    await db('users').where({ id: userId }).delete();
    res.json({ message: 'Your account and all its data have been deleted' });
  } catch (err) {
    next(err);
  }
}
