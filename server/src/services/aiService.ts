import { AppError } from '../errors';
import { recordAiUsage, type AiProvider, type AiPurpose } from './aiUsageService';

// One request to the AI, sent to Groq first and to Gemini if Groq is not set up or fails.
export type AiRequest = {
  system: string;
  user: string;
  // A photo as a data URL (data:image/jpeg;base64,...).
  image?: string;
  purpose: AiPurpose;
  // Who asked, for the admin's AI usage figures.
  userId?: number | null;
  temperature?: number;
};

type Usage = { prompt?: number; completion?: number; total?: number };
type Reply = { text: string; usage: Usage };

const TIMEOUT_MS = 30000;

const geminiModel = () => process.env.GEMINI_MODEL || 'gemini-2.5-flash';
// UNIQUE 4: Captions from a photo use a vision model (qwen) that can see images; text-only requests use gpt-oss
const groqModel = (image: boolean) =>
  image ? process.env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b' : process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

// A provider call that failed: `error` is what the user sees, `detail` what the admin's usage log records.
class ProviderError extends Error {
  constructor(public error: AppError, public detail: string) {
    super(detail);
  }
}

function splitDataUrl(image: string): { mimeType: string; data: string } {
  const m = image.match(/^data:([^;]+);base64,(.*)$/);
  return { mimeType: m?.[1] ?? 'image/jpeg', data: m?.[2] ?? '' };
}

// Gemini backup
// Same request, sent to Google Gemini when Groq cannot answer.
async function callGemini(apiKey: string, req: AiRequest): Promise<Reply> {
  const parts: object[] = [{ text: req.user }];
  if (req.image) {
    const { mimeType, data } = splitDataUrl(req.image);
    parts.push({ inline_data: { mime_type: mimeType, data } });
  }
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${geminiModel()}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature: req.temperature ?? 0.8, maxOutputTokens: 8192, responseMimeType: 'application/json' },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((err: unknown) => {
    throw new ProviderError(
      new AppError(502, 'Could not reach the AI service. Please try again.'),
      `Could not reach Gemini: ${err instanceof Error ? err.message : String(err)}`,
    );
  });
  if (res.status === 429) {
    throw new ProviderError(
      new AppError(429, 'The AI service is busy right now. Please wait a minute and try again.'),
      'Gemini rate limit reached',
    );
  }
  if (!res.ok) throw new ProviderError(new AppError(502, 'The AI request failed. Please try again.'), `Gemini returned HTTP ${res.status}`);

  const body = (await res.json().catch(() => ({}))) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
  };
  const text = (body.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
  const u = body.usageMetadata;
  return { text, usage: { prompt: u?.promptTokenCount, completion: u?.candidatesTokenCount, total: u?.totalTokenCount } };
}

// Groq main
// Sends the instructions and the user's request to Groq and returns its reply.
async function callGroq(apiKey: string, req: AiRequest): Promise<Reply> {
  const image = Boolean(req.image);
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: groqModel(image),
      max_tokens: 4000,
      // gpt-oss reasons briefly; the vision model answers directly, which keeps it within the free-tier token limit.
      reasoning_effort: image ? 'none' : 'low',
      temperature: req.temperature ?? 0.8,
      messages: [
        { role: 'system', content: req.system },
        {
          role: 'user',
          // UNIQUE 4: the photo is sent to the AI together with the text
          content: image ? [{ type: 'text', text: req.user }, { type: 'image_url', image_url: { url: req.image } }] : req.user,
        },
      ],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((err: unknown) => {
    throw new ProviderError(
      new AppError(502, 'Could not reach the AI service. Please try again.'),
      `Could not reach Groq: ${err instanceof Error ? err.message : String(err)}`,
    );
  });

  // Groq limit
  // Groq answered 429, so tell the user to wait a minute or try tomorrow.
  if (res.status === 429) {
    // Groq's free tier has a daily request limit and a per-minute token limit; its message says which was hit.
    const detail = await res.text().catch(() => '');
    const daily = /per day|\(RPD\)|\(TPD\)/i.test(detail);
    throw new ProviderError(
      new AppError(
        429,
        daily
          ? "Today's free AI limit has been used up. Please try again tomorrow."
          : 'The AI service is busy right now. Please wait a minute and try again.',
      ),
      `Groq rate limit reached (${daily ? 'daily' : 'per minute'})`,
    );
  }
  if (!res.ok) throw new ProviderError(new AppError(502, 'The AI request failed. Please try again.'), `Groq returned HTTP ${res.status}`);

  const body = (await res.json().catch(() => ({}))) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  };
  return {
    text: body.choices?.[0]?.message?.content ?? '',
    usage: { prompt: body.usage?.prompt_tokens, completion: body.usage?.completion_tokens, total: body.usage?.total_tokens },
  };
}

