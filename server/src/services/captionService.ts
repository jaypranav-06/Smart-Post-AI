import { askAi, extractJson } from './aiService';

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

export type Platform = 'instagram' | 'facebook';

// Instagram and Facebook show markdown as typed, so emphasis the AI adds anyway (**bold**, *italic*, __bold__,
// "# heading") would appear as stray symbols. Hashtags (#tag), lone asterisks ("5 * 3") and snake_case stay.
// Remove markdown
// Takes out *stars* and **bold** the AI may add, because Instagram shows them as typed.
export function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*(?=\S)([^*\n]*?\S)\*\*/g, '$1')
    .replace(/__(?=\S)([^_\n]*?\S)__/g, '$1')
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, '$1$2')
    .replace(/^#{1,6}\s+/gm, '');
}

export type CaptionOptions = {
  // Captions already shown, so a "more options" request returns new angles instead of repeats.
  avoid?: string[];
  count?: number;
  // Who asked, for the admin's AI usage figures.
  userId?: number;
  // A photo for the post as a data URL (data:image/jpeg;base64,...); captions are then written to match it.
  image?: string;
};

export const captionLimit = (platform: Platform) => (platform === 'instagram' ? 2200 : 5000);

// The business details every prompt shares.
// UNIQUE FEATURE: Brand voice from the Business Brief
// The brief is filled in once and sent with every caption and tone check request, so the AI always writes
// in that business's own voice. The same lines are used by the tone check (toneService.checkTone).
// Brief in prompt
// The brief is turned into lines of text and added to every AI request.
// The AI remembers nothing, so it gets the brief every time.
export function briefLines(brief: CaptionBrief): string[] {
  return [
    `Business: ${brief.business_name} (${brief.industry}). Audience: ${brief.target_audience}.`,
    `Tone: ${brief.preferred_tone}.`,
    brief.products_services && `Products/services: ${brief.products_services}`,
    brief.usp && `Unique selling point: ${brief.usp}`,
    brief.brand_personality && `Brand personality: ${brief.brand_personality}`,
    brief.content_goal && `Content goal: ${brief.content_goal}`,
  ].filter((l): l is string => Boolean(l));
}

// Asks the AI (Groq, with Gemini as backup) for caption variants, hashtags included, written in the brief's voice.
// UNIQUE FEATURE: captions in the brand voice, from a text idea or a product photo
export async function generateCaptions(
  brief: CaptionBrief,
  platform: Platform,
  idea: string,
  { avoid = [], count = 3, userId, image }: CaptionOptions = {},
): Promise<string[]> {
  const limit = captionLimit(platform);
  const style = platform === 'instagram'
    ? 'Instagram: emoji-friendly, punchy, end with 5-8 relevant hashtags.'
    : 'Facebook: conversational, slightly longer, end with 2-3 relevant hashtags.';

  // Caption prompt
  // The rules sent to the AI (brief, platform style, length, no made-up facts, reply as JSON).
  const system = [
    'You write social media captions for small businesses.',
    ...briefLines(brief),
    style,
    // UNIQUE 4: Captions generated from a photo
    // When the user adds a product photo, the AI looks at the picture and writes captions about what is
    // actually in it (its mood, colours and styling), in the brand's voice. The user doesn't need to type an idea.
    image &&
      'A photo for the post is attached. Write every caption to suit it: refer to what is actually shown, and match its mood, colours, styling and the way it is presented. Do not describe things that are not visible.',
    // UNIQUE 2: Rules against made-up facts
    // The AI is told never to invent prices, dates or offers that are not in the idea or the photo,
    // so a business never posts something false or misleading to its customers.
    `Each caption must be under ${limit} characters. Never invent prices, dates or facts not in the idea${image ? ' or the photo' : ''}.`,
    'Write plain text only: no markdown such as *asterisks*, **bold** or headings, because Instagram and Facebook show it as typed.',
    `Reply with ONLY a JSON array of ${count} distinct caption strings, no commentary.`,
  ].filter(Boolean).join('\n');

  const user = [
    idea ? `Post idea: ${idea}` : image ? 'Write posts for this photo.' : 'Write general promotional posts for this business.',
    // UNIQUE 3: "More options" that don't repeat
    // The captions already on screen are sent back, and the AI must write new ones with different
    // angles, openings and wording, so the user never gets near-copies of the same caption.
    avoid.length > 0 &&
      `These captions were already suggested. Write ${count} new ones with clearly different angles, openings and wording:\n${avoid.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');

  return askAi(
    { system, user, image, purpose: 'captions', userId },
    (text) => {
      // Check AI reply
      // It must be a JSON list of captions, or it counts as a failure.
      const parsed = extractJson(text, 'array');
      const captions = (Array.isArray(parsed) ? parsed : [])
        .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        .map((c) => stripMarkdown(c).trim().slice(0, limit))
        .filter((c) => c.length > 0);
      return captions.length ? captions : null;
    },
    { expected: 'a list of captions', userMessage: 'Caption generation returned an unexpected response. Please try again.' },
  );
}
