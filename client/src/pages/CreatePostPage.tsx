import { useState, useEffect, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { getBriefs, type BusinessBrief, type Platform } from '../api/brief';
import { createPost, deletePost, generatePosts, type Post } from '../api/posts';
import { schedulePost } from '../api/schedule';
import PageShell from '../components/layout/PageShell';
import Icon from '../components/ui/Icon';

const PLATFORM_OPTIONS: { value: Platform; label: string; desc: string; max: number }[] = [
  { value: 'instagram', label: 'Instagram', desc: 'Emoji-friendly, max 2200 chars', max: 2200 },
  { value: 'facebook', label: 'Facebook', desc: 'Conversational, longer form', max: 5000 },
];

function getLocalMinDateTime(): string {
  const d = new Date(Date.now() + 60000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const errorOf = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;

export default function CreatePostPage() {
  const navigate = useNavigate();
  const [briefs, setBriefs] = useState<BusinessBrief[]>([]);
  const [brief, setBrief] = useState<BusinessBrief | null>(null);
  const [briefLoading, setBriefLoading] = useState(true);
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [text, setText] = useState('');
  const [generating, setGenerating] = useState(false);
  const [options, setOptions] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Post | null>(null);

  const [copied, setCopied] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');
  const [scheduling, setScheduling] = useState(false);
  const [scheduled, setScheduled] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  useEffect(() => {
    getBriefs()
      .then((data) => {
        setBriefs(data);
        if (data.length > 0) setBrief(data[0]);
      })
      .catch(() => {})
      .finally(() => setBriefLoading(false));
  }, []);

  const limit = PLATFORM_OPTIONS.find((o) => o.value === platform)!.max;

  function resetSaved() {
    setSaved(null);
    setCopied(false);
    setScheduledAt('');
    setScheduled(false);
    setScheduleError(null);
    setConfirmingDiscard(false);
  }

  async function handleGenerate() {
    if (!brief) return;
    setError(null);
    setGenerating(true);
    try {
      setOptions(await generatePosts({ brief_id: brief.id, platform, idea: text.trim() }));
    } catch (err: unknown) {
      setError(errorOf(err, 'Could not generate captions. Please try again.'));
    } finally {
      setGenerating(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!brief) return;
    setError(null);
    if (!text.trim()) {
      setError('Write something for the post first.');
      return;
    }
    setSaving(true);
    try {
      const post = await createPost({ brief_id: brief.id, platform, text: text.trim() });
      resetSaved();
      setSaved(post);
      setText('');
    } catch (err: unknown) {
      setError(errorOf(err, 'Could not save the post. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleCopy() {
    if (!saved) return;
    try {
      await navigator.clipboard.writeText(saved.variations[0]);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked (permissions / insecure context); the text stays selectable.
    }
  }

  async function handleSchedule() {
    if (!saved) return;
    if (!scheduledAt) {
      setScheduleError('Please choose a date and time to schedule this post.');
      return;
    }
    const when = new Date(scheduledAt);
    if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
      setScheduleError('Please choose a time in the future.');
      return;
    }
    setScheduling(true);
    setScheduleError(null);
    try {
      await schedulePost({ post_id: saved.id, platform: saved.platform, variation_index: 0, scheduled_at: when.toISOString() });
      setScheduled(true);
    } catch (err: unknown) {
      const raw = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      // Never surface raw backend field names (e.g. "scheduled_at must be ...") to users.
      setScheduleError(raw && /scheduled_at/.test(raw) ? 'Please choose a time in the future.' : raw || 'Failed to schedule post. Please try again.');
    } finally {
      setScheduling(false);
    }
  }

  async function handleDiscard() {
    if (!saved) return;
    setDiscarding(true);
    setError(null);
    try {
      await deletePost(saved.id);
      resetSaved();
    } catch {
      setError('Failed to delete post.');
    } finally {
      setDiscarding(false);
    }
  }

  if (briefLoading) {
    return (
      <PageShell currentPage="Create" back eyebrow="Create" title="Write a post">
        <div className="flex justify-center py-20" role="status" aria-label="Loading your brand">
          <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
        </div>
      </PageShell>
    );
  }

  if (!brief) {
    return (
      <PageShell currentPage="Create" back eyebrow="Create" title="Write a post">
        <div className="flex flex-col items-center gap-4 py-16 text-center">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-zinc-800 text-zinc-400"><Icon name="clipboard" className="h-6 w-6" /></div>
          <h2 className="text-xl font-bold text-white">No business brief yet</h2>
          <p className="text-gray-400 text-sm max-w-xs">Set up your brief first so your posts are saved under your brand.</p>
          <button
            onClick={() => navigate('/brief')}
            className="mt-2 rounded-lg py-2.5 px-6 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500"
          >
            Set up brief
          </button>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell
      currentPage="Create"
      back
      eyebrow="Create"
      title="Write a post"
      description={
        briefs.length > 1 ? (
          <div className="mt-2.5 flex items-center gap-2">
            <span className="text-xs text-gray-500 font-medium">Brand:</span>
            <div className="flex flex-wrap gap-1.5">
              {briefs.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setBrief(b);
                    resetSaved();
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                    brief.id === b.id ? 'bg-blue-600 text-white' : 'bg-white/5 text-gray-400 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {b.business_name}{b.is_shared ? ' (shared)' : ''}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-gray-400 text-sm">
            Brand: <span className="text-white font-semibold">{brief.business_name}</span>
          </p>
        )
      }
    >
      <form onSubmit={handleSave} className="space-y-5 mb-10">
        {/* Platform */}
        <div>
          <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Platform</label>
          <div className="grid grid-cols-2 gap-3">
            {PLATFORM_OPTIONS.map((opt) => (
              <label
                key={opt.value}
                className={`flex flex-col gap-0.5 cursor-pointer rounded-xl border p-4 transition-all ${
                  platform === opt.value
                    ? 'border-blue-500/60 bg-blue-500/10 shadow-lg shadow-blue-500/5'
                    : 'border-white/8 bg-white/3 hover:border-white/20'
                }`}
              >
                <div className="flex items-center gap-2">
                  <input type="radio" name="platform" value={opt.value} checked={platform === opt.value} onChange={() => setPlatform(opt.value)} className="accent-blue-500" />
                  <span className="text-sm font-semibold text-white">{opt.label}</span>
                </div>
                <span className="text-xs text-gray-500 ml-5">{opt.desc}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Post text */}
        <div>
          <label htmlFor="post-text" className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Post</label>
          <textarea
            id="post-text"
            rows={7}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={limit}
            className="w-full bg-white/3 border border-white/8 text-white placeholder-gray-600 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500/30 transition resize-y"
            placeholder="e.g. Fresh sourdough is out of the oven. Come in before 9 am for a warm slice!"
          />
          <p className="text-xs text-gray-700 mt-1 text-right">{text.length}/{limit}</p>
        </div>

        {error && (
          <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-xl px-4 py-3">{error}</div>
        )}

        <button
          type="button"
          onClick={handleGenerate}
          disabled={generating || saving}
          className="w-full rounded-lg py-3 text-sm font-semibold text-blue-400 border border-blue-500/30 bg-blue-600/10 hover:bg-blue-600/20 transition-colors disabled:opacity-50"
        >
          {generating ? 'Generating…' : 'Generate captions & hashtags'}
        </button>

        {options.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Pick one to edit</p>
            {options.map((o, i) => (
              <button
                key={i}
                type="button"
                onClick={() => { setText(o.slice(0, limit)); setOptions([]); }}
                className="block w-full text-left whitespace-pre-wrap rounded-xl border border-white/8 bg-white/3 hover:border-blue-500/40 px-4 py-3 text-sm text-gray-300"
              >
                {o}
              </button>
            ))}
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-lg py-3 text-sm font-semibold text-white transition-colors disabled:opacity-50 flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500"
        >
          {saving ? (
            <>
              <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              Saving…
            </>
          ) : 'Save post'}
        </button>
      </form>

      {/* Saved post */}
      {saved && (
        <div>
          <div className="flex items-center gap-3 mb-4">
            <p className="text-xs text-gray-500 uppercase tracking-widest font-semibold">{saved.platform} · saved</p>
            <div className="flex-1 h-px bg-white/5" />
            {confirmingDiscard ? (
              <span className="ml-1 inline-flex items-center gap-2 text-xs">
                <span className="text-gray-400">Delete this post?</span>
                <button onClick={handleDiscard} disabled={discarding} className="text-red-400 hover:text-red-300 disabled:opacity-50 font-semibold">
                  {discarding ? 'Deleting…' : 'Yes, delete'}
                </button>
                <button onClick={() => setConfirmingDiscard(false)} disabled={discarding} className="text-gray-500 hover:text-white font-medium">
                  Cancel
                </button>
              </span>
            ) : (
              <button
                onClick={() => setConfirmingDiscard(true)}
                disabled={discarding}
                className="ml-1 inline-flex items-center gap-1 text-xs text-red-400 hover:text-red-300 disabled:opacity-50 transition-colors font-medium"
                title="Delete this post"
              >
                <Icon name="trash" className="h-3.5 w-3.5" />Delete
              </button>
            )}
          </div>

          <div className="bg-white/3 border border-white/8 rounded-2xl p-5">
            <div className="flex items-start gap-4 mb-4">
              <p className="text-sm text-gray-300 whitespace-pre-wrap flex-1 leading-relaxed">{saved.variations[0]}</p>
              <button
                onClick={handleCopy}
                className={`shrink-0 text-xs font-semibold px-3 py-1.5 rounded-lg transition-all ${
                  copied
                    ? 'bg-green-500/20 text-green-400 border border-green-500/30'
                    : 'bg-white/5 text-gray-400 border border-white/10 hover:bg-blue-500/10 hover:text-blue-400 hover:border-blue-500/30'
                }`}
              >
                {copied ? <span className="inline-flex items-center gap-1"><Icon name="check" className="h-3.5 w-3.5" />Copied</span> : 'Copy'}
              </button>
            </div>

            {!scheduled ? (
              <div className="rounded-xl border border-white/8 bg-white/3 px-4 py-3">
                <p className="text-xs font-bold text-gray-400 mb-2">Schedule this post</p>
                <div className="flex gap-2">
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => { setScheduledAt(e.target.value); setScheduleError(null); }}
                    min={getLocalMinDateTime()}
                    className="flex-1 bg-white/5 border border-white/10 text-white text-xs rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500/30 transition [color-scheme:dark]"
                  />
                  <button
                    onClick={handleSchedule}
                    disabled={scheduling}
                    className="text-xs font-semibold px-4 py-2 rounded-lg bg-blue-600/20 border border-blue-500/30 text-blue-400 hover:bg-blue-600/30 transition-all disabled:opacity-40"
                  >
                    {scheduling ? <span className="inline-block w-3 h-3 border border-blue-400 border-t-transparent rounded-full animate-spin" /> : 'Schedule'}
                  </button>
                </div>
                {scheduleError && (
                  <p className="text-xs text-red-400 mt-2 bg-red-500/10 border border-red-500/20 rounded-lg px-2.5 py-1.5">{scheduleError}</p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-green-500/30 bg-green-500/10 px-4 py-3">
                <p className="text-xs font-semibold text-green-400">Scheduled successfully</p>
                <p className="text-xs text-gray-500 mt-0.5">View it in Scheduled Posts</p>
              </div>
            )}
          </div>
        </div>
      )}
    </PageShell>
  );
}
