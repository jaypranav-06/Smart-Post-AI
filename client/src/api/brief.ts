import apiClient from './client';

export type PreferredTone = 'formal' | 'casual' | 'question-based';
export type Platform = 'instagram' | 'facebook';

export type BusinessBrief = {
  id: number;
  user_id: number;
  business_name: string;
  industry: string;
  target_audience: string;
  preferred_tone: PreferredTone;
  platforms: Platform[];
  products_services: string | null;
  usp: string | null;
  brand_personality: string | null;
  content_goal: string | null;
  created_at: string;
  updated_at: string;
  /** An admin has shared this brief with every account. */
  is_shared: boolean;
  /** Name of the account that owns the brief (list endpoint only). */
  owner_name?: string | null;
}

export type BriefPayload = Omit<BusinessBrief, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'is_shared' | 'owner_name'> & {
  /** Admins only; the server rejects it from anyone else. */
  is_shared?: boolean;
  products_services?: string | null;
  usp?: string | null;
  brand_personality?: string | null;
  content_goal?: string | null;
};

export async function createBrief(payload: BriefPayload): Promise<BusinessBrief> {
  const res = await apiClient.post<{ brief: BusinessBrief }>('/business-brief', payload);
  return res.data.brief;
}

export async function getBriefs(): Promise<BusinessBrief[]> {
  const res = await apiClient.get<{ briefs: BusinessBrief[] }>('/business-brief');
  return res.data.briefs;
}

export async function updateBrief(id: number, payload: Partial<BriefPayload>): Promise<BusinessBrief> {
  const res = await apiClient.put<{ brief: BusinessBrief }>(`/business-brief/${id}`, payload);
  return res.data.brief;
}

export async function deleteBrief(id: number): Promise<void> {
  await apiClient.delete(`/business-brief/${id}`);
}
