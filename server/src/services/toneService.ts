// UNIQUE FEATURE: Brand voice tone check
// SmartPost scores any caption (AI-written or typed by the user) against the business's own brand voice.
// Generic AI tools can write a caption, but they do not remember the brand or say if a post is on-brand.
// Works with the Business Brief (captionService.briefLines) and the ToneCheckPanel on the Create Post page.
import { askAi, extractJson } from './aiService';
import { briefLines, type CaptionBrief, type Platform } from './captionService';

export type ToneCheck = {
  // 1-10: how well the post matches the brand's chosen tone and personality.
  score: number;
  verdict: 'On tone' | 'Close' | 'Off tone';
  // One to three short, specific suggestions (or what works well, for a high score).
  feedback: string[];
};

// The verdict follows from the score, so the same score always reads the same way.
// Tone score label
// 8-10 is On tone, 5-7 is Close, 1-4 is Off tone.
export function verdictFor(score: number): ToneCheck['verdict'] {
  return score >= 8 ? 'On tone' : score >= 5 ? 'Close' : 'Off tone';
}

// Scores a post against the brief's tone (Groq, with Gemini as backup). Nothing is saved.
// UNIQUE FEATURE: the tone check itself
// Tone check prompt
// The AI scores the caption 1-10 against the brief and gives up to 3 tips.
// Temperature 0.2 keeps the scoring steady. Nothing is saved.
export async function checkTone(brief: CaptionBrief, platform: Platform, text: string, userId?: number): Promise<ToneCheck> {
  const system = [
    'You review social media posts for small businesses and judge whether they match the brand voice.',
    ...briefLines(brief),
    `Platform: ${platform === 'instagram' ? 'Instagram' : 'Facebook'}.`,
    'Score from 1 to 10 how well the post matches the stated tone and brand personality (10 = perfectly on-brand).',
    'Give 1 to 3 short, specific pieces of feedback. If the score is below 8, say what to change; otherwise say what works.',
    'Reply with ONLY a JSON object: {"score": <integer 1-10>, "feedback": ["...", "..."]}, no commentary.',
  ].join('\n');

  return askAi(
    { system, user: `Post:\n${text}`, purpose: 'tone', userId, temperature: 0.2 },
    (reply) => {
      const parsed = extractJson(reply, 'object') as { score?: unknown; feedback?: unknown } | null;
      const score = Math.round(Number(parsed?.score));
      if (!parsed || !Number.isFinite(score) || score < 1 || score > 10) return null;
      const feedback = (Array.isArray(parsed.feedback) ? parsed.feedback : typeof parsed.feedback === 'string' ? [parsed.feedback] : [])
        .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
        .map((f) => f.trim().slice(0, 300))
        .slice(0, 3);
      return { score, verdict: verdictFor(score), feedback };
    },
    { expected: 'a tone score', userMessage: 'The tone check returned an unexpected response. Please try again.' },
  );
}
