import db from '../db/connection';

export type AiUsageRecord = {
  userId: number | null;
  model: string;
  status: 'success' | 'failed';
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  durationMs: number;
  error?: string;
};

// Records one AI call. A failure to record is logged and swallowed: usage tracking must never break caption generation.
export async function recordAiUsage(r: AiUsageRecord): Promise<void> {
  try {
    await db('ai_usage').insert({
      user_id: r.userId,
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
