import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { countPublishLog, getPublishLog } from '../services/metaService';
import { pageInfo, paginationFields } from '../pagination';

const listSchema = z.object(paginationFields);

// Publish log list
// Returns this user's publish results (published or failed, and why), newest first.
export async function listPublishLog(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const { limit, offset } = listSchema.parse(req.query);
    const [log, total] = await Promise.all([getPublishLog(userId, { limit, offset }), countPublishLog(userId)]);
    res.json({ publish_log: log, ...pageInfo(total, { limit, offset }) });
  } catch (err) {
    next(err);
  }
}
