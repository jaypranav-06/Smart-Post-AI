import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { getPosts, deletePost, type Post, type PostSchedule } from '../api/posts';
import { getBriefs, type BusinessBrief } from '../api/brief';
import { schedulePost, rescheduleScheduledPost } from '../api/schedule';
import { toLocalInput, parseFutureTime, friendlyScheduleError } from '../lib/scheduleTime';
import { PAGE_SIZE } from '../api/pagination';
import LoadMore from '../components/ui/LoadMore';
import PageShell from '../components/layout/PageShell';
import Icon from '../components/ui/Icon';
import { useBestTimes } from '../lib/useBestTimes';
import DateTimePicker from '../components/ui/DateTimePicker';

type Filter = 'all' | 'instagram' | 'facebook';

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// History page
// Shows every saved post, with filters by platform and brand.
export default function HistoryPage() {
  const navigate = useNavigate();

  const [posts, setPosts] = useState<Post[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  // Brand filter: a brief id, or null for every brand.
  const [brand, setBrand] = useState<number | null>(null);
  const [briefs, setBriefs] = useState<BusinessBrief[]>([]);
  const latest = useRef(0); // only the newest request may update the screen (fast filter switching)

  useEffect(() => {
    getBriefs().then(setBriefs).catch(() => {}); // the brand filter is optional; the list still works without it
  }, []);

  const fetchPosts = useCallback((f: Filter, b: number | null, offset: number) => {
    const id = ++latest.current;
    return getPosts({ limit: PAGE_SIZE, offset, platform: f === 'all' ? undefined : f, brief_id: b ?? undefined })
      .then((page) => {
        if (id !== latest.current) return;
        setPosts((prev) => (offset === 0 ? page.items : [...prev, ...page.items]));
        setTotal(page.total);
        setLoadError(false);
      })
      .catch(() => {
        if (id !== latest.current) return;
        if (offset === 0) setLoadError(true);
        else setActionError('Could not load more posts. Please try again.');
      })
      .finally(() => {
        if (id === latest.current) { setLoading(false); setLoadingMore(false); }
      });
  }, []);

  // State starts as "loading", so the first fetch needs no synchronous resets.
  useEffect(() => {
    void fetchPosts('all', null, 0);
  }, [fetchPosts]);

  function reload(f: Filter, b: number | null) {
    setLoading(true);
    setLoadError(false);
    setActionError(null);
    void fetchPosts(f, b, 0);
  }

  function changeFilter(f: Filter) {
    if (f === filter) return;
    setFilter(f);
    reload(f, brand);
  }

  function changeBrand(b: number | null) {
    if (b === brand) return;
    setBrand(b);
    reload(filter, b);
  }

  function retry() {
    reload(filter, brand);
  }

  function loadMore() {
    setLoadingMore(true);
    setActionError(null);
    void fetchPosts(filter, brand, posts.length);
  }

  // Delete post button
  // Deletes a saved post after the user confirms.
  async function handleDelete(id: number) {
    setActionError(null);
    try {
      await deletePost(id);
      // Removing one row from both the loaded list and the total keeps the next page's offset aligned.
      setPosts((prev) => prev.filter((p) => p.id !== id));
      setTotal((t) => t - 1);
    } catch {
      setActionError('Could not delete that post. Please try again.');
    }
  }

  const chip = (f: Filter) =>
    `px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${filter === f ? 'bg-white/8 text-white' : 'text-gray-500 hover:text-gray-300'}`;

  return (
    <PageShell currentPage="History" back eyebrow="Library" title="Your posts" description="Everything you have written. Copy or schedule a post, or clear out the ones you don't need.">
        <div className="flex flex-wrap items-center gap-3 mb-6">
          <div className="flex gap-1 p-1 bg-white/3 border border-white/8 rounded-xl w-fit" role="tablist" aria-label="Filter by platform">
            {(['all', 'instagram', 'facebook'] as Filter[]).map((f) => (
              <button key={f} role="tab" aria-selected={filter === f} className={`${chip(f)} capitalize`} onClick={() => changeFilter(f)}>
                {f}
              </button>
            ))}
          </div>
          {briefs.length > 1 && (
            <div className="relative">
              <select
                aria-label="Filter by brand"
                value={brand ?? ''}
                onChange={(e) => changeBrand(e.target.value ? Number(e.target.value) : null)}
                className="h-10 appearance-none rounded-xl border border-white/8 bg-white/3 pl-4 pr-9 text-sm font-semibold text-gray-300 hover:border-white/20 focus:outline-none focus:ring-2 focus:ring-blue-500/50 [color-scheme:dark] cursor-pointer"
              >
                <option value="">All brands</option>
                {briefs.map((b) => (
                  <option key={b.id} value={b.id}>{b.business_name}{b.is_shared ? ' (shared)' : ''}</option>
                ))}
              </select>
              <svg aria-hidden viewBox="0 0 20 20" fill="currentColor" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500">
                <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
              </svg>
            </div>
          )}
        </div>

        {actionError && (
          <div role="alert" className="mb-4 px-4 py-3 rounded-xl border border-red-500/30 bg-red-500/10 text-sm text-red-400">
            {actionError}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-20" role="status" aria-label="Loading posts">
            <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : loadError ? (
          <div className="text-center py-20">
            <p className="text-white font-semibold mb-1">Couldn't load your posts</p>
            <p className="text-gray-500 text-sm mb-5">Check your connection and try again.</p>
            <button onClick={retry} className="rounded-xl py-2.5 px-6 text-sm font-bold text-white bg-white/10 hover:bg-white/15 transition-colors">
              Try again
            </button>
          </div>
        ) : posts.length === 0 ? (
          <div className="text-center py-20">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-zinc-800 text-zinc-400"><Icon name="history" className="h-6 w-6" /></div>
            <p className="text-white font-semibold mb-1">
              {filter === 'all' && brand === null ? 'No posts yet' : 'No posts match these filters'}
            </p>
            <p className="text-gray-500 text-sm mb-5">
              {filter === 'all' && brand === null ? 'Write your first post and it will show up here.' : 'Try a different platform or brand.'}
            </p>
            {filter === 'all' && brand === null && (
              <button
                onClick={() => navigate('/create')}
                className="rounded-lg py-2.5 px-6 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500"
              >
                Write a post
              </button>
            )}
          </div>
        ) : (
          <>
            <ul className="space-y-3">
              {posts.map((post) => (
                <PostEntry key={post.id} post={post} onDelete={handleDelete} onScheduled={() => navigate('/schedule')} />
              ))}
            </ul>
            <LoadMore shown={posts.length} total={total} loading={loadingMore} onClick={loadMore} />
          </>
        )}
    </PageShell>
  );
}

function PostEntry({ post, onDelete, onScheduled }: { post: Post; onDelete: (id: number) => Promise<void>; onScheduled: () => void }) {
  const [expanded, setExpanded] = useState(false);
  // Index of the caption whose schedule picker is open, if any.
  const [schedulingIndex, setSchedulingIndex] = useState<number | null>(null);
  // Fetched only while the schedule box is open, not for every card in the list.
  const bestTimes = useBestTimes(schedulingIndex !== null ? post.platform : null, post.brief_id);
  const [scheduledAt, setScheduledAt] = useState('');
  const [scheduling, setScheduling] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  function openSchedule(index: number) {
    setSchedulingIndex((cur) => (cur === index ? null : index));
    setScheduledAt('');
    setScheduleError(null);
  }

  async function handleSchedule(index: number) {
    const parsed = parseFutureTime(scheduledAt);
    if ('error' in parsed) {
      setScheduleError(parsed.error);
      return;
    }
    setScheduling(true);
    setScheduleError(null);
    try {
      await schedulePost({ post_id: post.id, platform: post.platform, variation_index: index, scheduled_at: parsed.when.toISOString() });
      onScheduled();
    } catch (err: unknown) {
      setScheduleError(friendlyScheduleError(err, 'Failed to schedule post. Please try again.'));
      setScheduling(false);
    }
  }

  // Kept locally so a reschedule shows straight away without reloading the list.
  const [schedules, setSchedules] = useState<PostSchedule[]>(post.schedules ?? []);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);

  async function copy(text: string, index: number) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(index);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // Clipboard can be blocked (permissions / insecure context); the text stays selectable.
    }
  }

  async function confirmDelete() {
    setDeleting(true);
    await onDelete(post.id);
    setDeleting(false);
    setConfirming(false);
  }

  const shown = expanded ? post.variations : post.variations.slice(0, 1);

  return (
    <li className="bg-white/3 border border-white/8 rounded-2xl p-5">
      <div className="flex items-start justify-between gap-4 mb-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full border border-white/10 bg-white/5 text-gray-300 capitalize">
            {post.platform}
          </span>
          {post.brief_name && (
            <span
              className="text-xs font-semibold px-2.5 py-1 rounded-full border border-blue-500/30 bg-blue-500/10 text-blue-300"
              title="Business brief this post was written for"
            >
              {post.brief_name}
              {post.brief_tone && <span className="font-normal text-blue-300/70 capitalize"> · {post.brief_tone}</span>}
            </span>
          )}
        </div>
        <span className="text-xs text-gray-500 shrink-0">{formatDateTime(post.created_at)}</span>
      </div>

      <div className="space-y-3">
        {shown.map((text, i) => (
          <div key={i}>
            <div className="flex items-start gap-3">
              <span className="text-[10px] font-bold text-gray-600 mt-1 w-4 shrink-0">{String(i + 1).padStart(2, '0')}</span>
              <p className={`text-sm text-gray-300 leading-relaxed flex-1 whitespace-pre-line ${expanded ? '' : 'line-clamp-3'}`}>{text}</p>
              <div className="flex shrink-0 gap-1.5">
                <button
                  onClick={() => copy(text, i)}
                  className="text-xs text-gray-500 hover:text-white transition-colors px-2 py-1 rounded-md border border-white/10"
                >
                  {copied === i ? <span className="inline-flex items-center gap-1"><Icon name="check" className="h-3.5 w-3.5" />Copied</span> : 'Copy'}
                </button>
                <button
                  onClick={() => openSchedule(i)}
                  aria-expanded={schedulingIndex === i}
                  className={`text-xs transition-colors px-2 py-1 rounded-md border ${
                    schedulingIndex === i
                      ? 'border-blue-500/40 bg-blue-600/15 text-blue-400'
                      : 'border-blue-500/30 text-blue-400 hover:bg-blue-600/15'
                  }`}
                >
                  Schedule
                </button>
              </div>
            </div>

            {schedules.filter((s) => s.variation_index === i).map((s) => (
              <ScheduleBadge
                key={s.id}
                schedule={s}
                onRescheduled={(updated) => setSchedules((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))}
              />
            ))}

            {schedulingIndex === i && (
              <div className="mt-3 ml-7 rounded-xl border border-white/8 bg-white/3 px-4 py-3">
                <p className="text-xs font-bold text-gray-400 mb-2">Schedule on <span className="capitalize">{post.platform}</span></p>
                <DateTimePicker value={scheduledAt} onChange={(v) => { setScheduledAt(v); setScheduleError(null); }} bestTimes={bestTimes} />
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    onClick={() => handleSchedule(i)}
                    disabled={scheduling}
                    className="text-xs font-semibold px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-500 transition-colors disabled:opacity-50"
                  >
                    {scheduling ? 'Scheduling…' : 'Confirm'}
                  </button>
                </div>
                {scheduleError && (
                  <p role="alert" className="text-xs text-red-400 mt-2 bg-red-500/10 border border-red-500/20 rounded-lg px-2.5 py-1.5">{scheduleError}</p>
                )}
                <p className="text-[11px] text-amber-400/80 mt-2">Demo mode: scheduled posts are simulated and not really published to Facebook or Instagram.</p>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between mt-4 pt-3 border-t border-white/5">
        <button
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="text-xs font-semibold text-gray-400 hover:text-white transition-colors"
        >
          {expanded ? 'Show less' : post.variations.length > 1 ? `Show all ${post.variations.length} versions` : 'Show full post'}
        </button>

        {confirming ? (
          <span className="flex items-center gap-3 text-xs">
            <span className="text-gray-500">Delete this post?</span>
            <button onClick={confirmDelete} disabled={deleting} className="font-semibold text-red-400 hover:text-red-300 disabled:opacity-50">
              {deleting ? 'Deleting…' : 'Yes, delete'}
            </button>
            <button onClick={() => setConfirming(false)} disabled={deleting} className="text-gray-500 hover:text-white">
              Cancel
            </button>
          </span>
        ) : (
          <button onClick={() => setConfirming(true)} className="text-xs text-gray-500 hover:text-red-400 transition-colors">
            Delete
          </button>
        )}
      </div>
    </li>
  );
}

const BADGE: Record<PostSchedule['status'], { label: string; cls: string }> = {
  pending: { label: 'Scheduled', cls: 'border-yellow-500/30 bg-yellow-500/10 text-yellow-400' },
  sent: { label: 'Published', cls: 'border-green-500/30 bg-green-500/10 text-green-400' },
  failed: { label: 'Failed', cls: 'border-red-500/30 bg-red-500/10 text-red-400' },
};

// One schedule of a caption: its status and time, with an inline editor for the time while it is still pending.
function ScheduleBadge({ schedule, onRescheduled }: { schedule: PostSchedule; onRescheduled: (s: PostSchedule) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const badge = BADGE[schedule.status];

  function startEdit() {
    setValue(toLocalInput(schedule.scheduled_at));
    setError(null);
    setEditing(true);
  }

  async function save() {
    const parsed = parseFutureTime(value);
    if ('error' in parsed) {
      setError(parsed.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await rescheduleScheduledPost(schedule.id, parsed.when.toISOString());
      onRescheduled({ ...schedule, scheduled_at: updated.scheduled_at });
      setEditing(false);
    } catch (err: unknown) {
      setError(friendlyScheduleError(err, 'Could not change the time. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-2 ml-7">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-semibold ${badge.cls}`}>
          {badge.label} · <span className="ml-1 capitalize">{schedule.platform}</span>
        </span>
        <span className="text-gray-400">{formatDateTime(schedule.scheduled_at)}</span>
        {schedule.status === 'pending' && !editing && (
          <button onClick={startEdit} className="font-semibold text-blue-400 hover:text-blue-300">
            Edit time
          </button>
        )}
      </div>

      {editing && (
        <div className="mt-2 rounded-xl border border-white/8 bg-white/3 px-4 py-3">
          <DateTimePicker value={value} onChange={(v) => { setValue(v); setError(null); }} />
          <div className="mt-3 flex justify-end gap-2">
            <button
              onClick={save}
              disabled={saving}
              className="text-xs font-semibold px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-500 transition-colors disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button onClick={() => setEditing(false)} disabled={saving} className="text-xs text-gray-500 hover:text-white px-2">
              Cancel
            </button>
          </div>
          {error && (
            <p role="alert" className="text-xs text-red-400 mt-2 bg-red-500/10 border border-red-500/20 rounded-lg px-2.5 py-1.5">{error}</p>
          )}
        </div>
      )}
    </div>
  );
}