// Provider order
// Groq is first in this list, Gemini second, so Gemini is the backup.
const PROVIDERS: { name: AiProvider; label: string; key: () => string | undefined; call: (key: string, req: AiRequest) => Promise<Reply> }[] = [
  { name: 'groq', label: 'Groq', key: () => process.env.GROQ_API_KEY, call: callGroq },
  { name: 'gemini', label: 'Gemini', key: () => process.env.GEMINI_API_KEY, call: callGemini },
];

// What a usable reply looks like: `expected` goes into the usage log ("Groq reply was not <expected>"),
// `userMessage` is shown when no provider gave one.
export type Expect = { expected: string; userMessage: string };

// Asks the AI and turns its reply into a result with `parse` (null when the reply is unusable). Groq is tried
// first; if it is not configured, fails, is rate limited or replies with something unusable, Gemini is asked
// instead. Every attempt is recorded for the admin dashboard. If every provider fails, the last error is thrown.
// AI fallback
// Try Groq first. If it has no key, fails, is busy or gives a bad reply, try Gemini.
// Every try is saved in the ai_usage table.
export async function askAi<T>(req: AiRequest, parse: (text: string) => T | null, { expected, userMessage }: Expect): Promise<T> {
  const ready = PROVIDERS.map((p) => ({ ...p, apiKey: p.key() })).filter((p) => p.apiKey);
  if (!ready.length) throw new AppError(503, 'The AI service is not configured (set GROQ_API_KEY or GEMINI_API_KEY)');

  let lastError = new AppError(502, userMessage);
  for (const p of ready) {
    const model = p.name === 'gemini' ? geminiModel() : groqModel(Boolean(req.image));
    const started = Date.now();
    const track = (status: 'success' | 'failed', usage: Usage = {}, error?: string) =>
      recordAiUsage({
        userId: req.userId ?? null,
        provider: p.name,
        purpose: req.purpose,
        model,
        status,
        promptTokens: usage.prompt,
        completionTokens: usage.completion,
        totalTokens: usage.total,
        durationMs: Date.now() - started,
        error,
      });

    try {
      const reply = await p.call(p.apiKey!, req);
      const result = parse(reply.text);
      if (result !== null) {
        await track('success', reply.usage);
        return result;
      }
      await track('failed', reply.usage, `${p.label} reply was not ${expected}`);
      lastError = new AppError(502, userMessage);
    } catch (err) {
      if (!(err instanceof ProviderError)) throw err;
      await track('failed', {}, err.detail);
      lastError = err.error;
    }
  }
  throw lastError;
}

// Pulls the first JSON value of the given shape out of a reply, which may wrap it in prose or a code fence.
export function extractJson(text: string, shape: 'array' | 'object'): unknown {
  const match = text.match(shape === 'array' ? /\[[\s\S]*\]/ : /\{[\s\S]*\}/);
  try {
    return JSON.parse(match ? match[0] : text);
  } catch {
    return null;
  }
}
