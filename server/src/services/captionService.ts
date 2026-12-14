import { AppError } from '../errors';
import { recordAiUsage } from './aiUsageService';

const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

export type CaptionBrief = {
  business_name: string;
  industry: string;
  target_audience: string;
  preferred_tone: string;
  products_services?: string | null;
  usp?: string | null;
  brand_personality?: string | null;
  content_goal?: string | null;
};

// Token counts Groq sends back with every reply.
type GroqUsage = { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };

// Asks Groq (OpenAI-compatible chat API) for caption variants (hashtags included) written in the brief's voice.
export type CaptionOptions = {
  // Captions already shown, so a "more options" request returns new angles instead of repeats.
  avoid?: string[];
  count?: number;
  // Who asked, for the admin's AI usage figures.
  userId?: number;
};

export async function generateCaptions(
  brief: CaptionBrief,
  platform: 'instagram' | 'facebook',
  idea: string,
  { avoid = [], count = 3, userId }: CaptionOptions = {},
): Promise<string[]> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new AppError(503, 'Caption generation is not configured (missing GROQ_API_KEY)');

  const limit = platform === 'instagram' ? 2200 : 5000;
  const style = platform === 'instagram'
    ? 'Instagram: emoji-friendly, punchy, end with 5-8 relevant hashtags.'
    : 'Facebook: conversational, slightly longer, end with 2-3 relevant hashtags.';

  const system = [
    'You write social media captions for small businesses.',
    `Business: ${brief.business_name} (${brief.industry}). Audience: ${brief.target_audience}.`,
    `Tone: ${brief.preferred_tone}.`,
    brief.products_services && `Products/services: ${brief.products_services}`,
    brief.usp && `Unique selling point: ${brief.usp}`,
    brief.brand_personality && `Brand personality: ${brief.brand_personality}`,
    brief.content_goal && `Content goal: ${brief.content_goal}`,
    style,
    `Each caption must be under ${limit} characters. Never invent prices, dates or facts not in the idea.`,
    `Reply with ONLY a JSON array of ${count} distinct caption strings, no commentary.`,
  ].filter(Boolean).join('\n');

  const userPrompt = [
    idea ? `Post idea: ${idea}` : 'Write general promotional posts for this business.',
    avoid.length > 0 &&
      `These captions were already suggested. Write ${count} new ones with clearly different angles, openings and wording:\n${avoid.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');

  // Every call is recorded, failed ones included, so the admin dashboard shows real usage.
  const started = Date.now();
  const track = (status: 'success' | 'failed', extra: { error?: string; usage?: GroqUsage } = {}) =>
    recordAiUsage({
      userId: userId ?? null,
      model: MODEL,
      status,
      promptTokens: extra.usage?.prompt_tokens,
      completionTokens: extra.usage?.completion_tokens,
      totalTokens: extra.usage?.total_tokens,
      durationMs: Date.now() - started,
      error: extra.error,
    });

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 4000,
      reasoning_effort: 'low',
      temperature: 0.8,
      messages: [{ role: 'system', content: system }, { role: 'user', content: userPrompt }],
    }),
    signal: AbortSignal.timeout(30000),
  }).catch(async (err: unknown) => {
    await track('failed', { error: `Could not reach Groq: ${err instanceof Error ? err.message : String(err)}` });
    throw new AppError(502, 'Could not reach the caption service. Please try again.');
  });

  if (!res.ok) {
    await track('failed', { error: `Groq returned HTTP ${res.status}` });
    throw new AppError(502, 'Caption generation failed. Please try again.');
  }

  const body = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[]; usage?: GroqUsage };
  const raw = body.choices?.[0]?.message?.content ?? '';
  const match = raw.match(/\[[\s\S]*\]/);
  try {
    const parsed: unknown = JSON.parse(match ? match[0] : raw);
    const captions = (Array.isArray(parsed) ? parsed : [])
      .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      .map((c) => c.trim().slice(0, limit));
    if (captions.length) {
      await track('success', { usage: body.usage });
      return captions;
    }
  } catch { /* fall through */ }
  await track('failed', { error: 'Groq reply was not a list of captions', usage: body.usage });
  throw new AppError(502, 'Caption generation returned an unexpected response. Please try again.');
}
