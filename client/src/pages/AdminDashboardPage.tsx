import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  fetchAdminStats,
  fetchAdminUsers,
  adminCreateUser,
  adminUpdateUser,
  adminDeleteUser,
  type AdminUser,
  type AdminStats,
  type AiUsageStats,
} from '../api/admin';
import { useAuth } from '../context/useAuth';
import PageShell from '../components/layout/PageShell';
import { apiErrorMessage } from '../lib/apiError';
import LoadMore from '../components/ui/LoadMore';
import DailyBars, { lastTwoWeeks } from '../components/admin/DailyBars';
import { PAGE_SIZE } from '../api/pagination';

// ── Stat card ──────────────────────────────────────────────────────────────
function StatCard({ label, value, sub }: { label: string; value: number | string; sub?: string }) {
  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl px-6 py-5">
      <p className="text-xs text-white/40 uppercase tracking-widest mb-1">{label}</p>
      <p className="text-3xl font-bold text-white">{value}</p>
      {sub && <p className="text-xs text-white/30 mt-1">{sub}</p>}
    </div>
  );
}

// Same shape as the stats that replace it (cards, chart, AI usage heading, cards, chart), so nothing below moves.
function StatsSkeleton() {
  const block = (cls: string) => <div className={`rounded-2xl bg-white/5 animate-pulse ${cls}`} />;
  const cards = (cols: string, h: string) => (
    <div className={`grid grid-cols-2 ${cols} gap-4`}>{[...Array(4)].map((_, i) => <div key={i}>{block(h)}</div>)}</div>
  );
  return (
    <div className="space-y-8" role="status" aria-label="Loading stats">
      {cards('md:grid-cols-4', 'h-[106px] md:h-[98px]')}
      {block('h-[219px]')}
      <div className="space-y-4">
        <div className="h-[68px] sm:h-7 w-40 rounded bg-white/5 animate-pulse" />
        {cards('lg:grid-cols-4', 'h-[126px] lg:h-[118px]')}
        {block('h-[267px] sm:h-[247px]')}
      </div>
    </div>
  );
}

// ── AI usage ───────────────────────────────────────────────────────────────
const fmt = (n: number) => n.toLocaleString('en-GB');

// Validated categorical pair (blue, orange) for the dark cards; Gemini and Groq keep these colours everywhere.
const PROVIDER_SERIES = [
  { key: 'groq', label: 'Groq', color: '#e76624' },
  { key: 'gemini', label: 'Gemini (backup)', color: '#338ced' },
];

