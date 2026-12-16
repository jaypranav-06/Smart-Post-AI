import db from '../db/connection';

export type AiProvider = 'gemini' | 'groq';
export type AiPurpose = 'captions' | 'tone';

export type AiUsageRecord = {
  userId: number | null;
  provider: AiProvider;
  purpose: AiPurpose;
  model: string;
  status: 'success' | 'failed';
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  durationMs: number;
  error?: string;
};

// Records one AI call. A failure to record is logged and swallowed: usage tracking must never break caption generation.
// HOW IT WORKS - AI usage log: saves which provider answered, if it worked, and how many tokens it used.
export async function recordAiUsage(r: AiUsageRecord): Promise<void> {
  try {
    await db('ai_usage').insert({
      user_id: r.userId,
      provider: r.provider,
      purpose: r.purpose,
      model: r.model,
      status: r.status,
      prompt_tokens: r.promptTokens ?? 0,
      completion_tokens: r.completionTokens ?? 0,
      total_tokens: r.totalTokens ?? (r.promptTokens ?? 0) + (r.completionTokens ?? 0),
      duration_ms: Math.round(r.durationMs),
      error: r.error ? r.error.slice(0, 500) : null,
    });
  } catch (err) {
    console.error('Could not record AI usage:', err instanceof Error ? err.message : err);
  }
}
