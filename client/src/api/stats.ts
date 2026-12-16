import apiClient from './client';

export type Stats = {
  posts_generated: number;
  posts_scheduled: number;
  posts_published: number;
};

// Dashboard stats fetch
// Asks the server how many posts the user has written, scheduled and published.
export async function getStats(): Promise<Stats> {
  const res = await apiClient.get<Stats>('/posts/stats');
  return res.data;
}
