import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { getScheduledPosts, cancelScheduledPost, rescheduleScheduledPost, type ScheduledPost } from '../api/schedule';
import { toLocalInput, parseFutureTime, friendlyScheduleError } from '../lib/scheduleTime';
import { PAGE_SIZE } from '../api/pagination';
import LoadMore from '../components/ui/LoadMore';
import { getPublishLog, type PublishLogEntry } from '../api/publishLog';
import PageShell from '../components/layout/PageShell';
import Icon from '../components/ui/Icon';
import DateTimePicker from '../components/ui/DateTimePicker';

const STATUS_STYLES: Record<string, { bg: string; text: string; border: string; label: string }> = {
  pending: { bg: 'bg-yellow-500/10', text: 'text-yellow-400', border: 'border-yellow-500/30', label: 'Scheduled' },
  sent:    { bg: 'bg-green-500/10',  text: 'text-green-400',  border: 'border-green-500/30',  label: 'Sent' },
  failed:  { bg: 'bg-red-500/10',    text: 'text-red-400',    border: 'border-red-500/30',    label: 'Failed' },
};

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

type Tab = 'queue' | 'published';

const UPCOMING_LIMIT = 100;

export default function SchedulePage() {
  const navigate = useNavigate();

  const [tab, setTab] = useState<Tab>('queue');
  const [upcoming, setUpcoming] = useState<ScheduledPost[]>([]);
  const [upcomingTotal, setUpcomingTotal] = useState(0);
  const [past, setPast] = useState<ScheduledPost[]>([]);
  const [pastTotal, setPastTotal] = useState(0);
  const [publishLog, setPublishLog] = useState<PublishLogEntry[]>([]);
  const [logTotal, setLogTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState<'past' | 'log' | null>(null);
  const [cancelling, setCancelling] = useState<number | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // The whole upcoming queue (up to UPCOMING_LIMIT) so nothing due soon is ever hidden behind a "Load more";
  // the history of past posts and the publish log are paged.
  const fetchAll = useCallback(
    () =>
      Promise.all([
        getScheduledPosts({ status: 'pending', limit: UPCOMING_LIMIT }),
        getScheduledPosts({ status: 'past', limit: PAGE_SIZE }),
        getPublishLog({ limit: PAGE_SIZE }),
      ])
        .then(([up, pa, log]) => {
          setUpcoming(up.items); setUpcomingTotal(up.total);
          setPast(pa.items); setPastTotal(pa.total);
          setPublishLog(log.items); setLogTotal(log.total);
        })
        .catch(() => setLoadError(true))
        .finally(() => setLoading(false)),
    [],
  );

  // State starts as "loading", so the first fetch needs no synchronous resets.
  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  function retry() {
    setLoading(true);
    setLoadError(false);
    void fetchAll();
  }

  async function loadMore(which: 'past' | 'log') {
    setLoadingMore(which);
    setActionError(null);
    try {
      if (which === 'past') {
        const page = await getScheduledPosts({ status: 'past', limit: PAGE_SIZE, offset: past.length });
        setPast((prev) => [...prev, ...page.items]);
        setPastTotal(page.total);
      } else {
        const page = await getPublishLog({ limit: PAGE_SIZE, offset: publishLog.length });
        setPublishLog((prev) => [...prev, ...page.items]);
        setLogTotal(page.total);
      }
    } catch {
      setActionError('Could not load more. Please try again.');
    } finally {
      setLoadingMore(null);
    }
  }

  async function handleCancel(id: number) {
    setCancelling(id);
    setActionError(null);
    try {
      await cancelScheduledPost(id);
      setUpcoming((prev) => prev.filter((p) => p.id !== id));
      setUpcomingTotal((t) => t - 1);
    } catch {
      // The post may already have been published by the time the request lands.
      setActionError('Could not cancel that post. It may have just been published. Refresh to see its status.');
    } finally {
      setCancelling(null);
    }
  }

  // Keeps the upcoming queue in time order after a post is moved.
  function handleRescheduled(updated: ScheduledPost) {
    setUpcoming((prev) =>
      prev
        .map((p) => (p.id === updated.id ? { ...p, scheduled_at: updated.scheduled_at } : p))
        .sort((x, y) => new Date(x.scheduled_at).getTime() - new Date(y.scheduled_at).getTime() || x.id - y.id),
    );
  }

  const tabCls = (t: Tab) =>
    `px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
      tab === t
        ? 'bg-white/8 text-white'
        : 'text-gray-500 hover:text-gray-300'
    }`;

  return (
    <PageShell currentPage="Scheduled Posts" back eyebrow="Queue" title="Scheduled Posts" description="Manage your publishing queue and view publish history.">
        <div role="note" className="mb-6 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
          <span className="mt-0.5 inline-flex h-5 shrink-0 items-center rounded-full bg-amber-500/20 px-2 text-[10px] font-bold uppercase tracking-wider text-amber-400">Demo</span>
          <p className="text-sm text-amber-200/90">
            Demo mode: posting to Facebook or Instagram requires linking a Meta account, which needs a paid integration, so this
            project goes as far as scheduling. Publishing is simulated, and the Meta post IDs shown are made up. About 1 in 10 posts
            fails on purpose to show error handling.
          </p>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 mb-8 p-1 bg-white/3 border border-white/8 rounded-xl w-fit">
          <button className={tabCls('queue')} onClick={() => setTab('queue')}>Queue</button>
          <button className={tabCls('published')} onClick={() => setTab('published')}>
            Published
            {logTotal > 0 && (
              <span className="ml-1.5 text-xs bg-blue-500/20 text-blue-400 border border-blue-500/30 px-1.5 py-0.5 rounded-full">
                {logTotal}
              </span>
            )}
          </button>
        </div>

        {actionError && (
          <div role="alert" className="mb-4 px-4 py-3 rounded-xl border border-red-500/30 bg-red-500/10 text-sm text-red-400">
            {actionError}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-20" role="status" aria-label="Loading scheduled posts">
            <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : loadError ? (
          <div className="text-center py-20">
            <p className="text-white font-semibold mb-1">Couldn't load your scheduled posts</p>
            <p className="text-gray-500 text-sm mb-5">Check your connection and try again.</p>
            <button onClick={retry} className="rounded-xl py-2.5 px-6 text-sm font-bold text-white bg-white/10 hover:bg-white/15 transition-colors">
              Try again
            </button>
          </div>
        ) : tab === 'queue' ? (
          <QueueTab
            upcoming={upcoming}
            upcomingTotal={upcomingTotal}
            past={past}
            pastTotal={pastTotal}
            onCancel={handleCancel}
            onRescheduled={handleRescheduled}
            cancelling={cancelling}
            onCreate={() => navigate('/create')}
            onLoadMorePast={() => void loadMore('past')}
            loadingMorePast={loadingMore === 'past'}
          />
        ) : (
          <PublishedTab log={publishLog} total={logTotal} onLoadMore={() => void loadMore('log')} loadingMore={loadingMore === 'log'} />
        )}
    </PageShell>
  );
}

function QueueTab({
  upcoming, upcomingTotal, past, pastTotal, onCancel, onRescheduled, cancelling, onCreate, onLoadMorePast, loadingMorePast,
}: {
  upcoming: ScheduledPost[];
  upcomingTotal: number;
  past: ScheduledPost[];
  pastTotal: number;
  onCancel: (id: number) => void;
  onRescheduled: (post: ScheduledPost) => void;
  cancelling: number | null;
  onCreate: () => void;
  onLoadMorePast: () => void;
  loadingMorePast: boolean;
}) {
  if (upcomingTotal === 0 && pastTotal === 0) {
    return (
      <div className="text-center py-20">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-zinc-800 text-zinc-400"><Icon name="calendar" className="h-6 w-6" /></div>
        <p className="text-white font-semibold mb-1">No scheduled posts yet</p>
        <p className="text-gray-500 text-sm mb-5">Write a post and schedule it from the Create page.</p>
        <button
          onClick={onCreate}
          className="rounded-lg py-2.5 px-6 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500"
        >
          Write a post
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {upcoming.length > 0 && (
        <section>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-widest mb-3">Upcoming</p>
          <div className="space-y-3">
            {upcoming.map((post) => (
              <PostCard key={post.id} post={post} onCancel={onCancel} onRescheduled={onRescheduled} cancelling={cancelling} />
            ))}
          </div>
          {upcomingTotal > upcoming.length && (
            <p className="mt-3 text-xs text-zinc-500">Showing the next {upcoming.length} of {upcomingTotal} upcoming posts.</p>
          )}
        </section>
      )}
      {past.length > 0 && (
        <section>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-widest mb-3">Past</p>
          <div className="space-y-3">
            {past.map((post) => (
              <PostCard key={post.id} post={post} onCancel={onCancel} onRescheduled={onRescheduled} cancelling={cancelling} />
            ))}
          </div>
          <LoadMore shown={past.length} total={pastTotal} loading={loadingMorePast} onClick={onLoadMorePast} />
        </section>
      )}
    </div>
  );
}

function PublishedTab({ log, total, onLoadMore, loadingMore }: { log: PublishLogEntry[]; total: number; onLoadMore: () => void; loadingMore: boolean }) {
  if (log.length === 0) {
    return (
      <div className="text-center py-20">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-zinc-800 text-zinc-400"><Icon name="check-circle" className="h-6 w-6" /></div>
        <p className="text-white font-semibold mb-1">No published posts yet</p>
        <p className="text-gray-500 text-sm">Posts will appear here once they've been published by the scheduler.</p>
      </div>
    );
  }

  return (
    <>
    <div className="space-y-3">
      {log.map((entry) => (
        <div key={entry.id} className="bg-white/3 border border-white/8 rounded-2xl p-5">
          <div className="flex items-start justify-between gap-4 mb-2">
            <div className="flex items-center gap-2">
              <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${
                entry.status === 'published'
                  ? 'bg-green-500/10 text-green-400 border-green-500/30'
                  : 'bg-red-500/10 text-red-400 border-red-500/30'
              }`}>
                {entry.status === 'published' ? 'Published' : 'Failed'}
              </span>
              <span className="text-xs text-gray-500 capitalize">{entry.platform}</span>
            </div>
            <span className="text-xs text-gray-500 shrink-0">{formatDateTime(entry.published_at)}</span>
          </div>

          {entry.meta_post_id && (
            <div className="mt-2 flex items-center gap-2">
              <span className="text-xs text-gray-600">Meta Post ID:</span>
              <code className="text-xs text-gray-400 bg-white/5 border border-white/8 px-2 py-0.5 rounded font-mono">
                {entry.meta_post_id}
              </code>
            </div>
          )}

          {entry.error_message && (
            <p className="text-xs text-red-400 mt-2 bg-red-500/5 border border-red-500/20 rounded-lg px-3 py-2">
              {entry.error_message}
            </p>
          )}
        </div>
      ))}
    </div>
    <LoadMore shown={log.length} total={total} loading={loadingMore} onClick={onLoadMore} />
    </>
  );
}

function PostCard({
  post,
  onCancel,
  onRescheduled,
  cancelling,
}: {
  post: ScheduledPost;
  onCancel: (id: number) => void;
  onRescheduled: (post: ScheduledPost) => void;
  cancelling: number | null;
}) {
  const style = STATUS_STYLES[post.status] ?? STATUS_STYLES.pending;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  function startEdit() {
    setValue(toLocalInput(post.scheduled_at));
    setEditError(null);
    setEditing(true);
  }

  async function save() {
    const parsed = parseFutureTime(value);
    if ('error' in parsed) {
      setEditError(parsed.error);
      return;
    }
    setSaving(true);
    setEditError(null);
    try {
      onRescheduled(await rescheduleScheduledPost(post.id, parsed.when.toISOString()));
      setEditing(false);
    } catch (err: unknown) {
      setEditError(friendlyScheduleError(err, 'Could not change the time. It may have just been published. Refresh to see its status.'));
    } finally {
      setSaving(false);
    }
  }
  const variation = post.variations?.[post.variation_index] ?? '';

  return (
    <div className="bg-white/3 border border-white/8 rounded-2xl p-5">
      <div className="flex items-start justify-between gap-4 mb-3">
        <div className="flex items-center gap-2">
          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${style.bg} ${style.text} ${style.border}`}>
            {style.label}
          </span>
          <span className="text-xs text-gray-500 capitalize">{post.platform}</span>
        </div>
        <span className="text-xs text-gray-500 shrink-0">{formatDateTime(post.scheduled_at)}</span>
      </div>

      {variation && (
        <p className="text-sm text-gray-300 leading-relaxed line-clamp-3 mb-3">
          {variation}
        </p>
      )}

      {post.status === 'pending' && editing && (
        <div className="mb-3 rounded-xl border border-white/8 bg-white/3 px-4 py-3">
          <p className="text-xs font-bold text-gray-400 mb-2">New publish time</p>
          <DateTimePicker value={value} onChange={(v) => { setValue(v); setEditError(null); }} />
          <div className="mt-3 flex justify-end gap-2">
            <button
              onClick={save}
              disabled={saving}
              className="text-xs font-semibold px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-500 transition-colors disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button onClick={() => setEditing(false)} disabled={saving} className="text-xs text-gray-500 hover:text-white px-2">
              Close
            </button>
          </div>
          {editError && (
            <p role="alert" className="text-xs text-red-400 mt-2 bg-red-500/10 border border-red-500/20 rounded-lg px-2.5 py-1.5">{editError}</p>
          )}
        </div>
      )}

      {post.status === 'pending' && (
        <div className="flex items-center gap-4">
          {!editing && (
            <button onClick={startEdit} className="text-xs font-semibold text-blue-400 hover:text-blue-300 transition-colors">
              Edit time
            </button>
          )}
          <button
            onClick={() => onCancel(post.id)}
            disabled={cancelling === post.id || saving}
            className="text-xs text-gray-500 hover:text-red-400 transition-colors disabled:opacity-50 font-medium"
          >
            {cancelling === post.id ? 'Cancelling…' : 'Cancel'}
          </button>
        </div>
      )}
    </div>
  );
}
