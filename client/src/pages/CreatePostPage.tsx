import { useState, useEffect, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getBriefs, type BusinessBrief, type Platform } from '../api/brief';
import { createPost, deletePost, generatePosts, type Post } from '../api/posts';
import { schedulePost } from '../api/schedule';
import PageShell from '../components/layout/PageShell';
import { apiErrorMessage } from '../lib/apiError';
import Icon from '../components/ui/Icon';
import DateTimePicker from '../components/ui/DateTimePicker';
import ToneCheckPanel from '../components/ToneCheckPanel';
import { useBestTimes } from '../lib/useBestTimes';
import { resizeImage } from '../lib/resizeImage';

const PLATFORM_OPTIONS: { value: Platform; label: string; desc: string; max: number }[] = [
  { value: 'instagram', label: 'Instagram', desc: 'Emoji-friendly, max 2200 chars', max: 2200 },
  { value: 'facebook', label: 'Facebook', desc: 'Conversational, longer form', max: 5000 },
];

// Matches the server's cap on captions sent back as "already suggested".
const MAX_OPTIONS = 12;

export default function CreatePostPage() {
  const navigate = useNavigate();
  const [briefs, setBriefs] = useState<BusinessBrief[]>([]);
  const [brief, setBrief] = useState<BusinessBrief | null>(null);
  const [briefLoading, setBriefLoading] = useState(true);
  const [platforms, setPlatforms] = useState<Platform[]>(['instagram']);
  const [text, setText] = useState('');
  // Optional photo (resized data URL) the captions are written for; it is not saved with the post.
  const [image, setImage] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  // 'new' replaces the list, 'more' adds to it; null when idle.
  const [generating, setGenerating] = useState<'new' | 'more' | null>(null);
  const [options, setOptions] = useState<string[]>([]);
  // Which generated caption is being edited; its edits stay in `options` so switching never loses them.
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  // The idea the current list was generated from, reused when asking for more.
  const [ideaRef, setIdeaRef] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One saved post per selected platform (Instagram and Facebook share the same text).
  const [saved, setSaved] = useState<Post[] | null>(null);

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

  // With both platforms on, the stricter (Instagram) limit applies so the text fits both.
  const limit = Math.min(...PLATFORM_OPTIONS.filter((o) => platforms.includes(o.value)).map((o) => o.max));
  // Instagram's caption style suits both platforms, so use it whenever Instagram is selected.
  // Suggested times for the saved post's schedule box (Instagram's when saved to both).
  const bestTimes = useBestTimes(saved ? saved[0].platform : null, saved ? saved[0].brief_id : null);
  const generationPlatform: Platform = platforms.includes('instagram') ? 'instagram' : 'facebook';

  function togglePlatform(value: Platform) {
    setPlatforms((prev) => {
      if (prev.includes(value)) {
        // Keep at least one platform selected.
        return prev.length > 1 ? prev.filter((p) => p !== value) : prev;
      }
      return PLATFORM_OPTIONS.map((o) => o.value).filter((v) => v === value || prev.includes(v));
    });
  }

  function resetSaved() {
    setSaved(null);
    setCopied(false);
    setScheduledAt('');
    setScheduled(false);
    setScheduleError(null);
    setConfirmingDiscard(false);
  }

  // Generate button
  // Sends the brief, idea and photo to the server and shows the captions that come back.
  async function handleGenerate(mode: 'new' | 'more') {
    if (!brief) return;
    setError(null);
    setGenerating(mode);
    try {
      // For "more", the idea is the text the user started from, not the caption being edited.
      const idea = mode === 'more' ? ideaRef : text.trim();
      const fresh = await generatePosts({
        brief_id: brief.id,
        platform: generationPlatform,
        idea,
        // UNIQUE 3: "More options" sends the captions already shown, so the new ones are different
        avoid: mode === 'more' ? options : [],
        image: image ?? undefined,
      });
      if (mode === 'more') {
        setOptions((prev) => [...prev, ...fresh].slice(0, MAX_OPTIONS));
      } else {
        setIdeaRef(idea);
        setOptions(fresh.slice(0, MAX_OPTIONS));
        setSelectedOption(null);
      }
    } catch (err: unknown) {
      setError(apiErrorMessage(err, 'Could not generate captions. Please try again.'));
    } finally {
      setGenerating(null);
    }
  }

  // UNIQUE 4: Captions from a photo
  // The chosen photo is resized in the browser, then sent with the request so the AI writes captions about it.
  async function handleImage(file: File | undefined) {
    if (!file) return;
    setImageError(null);
    setImageLoading(true);
    try {
      setImage(await resizeImage(file));
      // Captions written for a different photo (or none) no longer fit.
      setOptions([]);
      setSelectedOption(null);
    } catch (err: unknown) {
      setImageError(err instanceof Error ? err.message : 'Could not use this image.');
    } finally {
      setImageLoading(false);
    }
  }

  function removeImage() {
    setImage(null);
    setImageError(null);
    setOptions([]);
    setSelectedOption(null);
  }

  function selectOption(i: number) {
    setSelectedOption(i);
    setText(options[i].slice(0, limit));
  }

  // Keeps the Post box and the selected caption card in step, whichever one is edited.
  function updateText(value: string) {
    setText(value);
    if (selectedOption !== null) {
      setOptions((prev) => prev.map((o, i) => (i === selectedOption ? value : o)));
    }
  }

  // Saving is only possible once captions have been generated and none are still on the way.
  const canSave = !saving && generating === null && options.length > 0;

  // Save post button
  // Saves the chosen caption for each selected platform.
  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!brief) return;
    setError(null);
    if (!text.trim()) {
      // Generated captions are not in the post until one is picked, which is easy to miss.
      setError('Click one of the generated captions below to use it (you can edit it), then save.');
      return;
    }
    setSaving(true);
    try {
      const body = text.trim();
      const posts = await Promise.all(platforms.map((platform) => createPost({ brief_id: brief.id, platform, text: body })));
      resetSaved();
      setSaved(posts);
      setText('');
      setOptions([]);
      setSelectedOption(null);
      setImage(null);
    } catch (err: unknown) {
      setError(apiErrorMessage(err, 'Could not save the post. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleCopy() {
    if (!saved) return;
    try {
      await navigator.clipboard.writeText(saved[0].variations[0]);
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
      await Promise.all(
        saved.map((post) => schedulePost({ post_id: post.id, platform: post.platform, variation_index: 0, scheduled_at: when.toISOString() })),
      );
      setScheduled(true);
    } catch (err: unknown) {
      const raw = apiErrorMessage(err, '');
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
      await Promise.all(saved.map((post) => deletePost(post.id)));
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
          <p className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Platforms</p>
          <div className="grid grid-cols-2 gap-3">
            {PLATFORM_OPTIONS.map((opt) => {
              const on = platforms.includes(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="switch"
                  aria-checked={on}
                  onClick={() => togglePlatform(opt.value)}
                  className={`flex items-start justify-between gap-3 text-left rounded-xl border p-4 transition-all ${
                    on
                      ? 'border-blue-500/60 bg-blue-500/10 shadow-lg shadow-blue-500/5'
                      : 'border-white/8 bg-white/3 hover:border-white/20'
                  }`}
                >
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm font-semibold text-white">{opt.label}</span>
                    <span className="text-xs text-gray-500">{opt.desc}</span>
                  </span>
                  <span className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${on ? 'bg-blue-600' : 'bg-white/15'}`}>
                    <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-4' : 'translate-x-0.5'}`} />
                  </span>
                </button>
              );
            })}
          </div>
          {platforms.length > 1 && (
            <p className="text-xs text-gray-500 mt-2">Posting to both Instagram and Facebook (Meta). The 2200-character Instagram limit applies.</p>
          )}
        </div>

        {/* Photo */}
        <div>
          <p className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">
            Photo <span className="normal-case tracking-normal font-normal text-gray-600">(optional, captions will match it)</span>
          </p>
          {image ? (
            <div className="flex items-start gap-4 rounded-xl border border-white/8 bg-white/3 p-3">
              <img src={image} alt="Photo for this post" className="h-28 w-28 shrink-0 rounded-lg object-cover" />
              <div className="flex min-w-0 flex-col gap-2 pt-1">
                <p className="text-sm text-gray-300">Captions will be written to suit this photo: what it shows, its mood and its style.</p>
                <p className="rounded-lg border border-blue-500/20 bg-blue-500/10 px-2.5 py-1.5 text-xs text-blue-200">
                  <span className="font-semibold">Tip:</span> no need to type anything in the Post box. Just click{' '}
                  <span className="font-semibold">Generate captions &amp; hashtags</span>. Want something specific, like an offer, a price or a
                  date? Type it in the Post box first.
                </p>
                <p className="text-xs text-gray-600">The photo is only used to write captions; it isn't saved with the post.</p>
                <div className="flex gap-3">
                  <label className="cursor-pointer text-xs font-semibold text-blue-400 hover:text-blue-300">
                    Change photo
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { void handleImage(e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                  <button type="button" onClick={removeImage} className="text-xs font-semibold text-gray-500 hover:text-red-400">
                    Remove
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); void handleImage(e.dataTransfer.files?.[0]); }}
              className="flex cursor-pointer items-center justify-center gap-3 rounded-xl border border-dashed border-white/15 bg-white/3 px-4 py-5 text-sm text-gray-400 transition-colors hover:border-blue-500/40 hover:text-gray-200"
            >
              {imageLoading ? (
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-400 border-t-transparent" />
              ) : (
                <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="h-5 w-5">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <circle cx="9" cy="10" r="1.75" />
                  <path d="M21 16l-5-5-8 8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
              <span>{imageLoading ? 'Preparing photo…' : 'Add a photo, or drop one here'}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { void handleImage(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          )}
          {imageError && <p role="alert" className="mt-2 text-xs text-red-400">{imageError}</p>}
        </div>

        {/* Post text */}
        <div>
          <label htmlFor="post-text" className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Post</label>
          <textarea
            id="post-text"
            rows={7}
            value={text}
            onChange={(e) => updateText(e.target.value)}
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
          onClick={() => handleGenerate('new')}
          disabled={generating !== null || saving}
          className="w-full rounded-lg py-3 text-sm font-semibold text-blue-400 border border-blue-500/30 bg-blue-600/10 hover:bg-blue-600/20 transition-colors disabled:opacity-50"
        >
          {generating === 'new' ? 'Generating…' : options.length > 0 ? 'Start over with new captions' : 'Generate captions & hashtags'}
        </button>
        <p className="-mt-3 text-[11px] text-gray-500">
          Your brief, idea and photo are sent to Groq (or Google Gemini as backup) to write captions. Tone checks send your brief and the caption.{' '}
          <Link to="/privacy" className="text-gray-400 underline hover:text-white">Privacy notice</Link>
        </p>

        {options.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
              {selectedOption === null ? 'Pick one to edit' : 'Editing the selected caption. Pick another any time.'}
            </p>
            {options.map((o, i) =>
              i === selectedOption ? (
                <div key={i} className="rounded-xl border border-blue-500/60 bg-blue-500/10 px-4 py-3">
                  <p className="text-[11px] font-semibold text-blue-400 uppercase tracking-wider mb-1.5">Option {i + 1} · selected</p>
                  <textarea
                    aria-label={`Edit caption option ${i + 1}`}
                    rows={6}
                    value={text}
                    onChange={(e) => updateText(e.target.value)}
                    maxLength={limit}
                    autoFocus
                    className="w-full bg-transparent text-sm text-white leading-relaxed resize-y focus:outline-none"
                  />
                  {brief && <ToneCheckPanel briefId={brief.id} platform={generationPlatform} text={text} />}
                </div>
              ) : (
                <button
                  key={i}
                  type="button"
                  onClick={() => selectOption(i)}
                  className="block w-full text-left whitespace-pre-wrap rounded-xl border border-white/8 bg-white/3 hover:border-blue-500/40 px-4 py-3 text-sm text-gray-300"
                >
                  <span className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Option {i + 1}</span>
                  {o}
                </button>
              ),
            )}
            <button
              type="button"
              onClick={() => handleGenerate('more')}
              disabled={generating !== null || saving || options.length >= MAX_OPTIONS}
              className="w-full rounded-xl border border-dashed border-white/15 py-2.5 text-sm font-semibold text-gray-300 hover:border-blue-500/40 hover:text-blue-400 transition-colors disabled:opacity-50"
            >
              {generating === 'more'
                ? 'Generating more…'
                : options.length >= MAX_OPTIONS
                  ? `Maximum of ${MAX_OPTIONS} options reached`
                  : '+ More options'}
            </button>
          </div>
        )}

        <button
          type="submit"
          disabled={!canSave}
          aria-describedby={canSave ? undefined : 'save-hint'}
          className="w-full rounded-lg py-3 text-sm font-semibold text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-blue-600 flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500"
        >
          {saving ? (
            <>
              <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              Saving…
            </>
          ) : 'Save post'}
        </button>
        {!saving && !canSave && (
          <p id="save-hint" className="text-xs text-gray-500 text-center -mt-3">
            {generating !== null ? 'Waiting for captions…' : 'Generate captions first, then you can save.'}
          </p>
        )}
      </form>

      {/* Saved post */}
      {saved && (
        <div>
          <div className="flex items-center gap-3 mb-4">
            <p className="text-xs text-gray-500 uppercase tracking-widest font-semibold">{saved.map((p) => p.platform).join(' + ')} · saved</p>
            <div className="flex-1 h-px bg-white/5" />
            {confirmingDiscard ? (
              <span className="ml-1 inline-flex items-center gap-2 text-xs">
                <span className="text-gray-400">{saved.length > 1 ? 'Delete these posts?' : 'Delete this post?'}</span>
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
              <p className="text-sm text-gray-300 whitespace-pre-wrap flex-1 leading-relaxed">{saved[0].variations[0]}</p>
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
                <p className="text-xs font-bold text-gray-400 mb-2">{saved.length > 1 ? 'Schedule on both platforms' : 'Schedule this post'}</p>
                <DateTimePicker value={scheduledAt} onChange={(v) => { setScheduledAt(v); setScheduleError(null); }} bestTimes={bestTimes} />
                <div className="mt-3 flex justify-end gap-2">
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
                <p className="text-[11px] text-amber-400/80 mt-2">Demo mode: scheduled posts are simulated and not really published to Facebook or Instagram.</p>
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
