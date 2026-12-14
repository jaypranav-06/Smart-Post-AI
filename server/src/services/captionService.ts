import { AppError } from '../errors';
import { recordAiUsage } from './aiUsageService';

const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
// Used only when the user attaches a photo; it can read images (available on Groq's free tier).
const VISION_MODEL = process.env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b';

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
  // A photo for the post as a data URL (data:image/jpeg;base64,...); captions are then written to match it.
  image?: string;
};

export async function generateCaptions(
  brief: CaptionBrief,
  platform: 'instagram' | 'facebook',
  idea: string,
  { avoid = [], count = 3, userId, image }: CaptionOptions = {},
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
    image &&
      'A photo for the post is attached. Write every caption to suit it: refer to what is actually shown, and match its mood, colours, styling and the way it is presented. Do not describe things that are not visible.',
    `Each caption must be under ${limit} characters. Never invent prices, dates or facts not in the idea${image ? ' or the photo' : ''}.`,
    `Reply with ONLY a JSON array of ${count} distinct caption strings, no commentary.`,
  ].filter(Boolean).join('\n');

  const userPrompt = [
    idea ? `Post idea: ${idea}` : image ? 'Write posts for this photo.' : 'Write general promotional posts for this business.',
    avoid.length > 0 &&
      `These captions were already suggested. Write ${count} new ones with clearly different angles, openings and wording:\n${avoid.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');

  // Every call is recorded, failed ones included, so the admin dashboard shows real usage.
  const model = image ? VISION_MODEL : MODEL;
  const started = Date.now();
  const track = (status: 'success' | 'failed', extra: { error?: string; usage?: GroqUsage } = {}) =>
    recordAiUsage({
      userId: userId ?? null,
      model,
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
      model,
      max_tokens: 4000,
      // gpt-oss reasons briefly; the vision model answers directly, which keeps it within the free-tier token limit.
      reasoning_effort: image ? 'none' : 'low',
      temperature: 0.8,
      messages: [
        { role: 'system', content: system },
        {
          role: 'user',
          content: image
            ? [{ type: 'text', text: userPrompt }, { type: 'image_url', image_url: { url: image } }]
            : userPrompt,
        },
      ],
    }),
    signal: AbortSignal.timeout(30000),
  }).catch(async (err: unknown) => {
    await track('failed', { error: `Could not reach Groq: ${err instanceof Error ? err.message : String(err)}` });
    throw new AppError(502, 'Could not reach the caption service. Please try again.');
  });

  if (res.status === 429) {
    // Groq's free tier has a daily request limit and a per-minute token limit; its message says which was hit.
    const detail = await res.text().catch(() => '');
    const daily = /per day|\(RPD\)|\(TPD\)/i.test(detail);
    await track('failed', { error: `Groq rate limit reached (${daily ? 'daily' : 'per minute'})` });
    throw new AppError(
      429,
      daily
        ? "Today's free AI caption limit has been used up. Please try again tomorrow."
        : 'The AI caption service is busy right now. Please wait a minute and try again.',
    );
  }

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
