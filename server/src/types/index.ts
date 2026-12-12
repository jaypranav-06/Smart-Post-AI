// Shared TypeScript types used across the server

export type PreferredTone = 'formal' | 'casual' | 'question-based';
export type Platform = 'instagram' | 'facebook';

export interface User {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  role: 'user' | 'admin';
  created_at: Date;
  updated_at: Date;
}

// Omit password_hash so it is never accidentally serialised to a response
export type SafeUser = Omit<User, 'password_hash'>;

export interface BusinessBrief {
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
  created_at: Date;
  updated_at: Date;
}

export interface GeneratedPost {
  id: number;
  user_id: number;
  brief_id: number;
  platform: Platform;
  variations: string[];
  created_at: Date;
}

export type ScheduleStatus = 'pending' | 'sent' | 'failed';

export interface ScheduledPost {
  id: number;
  user_id: number;
  post_id: number;
  platform: Platform;
  variation_index: number;
  scheduled_at: Date;
  status: ScheduleStatus;
  attempts: number;
  last_error: string | null;
  created_at: Date;
}

// Extend Express Request to carry the verified JWT payload
declare global {
  namespace Express {
    interface Request {
      user?: SafeUser;
    }
  }
}
