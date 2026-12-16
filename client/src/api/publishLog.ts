import apiClient from './client';
import { type Platform } from './brief';
import { type Page } from './pagination';

export type PublishLogEntry = {
  id: number;
  scheduled_post_id: number;
  platform: Platform;
  status: 'published' | 'failed';
  meta_post_id: string | null;
  error_message: string | null;
  published_at: string;
};

// Publish log fetch
// Asks the server for the list of published and failed posts.
export async function getPublishLog(params: { limit?: number; offset?: number } = {}): Promise<Page<PublishLogEntry>> {
  const res = await apiClient.get<{ publish_log: PublishLogEntry[]; total: number; has_more: boolean }>('/publish-log', { params });
  return { items: res.data.publish_log, total: res.data.total, hasMore: res.data.has_more };
}
