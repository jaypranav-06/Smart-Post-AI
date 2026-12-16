import apiClient from './client';
import { type Page } from './pagination';

export type AdminUser = {
  id: number;
  name: string;
  email: string;
  role: 'user' | 'admin';
  posts_generated: number;
  ai_calls: number;
  created_at: string;
  updated_at: string;
};

export type AdminStats = {
  total_users: number;
  total_posts: number;
  total_scheduled: number;
  total_published: number;
  activity: { date: string; count: number }[];
  ai_usage: AiUsageStats;
};

export type AiProviderName = 'gemini' | 'groq';

// Calls to the AI (captions and tone checks; Gemini first, Groq as backup), counted from when tracking started.
export type AiUsageStats = {
  by_provider: { provider: AiProviderName; calls: number; failed: number }[];
  total_calls: number;
  failed_calls: number;
  total_tokens: number;
  calls_today: number;
  tokens_today: number;
  avg_duration_ms: number;
  tracking_since: string | null;
  activity: { date: string; calls: number; gemini: number; groq: number; tokens: number }[];
};

export async function fetchAdminStats(): Promise<AdminStats> {
  const res = await apiClient.get<AdminStats>('/admin/stats');
  return res.data;
}

// q searches name and email on the server.
export async function fetchAdminUsers(params: { q?: string; limit?: number; offset?: number } = {}): Promise<Page<AdminUser>> {
  const res = await apiClient.get<{ users: AdminUser[]; total: number; has_more: boolean }>('/admin/users', { params });
  return { items: res.data.users, total: res.data.total, hasMore: res.data.has_more };
}

export async function adminCreateUser(data: {
  name: string;
  email: string;
  password: string;
  role: 'user' | 'admin';
}): Promise<AdminUser> {
  const res = await apiClient.post<{ user: AdminUser }>('/admin/users', data);
  return res.data.user;
}

export async function adminUpdateUser(
  id: number,
  data: { name?: string; email?: string; role?: 'user' | 'admin'; password?: string },
): Promise<AdminUser> {
  const res = await apiClient.patch<{ user: AdminUser }>(`/admin/users/${id}`, data);
  return res.data.user;
}

export async function adminDeleteUser(id: number): Promise<void> {
  await apiClient.delete(`/admin/users/${id}`);
}
