import apiClient from './client';
import { type Platform } from './brief';
import { type Page } from './pagination';

export type Post = {
  id: number;
  user_id: number;
  brief_id: number;
  platform: Platform;
  variations: string[];
  created_at: string;
  // The brand brief the post was written for (set on the history list).
  brief_name?: string;
  brief_tone?: string;
  // Every time this post was scheduled, soonest first (pending, sent or failed).
  schedules?: PostSchedule[];
}

export type PostSchedule = {
  id: number;
  post_id: number;
  platform: Platform;
  variation_index: number;
  scheduled_at: string;
  status: 'pending' | 'sent' | 'failed';
}

export type PostPayload = {
  brief_id: number;
  platform: Platform;
  text: string;
}

export async function createPost(payload: PostPayload): Promise<Post> {
  const res = await apiClient.post<{ post: Post }>('/posts', payload);
  return res.data.post;
}

export async function getPosts(params: { limit?: number; offset?: number; platform?: Platform; brief_id?: number } = {}): Promise<Page<Post>> {
  const res = await apiClient.get<{ posts: Post[]; total: number; has_more: boolean }>('/posts', { params });
  return { items: res.data.posts, total: res.data.total, hasMore: res.data.has_more };
}

export async function deletePost(postId: number): Promise<void> {
  await apiClient.delete(`/posts/${postId}`);
}

export async function generatePosts(payload: {
  brief_id: number;
  platform: Platform;
  idea: string;
  avoid?: string[];
  // Photo for the post as a data URL; captions are written to match it.
  image?: string;
}): Promise<string[]> {
  const res = await apiClient.post<{ variations: string[] }>('/posts/generate', payload);
  return res.data.variations;
}

export type ToneCheck = {
  score: number;
  verdict: 'On tone' | 'Close' | 'Off tone';
  feedback: string[];
};

// Scores a draft against the brand's tone. Nothing is saved.
export async function checkTone(payload: { brief_id: number; platform: Platform; text: string }): Promise<ToneCheck> {
  const res = await apiClient.post<{ tone: ToneCheck }>('/posts/tone', payload);
  return res.data.tone;
}

// day: 0 = Sunday ... 6 = Saturday; time: "HH:MM", local to the person posting.
export type BestTimes = { windows: { day: number; time: string }[]; reason: string };

export async function getBestTimes(params: { platform: Platform; brief_id?: number }): Promise<BestTimes> {
  const res = await apiClient.get<BestTimes>('/posts/best-times', { params });
  return res.data;
}
