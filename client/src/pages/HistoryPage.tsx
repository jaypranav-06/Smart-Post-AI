import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { getPosts, deletePost, type Post } from '../api/posts';
import { PAGE_SIZE } from '../api/pagination';
import LoadMore from '../components/ui/LoadMore';
import PageShell from '../components/layout/PageShell';
import Icon from '../components/ui/Icon';

type Filter = 'all' | 'instagram' | 'facebook';

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function HistoryPage() {
  const navigate = useNavigate();

  const [posts, setPosts] = useState<Post[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const latest = useRef(0); // only the newest request may update the screen (fast filter switching)

  const fetchPosts = useCallback((f: Filter, offset: number) => {
    const id = ++latest.current;
    return getPosts({ limit: PAGE_SIZE, offset, platform: f === 'all' ? undefined : f })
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
    void fetchPosts('all', 0);
  }, [fetchPosts]);

  function changeFilter(f: Filter) {
    if (f === filter) return;
    setFilter(f);
    setLoading(true);
    setLoadError(false);
    setActionError(null);
    void fetchPosts(f, 0);
  }

  function retry() {
    setLoading(true);
    setLoadError(false);
    void fetchPosts(filter, 0);
  }

  function loadMore() {
    setLoadingMore(true);
    setActionError(null);
    void fetchPosts(filter, posts.length);
  }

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
    <PageShell currentPage="History" back eyebrow="Library" title="Your posts" description="Everything you have written. Copy a post or clear out the ones you don't need.">
        <div className="flex gap-1 mb-6 p-1 bg-white/3 border border-white/8 rounded-xl w-fit" role="tablist" aria-label="Filter by platform">
          {(['all', 'instagram', 'facebook'] as Filter[]).map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} className={`${chip(f)} capitalize`} onClick={() => changeFilter(f)}>
              {f}
            </button>
          ))}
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
              {filter === 'all' ? 'No posts yet' : `No ${filter} posts`}
            </p>
            <p className="text-gray-500 text-sm mb-5">
              {filter === 'all' ? 'Write your first post and it will show up here.' : 'Try a different filter.'}
            </p>
            {filter === 'all' && (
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
                <PostEntry key={post.id} post={post} onDelete={handleDelete} />
              ))}
            </ul>
            <LoadMore shown={posts.length} total={total} loading={loadingMore} onClick={loadMore} />
          </>
        )}
    </PageShell>
  );
}

function PostEntry({ post, onDelete }: { post: Post; onDelete: (id: number) => Promise<void> }) {
  const [expanded, setExpanded] = useState(false);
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
        </div>
        <span className="text-xs text-gray-500 shrink-0">{formatDateTime(post.created_at)}</span>
      </div>

      <div className="space-y-3">
        {shown.map((text, i) => (
          <div key={i} className="flex items-start gap-3">
            <span className="text-[10px] font-bold text-gray-600 mt-1 w-4 shrink-0">{String(i + 1).padStart(2, '0')}</span>
            <p className={`text-sm text-gray-300 leading-relaxed flex-1 whitespace-pre-line ${expanded ? '' : 'line-clamp-3'}`}>{text}</p>
            <button
              onClick={() => copy(text, i)}
              className="text-xs text-gray-500 hover:text-white transition-colors shrink-0 px-2 py-1 rounded-md border border-white/10"
            >
              {copied === i ? <span className="inline-flex items-center gap-1"><Icon name="check" className="h-3.5 w-3.5" />Copied</span> : 'Copy'}
            </button>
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
