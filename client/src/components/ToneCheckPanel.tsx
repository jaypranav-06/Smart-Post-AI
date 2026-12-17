import { useState } from 'react';
import { checkTone, type ToneCheck } from '../api/posts';
import { type Platform } from '../api/brief';
import { apiErrorMessage } from '../lib/apiError';
import Icon from './ui/Icon';

const VERDICT_STYLE: Record<ToneCheck['verdict'], { text: string; icon: 'check-circle' | 'alert' }> = {
  'On tone': { text: 'text-green-400', icon: 'check-circle' },
  Close: { text: 'text-amber-400', icon: 'alert' },
  'Off tone': { text: 'text-red-400', icon: 'alert' },
};

// "Check tone" for the caption being edited: a score out of 10, a verdict and feedback, from one AI call made
// only when asked. The result belongs to the exact text checked, so it disappears as soon as the text changes.
// UNIQUE FEATURE: Brand voice tone check (screen part)
// Shows the score out of 10, the verdict (On tone / Close / Off tone) and up to 3 tips.
// Tone check button
// Asks the server for a tone score and shows it. Editing the caption clears the score.
export default function ToneCheckPanel({ briefId, platform, text }: { briefId: number; platform: Platform; text: string }) {
  const [result, setResult] = useState<{ text: string; tone: ToneCheck } | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = result && result.text === text ? result.tone : null;

  async function run() {
    setError(null);
    setChecking(true);
    try {
      setResult({ text, tone: await checkTone({ brief_id: briefId, platform, text }) });
    } catch (err: unknown) {
      setError(apiErrorMessage(err, 'Could not check the tone. Please try again.'));
    } finally {
      setChecking(false);
    }
  }

  const style = current ? VERDICT_STYLE[current.verdict] : null;

  return (
    <div className="mt-3 border-t border-blue-500/20 pt-3">
      {current && style ? (
        <div aria-live="polite">
          <p className={`flex items-center gap-1.5 text-sm font-semibold ${style.text}`}>
            <Icon name={style.icon} className="h-4 w-4" />
            Tone {current.score}/10 · {current.verdict}
          </p>
          {current.feedback.length > 0 && (
            <ul className="mt-1.5 space-y-1 text-xs text-gray-300 list-disc pl-5">
              {current.feedback.map((f) => <li key={f}>{f}</li>)}
            </ul>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-gray-500">See how well this caption matches your brand's tone.</p>
          <button
            type="button"
            onClick={run}
            disabled={checking || !text.trim()}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-blue-500/30 text-blue-400 hover:bg-blue-600/15 transition-colors disabled:opacity-50"
          >
            {checking ? 'Checking…' : 'Check tone'}
          </button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-red-400">{error}</p>}
    </div>
  );
}
