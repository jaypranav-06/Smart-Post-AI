import apiClient from './client';
import { type Platform } from './brief';
import { type Page } from './pagination';

export type ScheduleStatus = 'pending' | 'sent' | 'failed';

export type ScheduledPost = {
  id: number;
  post_id: number;
  platform: Platform;
  variation_index: number;
  scheduled_at: string;
  status: ScheduleStatus;
  created_at: string;
  variations: string[];
}

export type CreateSchedulePayload = {
  post_id: number;
  platform: Platform;
  variation_index: number;
  scheduled_at: string;
}

export async function schedulePost(payload: CreateSchedulePayload): Promise<ScheduledPost> {
  const res = await apiClient.post<{ scheduled_post: ScheduledPost }>('/scheduled-posts', payload);
  return res.data.scheduled_post;
}

// status=pending is the upcoming queue (soonest first); status=past is sent/failed (most recent first).
export async function getScheduledPosts(params: { status?: 'pending' | 'past'; limit?: number; offset?: number } = {}): Promise<Page<ScheduledPost>> {
  const res = await apiClient.get<{ scheduled_posts: ScheduledPost[]; total: number; has_more: boolean }>('/scheduled-posts', { params });
  return { items: res.data.scheduled_posts, total: res.data.total, hasMore: res.data.has_more };
}

// Moves a pending scheduled post to a new time.
export async function rescheduleScheduledPost(id: number, scheduledAt: string): Promise<ScheduledPost> {
  const res = await apiClient.patch<{ scheduled_post: ScheduledPost }>(`/scheduled-posts/${id}`, { scheduled_at: scheduledAt });
  return res.data.scheduled_post;
}

export async function cancelScheduledPost(id: number): Promise<void> {
  await apiClient.delete(`/scheduled-posts/${id}`);
}
