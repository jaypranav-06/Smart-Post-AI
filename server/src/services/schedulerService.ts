import db from '../db/connection';
import { publishPost } from './metaService';
import { Platform } from '../types';

type DuePost = {
  id: number;
  post_id: number;
  platform: Platform;
  variation_index: number;
  attempts: number;
};

// A post whose publishing throws (network down, Meta unreachable…) is retried on the next pass, but not forever:
// after this many failed attempts it is marked failed and the reason is written to the publish log.
export function maxPublishAttempts(): number {
  const configured = Number(process.env.SCHEDULER_MAX_ATTEMPTS);
  return Number.isInteger(configured) && configured > 0 ? configured : 3;
}

let schedulerTimer: NodeJS.Timeout | null = null;
let isProcessing = false;

// One scheduler pass: publish every pending post whose time has come.
// HOW IT WORKS - Scheduler: find posts whose time has come and publish them. Failed posts are retried up to 3 times.
export async function processDuePosts(): Promise<void> {
  // A slow pass must not overlap the next tick, or the same post could be published twice.
  if (isProcessing) return;
  isProcessing = true;

  try {
    const due: DuePost[] = await db('scheduled_posts')
      .where('status', 'pending')
      .where('scheduled_at', '<=', db.fn.now())
      .select('id', 'post_id', 'platform', 'variation_index', 'attempts');

    for (const sp of due) {
      // Per-post boundary: one post failing must not strand the ones after it. A post that throws
      // stays pending and is retried on the next pass, up to maxPublishAttempts().
      try {
        const post = await db('generated_posts').where({ id: sp.post_id }).first();
        const variations: string[] = post?.variations ?? [];
        const content = variations[sp.variation_index] ?? '';

        const result = await publishPost(sp.id, sp.platform, content);

        await db('scheduled_posts')
          .where({ id: sp.id })
          .update({ status: result.success ? 'sent' : 'failed' });

        if (result.success) {
          console.log(`Scheduler: published post ${sp.id} → Meta ID ${result.metaPostId}`);
        } else {
          console.warn(`Scheduler: failed to publish post ${sp.id}: ${result.error}`);
        }
      } catch (err) {
        await recordFailedAttempt(sp, err);
      }
    }
  } catch (err) {
    console.error('Scheduler error:', err);
  } finally {
    isProcessing = false;
  }
}

// Counts a failed attempt. Below the cap the post stays pending (retried next pass); at the cap it becomes
// failed and the reason is written to the publish log, so the user sees it on the Published tab.
async function recordFailedAttempt(sp: DuePost, err: unknown): Promise<void> {
  const reason = (err instanceof Error ? err.message : String(err)).slice(0, 500);
  const attempts = sp.attempts + 1;
  const giveUp = attempts >= maxPublishAttempts();

  try {
    await db('scheduled_posts')
      .where({ id: sp.id })
      .update({ attempts, last_error: reason, ...(giveUp ? { status: 'failed' } : {}) });

    if (giveUp) {
      await db('publish_log').insert({
        scheduled_post_id: sp.id,
        platform: sp.platform,
        status: 'failed',
        meta_post_id: null,
        error_message: `Gave up after ${attempts} attempts: ${reason}`,
      });
      console.error(`Scheduler: post ${sp.id} failed ${attempts} times, giving up:`, err);
    } else {
      console.error(`Scheduler: error publishing post ${sp.id} (attempt ${attempts} of ${maxPublishAttempts()}), will retry:`, err);
    }
  } catch (recordErr) {
    // The database itself is failing; leave the post pending and let the next pass try again.
    console.error(`Scheduler: could not record the failure for post ${sp.id}:`, recordErr, 'original error:', err);
  }
}

// HOW IT WORKS - Scheduler timer: runs the scheduler every 60 seconds.
export function startScheduler(): void {
  if (schedulerTimer) return;

  schedulerTimer = setInterval(processDuePosts, 60_000);
}

export function stopScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
