import db from '../db/connection';
import { Platform } from '../types';

export type PublishResult =
  | { success: true; metaPostId: string }
  | { success: false; error: string };

// Simulates publishing to Meta (Instagram/Facebook).
// In a real integration this would call the Meta Graph API:
//   POST /{ig-user-id}/media        → creates a container
//   POST /{ig-user-id}/media_publish → publishes it
// For now it generates a realistic-looking fake post ID and occasionally
// simulates a failure (10% of the time) to demonstrate error handling.
// HOW IT WORKS - Meta publishing simulated: no real post is sent to Instagram or Facebook.
// It makes a fake post id, and fails 10% of the time on purpose to show error handling.
export async function publishPost(
  scheduledPostId: number,
  platform: Platform,
  content: string,
): Promise<PublishResult> {
  await delay(300 + Math.random() * 400); // simulate network latency

  const failed = Math.random() < 0.1;

  if (failed) {
    const result: PublishResult = {
      success: false,
      error: 'Meta API error: (#10) Application does not have permission for this action',
    };
    await db('publish_log').insert({
      scheduled_post_id: scheduledPostId,
      platform,
      status: 'failed',
      meta_post_id: null,
      error_message: result.error,
    });
    return result;
  }

  const metaPostId = generateMetaPostId(platform);
  await db('publish_log').insert({
    scheduled_post_id: scheduledPostId,
    platform,
    status: 'published',
    meta_post_id: metaPostId,
    error_message: null,
  });

  console.log(`[Meta] Published to ${platform}: ${metaPostId} | "${content.slice(0, 60)}..."`);
  return { success: true, metaPostId };
}

export type PublishLogEntry = {
  id: number;
  scheduled_post_id: number;
  platform: Platform;
  status: 'published' | 'failed';
  meta_post_id: string | null;
  error_message: string | null;
  published_at: string;
};

export async function countPublishLog(userId: number): Promise<number> {
  const [{ count }] = await db('publish_log as pl')
    .join('scheduled_posts as sp', 'pl.scheduled_post_id', 'sp.id')
    .where('sp.user_id', userId)
    .count('pl.id as count');
  return Number(count);
}

export async function getPublishLog(userId: number, { limit, offset }: { limit: number; offset: number }): Promise<PublishLogEntry[]> {
  return db('publish_log as pl')
    .join('scheduled_posts as sp', 'pl.scheduled_post_id', 'sp.id')
    .where('sp.user_id', userId)
    .select(
      'pl.id',
      'pl.scheduled_post_id',
      'pl.platform',
      'pl.status',
      'pl.meta_post_id',
      'pl.error_message',
      'pl.published_at',
    )
    .orderBy([{ column: 'pl.published_at', order: 'desc' }, { column: 'pl.id', order: 'desc' }])
    .limit(limit)
    .offset(offset);
}

function generateMetaPostId(platform: Platform): string {
  const prefix = platform === 'instagram' ? '17' : '1';
  const digits = Array.from({ length: 16 }, () => Math.floor(Math.random() * 10)).join('');
  return `${prefix}${digits}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