function AiUsageSection({ usage }: { usage: AiUsageStats }) {
  const failRate = usage.total_calls ? Math.round((usage.failed_calls / usage.total_calls) * 100) : 0;
  const provider = (name: string) => usage.by_provider.find((p) => p.provider === name) ?? { calls: 0, failed: 0 };
  const gemini = provider('gemini');
  const groq = provider('groq');

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold">AI usage</h2>
        <p className="text-xs text-white/40">
          Captions and tone checks · Groq first, Gemini as backup
          {usage.tracking_since ? ` · counted since ${new Date(usage.tracking_since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}
        </p>
      </div>

      {usage.total_calls === 0 ? (
        <div className="bg-white/5 border border-white/10 rounded-2xl px-6 py-5 text-sm text-white/40">
          No AI calls recorded yet. Every caption generation and tone check will be counted from now on.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="AI calls" value={fmt(usage.total_calls)} sub={`${fmt(usage.calls_today)} today`} />
            <StatCard label="Failed calls" value={fmt(usage.failed_calls)} sub={`${failRate}% of calls`} />
            <StatCard label="Groq calls" value={fmt(groq.calls)} sub={`${fmt(groq.failed)} failed`} />
            <StatCard label="Gemini calls (backup)" value={fmt(gemini.calls)} sub={`${fmt(gemini.failed)} failed`} />
          </div>
          <DailyBars
            title="AI calls per provider (last 14 days)"
            series={PROVIDER_SERIES}
            days={lastTwoWeeks(usage.activity, PROVIDER_SERIES.map((s) => s.key))}
          />
        </>
      )}
    </section>
  );
}

// ── User modal ─────────────────────────────────────────────────────────────
type ModalMode = 'create' | 'edit';

interface UserModalProps {
  mode: ModalMode;
  user?: AdminUser;
  onClose: () => void;
  onSaved: () => void;
}

function UserModal({ mode, user, onClose, onSaved }: UserModalProps) {
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'user' | 'admin'>(user?.role ?? 'user');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.SyntheticEvent) {
    e.preventDefault();
    setError(null);

    if (mode === 'create' && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (mode === 'edit' && password && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setSaving(true);
    try {
      if (mode === 'create') {
        await adminCreateUser({ name, email, password, role });
      } else {
        const payload: Record<string, string> = {};
        if (name !== user?.name) payload.name = name;
        if (email !== user?.email) payload.email = email;
        if (role !== user?.role) payload.role = role;
        if (password) payload.password = password;
        await adminUpdateUser(user!.id, payload);
      }
      onSaved();
    } catch (err: unknown) {
      const msg =
        apiErrorMessage(err, 'Something went wrong.');
      setError(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 16 }}
        transition={{ duration: 0.2 }}
        className="relative z-10 w-full max-w-md bg-[#111] border border-white/10 rounded-2xl p-6 shadow-2xl"
      >
        <h2 className="text-xl font-bold text-white mb-5">
          {mode === 'create' ? 'Add user' : 'Edit user'}
        </h2>

        {error && (
          <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-xl px-4 py-3 mb-4">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <input maxLength={100}
            type="text"
            placeholder="Full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full bg-white/5 border border-white/10 text-white placeholder-white/30 rounded-full py-3 px-5 focus:outline-none focus:border-white/30 transition-colors"
          />
          <input maxLength={254}
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="w-full bg-white/5 border border-white/10 text-white placeholder-white/30 rounded-full py-3 px-5 focus:outline-none focus:border-white/30 transition-colors"
          />
          <input maxLength={72}
            type="password"
            placeholder={mode === 'create' ? 'Password (min 8 chars)' : 'New password (leave blank to keep)'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required={mode === 'create'}
            minLength={mode === 'create' ? 8 : 0}
            className="w-full bg-white/5 border border-white/10 text-white placeholder-white/30 rounded-full py-3 px-5 focus:outline-none focus:border-white/30 transition-colors"
          />
          <div className="flex gap-2">
            {(['user', 'admin'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRole(r)}
                className={`flex-1 py-2.5 rounded-full text-sm font-medium transition-colors border ${
                  role === r
                    ? 'bg-white text-black border-white'
                    : 'bg-white/5 text-white/50 border-white/10 hover:border-white/30'
                }`}
              >
                {r.charAt(0).toUpperCase() + r.slice(1)}
              </button>
            ))}
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 rounded-full border border-white/10 bg-white/5 text-white hover:bg-white/10 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-3 rounded-full bg-white text-black font-semibold hover:bg-white/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {saving ? (
                <>
                  <span className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />
                  Saving…
                </>
              ) : mode === 'create' ? (
                'Add user'
              ) : (
                'Save changes'
              )}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────
export default function AdminDashboardPage() {
  const { user: me } = useAuth();

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [query, setQuery] = useState(''); // the debounced search the server was last asked for
  const latest = useRef(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statsFailed, setStatsFailed] = useState(false);
  // Until the stats arrive (or fail) the user table keeps its placeholder rows, so it can't jump under the pointer.
  const statsPending = stats === null && !statsFailed;

  const [modalMode, setModalMode] = useState<ModalMode>('create');
  const [editTarget, setEditTarget] = useState<AdminUser | undefined>();
  const [showModal, setShowModal] = useState(false);

  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [search, setSearch] = useState('');

  // One page of users, searched on the server. Only the newest request may update the screen.
  const fetchUsers = useCallback((q: string, offset: number) => {
    const id = ++latest.current;
    return fetchAdminUsers({ q: q || undefined, limit: PAGE_SIZE, offset })
      .then((page) => {
        if (id !== latest.current) return;
        setUsers((prev) => (offset === 0 ? page.items : [...prev, ...page.items]));
        setUsersTotal(page.total);
        setError(null);
      })
      .catch(() => {
        if (id === latest.current) setError('Failed to load admin data.');
      })
      .finally(() => {
        if (id === latest.current) { setLoading(false); setLoadingMore(false); }
      });
  }, []);

  // After a create / edit / delete: refresh the totals and the first page of the current search.
  async function load() {
    try {
      setStats(await fetchAdminStats());
    } catch {
      setError('Failed to load admin data.');
    }
    await fetchUsers(query, 0);
  }

  useEffect(() => {
    let ignore = false;
    fetchAdminStats()
      .then((s) => { if (!ignore) setStats(s); })
      .catch(() => { if (!ignore) { setStatsFailed(true); setError('Failed to load admin data.'); } });
    return () => { ignore = true; };
  }, []);

  // Runs on mount (query '') and again whenever the debounced search changes.
  useEffect(() => {
    void fetchUsers(query, 0);
  }, [query, fetchUsers]);

  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  function openCreate() {
    setModalMode('create');
    setEditTarget(undefined);
    setShowModal(true);
  }

  function openEdit(u: AdminUser) {
    setModalMode('edit');
    setEditTarget(u);
    setShowModal(true);
  }

  async function handleDelete(id: number) {
    setDeleting(true);
    setError(null);
    try {
      await adminDeleteUser(id);
      setDeleteConfirmId(null);
      await load();
    } catch (err: unknown) {
      const msg =
        apiErrorMessage(err, 'Failed to delete user.');
      setError(msg);
      setDeleteConfirmId(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <PageShell currentPage="Admin" width="wide" eyebrow="Admin" title="Admin dashboard" description="Platform-wide stats and user management">
      <div className="space-y-8">
        {error && (
          <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-2xl px-5 py-4">
            {error}
          </div>
        )}

        {/* Stats */}
        {statsPending ? (
          <StatsSkeleton />
        ) : stats ? (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <StatCard label="Total Users" value={stats.total_users} />
              <StatCard label="Posts Created" value={stats.total_posts} />
              <StatCard label="Posts Scheduled" value={stats.total_scheduled} />
              <StatCard label="Posts Published" value={stats.total_published} />
            </div>
            <DailyBars
              title="Posts saved (last 14 days)"
              series={[{ key: 'count', label: 'Posts', color: '#8a8a90' }]}
              days={lastTwoWeeks(stats.activity, ['count'])}
            />
            <AiUsageSection usage={stats.ai_usage} />
          </>
        ) : null}

        {/* User table */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold">Users</h2>
            <div className="flex items-center gap-3">
              <input
                type="text"
                placeholder="Search name or email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-white/5 border border-white/10 text-white placeholder-white/30 rounded-full py-2 px-4 text-sm focus:outline-none focus:border-white/30 transition-colors w-56"
              />
              <button
                onClick={openCreate}
                className="bg-white text-black text-sm font-semibold px-5 py-2 rounded-full hover:bg-white/90 transition-colors"
              >
                + Add user
              </button>
            </div>
          </div>

          <div className="border border-white/10 rounded-2xl overflow-hidden overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/10 text-white/40 text-xs uppercase tracking-wider">
                  <th className="px-5 py-3 text-left font-medium">Name</th>
                  <th className="px-5 py-3 text-left font-medium">Email</th>
                  <th className="hidden sm:table-cell px-5 py-3 text-left font-medium">Role</th>
                  <th className="hidden md:table-cell px-5 py-3 text-left font-medium">Posts</th>
                  <th className="hidden md:table-cell px-5 py-3 text-left font-medium">AI calls</th>
                  <th className="hidden md:table-cell px-5 py-3 text-left font-medium">Joined</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading || statsPending ? (
                  [...Array(4)].map((_, i) => (
                    <tr key={i} className="border-b border-white/5">
                      {[...Array(7)].map((__, j) => (
                        <td
                          key={j}
                          className={`px-5 py-4 ${j === 2 ? 'hidden sm:table-cell' : j >= 3 && j <= 5 ? 'hidden md:table-cell' : ''}`}
                        >
                          <div className="h-3 bg-white/10 rounded animate-pulse w-3/4" />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center text-white/30">
                      No users found
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="border-b border-white/5 hover:bg-white/[0.02] transition-colors">
                      <td className="px-5 py-4 font-medium">{u.name}</td>
                      <td className="px-5 py-4 text-white/60">
                        <span title={u.email} className="block max-w-[140px] truncate sm:max-w-none">
                          {u.email}
                        </span>
                      </td>
                      <td className="hidden sm:table-cell px-5 py-4">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            u.role === 'admin'
                              ? 'bg-white/10 text-white border border-white/20'
                              : 'bg-white/5 text-white/50 border border-white/10'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="hidden md:table-cell px-5 py-4 text-white/60">{u.posts_generated}</td>
                      <td className="hidden md:table-cell px-5 py-4 text-white/60">{u.ai_calls}</td>
                      <td className="hidden md:table-cell px-5 py-4 text-white/40">
                        {new Date(u.created_at).toLocaleDateString()}
                      </td>
                      <td className="px-5 py-4 text-right">
                        {deleteConfirmId === u.id ? (
                          <div className="flex items-center justify-end gap-2">
                            <span className="text-white/40 text-xs">Sure?</span>
                            <button
                              onClick={() => handleDelete(u.id)}
                              disabled={deleting}
                              className="text-xs text-red-400 hover:text-red-300 transition-colors disabled:opacity-50"
                            >
                              {deleting ? 'Deleting…' : 'Yes, delete'}
                            </button>
                            <button
                              onClick={() => setDeleteConfirmId(null)}
                              className="text-xs text-white/40 hover:text-white transition-colors"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-3">
                            <button
                              onClick={() => openEdit(u)}
                              className="text-white/40 hover:text-white transition-colors"
                            >
                              Edit
                            </button>
                            {u.id === me?.id ? (
                              <span className="text-xs text-white/30 italic">You</span>
                            ) : (
                              <button
                                onClick={() => setDeleteConfirmId(u.id)}
                                className="text-red-500/60 hover:text-red-400 transition-colors"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {!statsPending && <LoadMore shown={users.length} total={usersTotal} loading={loadingMore} onClick={() => { setLoadingMore(true); void fetchUsers(query, users.length); }} />}
        </div>
      </div>

      {/* Modal */}
      <AnimatePresence>
        {showModal && (
          <UserModal
            key={editTarget?.id ?? 'create'}
            mode={modalMode}
            user={editTarget}
            onClose={() => setShowModal(false)}
            onSaved={() => { setShowModal(false); void load(); }}
          />
        )}
      </AnimatePresence>
    </PageShell>
  );
}
