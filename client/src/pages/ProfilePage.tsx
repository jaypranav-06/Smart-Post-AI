import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { deleteMyAccount, downloadMyData, updateProfile } from '../api/auth';
import { useAuth } from '../context/AuthContext';
import PageShell from '../components/layout/PageShell';
import { apiErrorMessage } from '../lib/apiError';
import Icon from '../components/ui/Icon';

export default function ProfilePage() {
  const navigate = useNavigate();
  const { user, updateUser } = useAuth();

  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    setIsSubmitting(true);
    try {
      const { user: updated, token } = await updateProfile({ name, email });
      updateUser(updated, token);
      setSuccess(true);
    } catch (err: unknown) {
      const msg =
        apiErrorMessage(err, 'Failed to update profile. Please try again.');
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputCls = "w-full bg-white/3 border border-white/8 text-white placeholder-gray-600 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500/30 transition";
  const labelCls = "block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2";

  return (
    <PageShell currentPage="Profile" back eyebrow="Account" title="Your profile" description="Update your name or email address.">
      <div className="max-w-md">
        {/* Avatar */}
        <div className="flex items-center gap-4 mb-8 p-4 bg-white/3 border border-white/8 rounded-2xl">
          <div className="w-12 h-12 rounded-xl bg-blue-500 flex items-center justify-center text-white text-lg font-black shrink-0">
            {(user?.name ?? '').charAt(0).toUpperCase()}
          </div>
          <div>
            <p className="text-white font-semibold text-sm">{user?.name}</p>
            <p className="text-gray-500 text-xs">{user?.email}</p>
          </div>
        </div>

        {error && (
          <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-xl px-4 py-3 mb-6">
            {error}
          </div>
        )}
        {success && (
          <div className="bg-green-500/10 border border-green-500/30 text-green-400 text-sm rounded-xl px-4 py-3 mb-6">
            <span className="inline-flex items-center gap-2"><Icon name="check-circle" className="h-4 w-4" />Profile updated successfully.</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className={labelCls}>Full name</label>
            <input maxLength={100}
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputCls}
              placeholder="Your full name"
            />
          </div>

          <div>
            <label className={labelCls}>Email address</label>
            <input maxLength={254}
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputCls}
              placeholder="you@example.com"
            />
          </div>

          <div className="flex gap-3 pt-2 border-t border-white/5">
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg py-3 px-7 text-sm font-semibold text-white transition-colors disabled:opacity-50 flex items-center gap-2 bg-blue-600 hover:bg-blue-500"
            >
              {isSubmitting ? (
                <>
                  <span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Saving…
                </>
              ) : 'Save changes'}
            </button>
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="text-sm text-gray-500 hover:text-gray-300 px-4 py-3 transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>

        <YourData isAdmin={user?.role === 'admin'} />
      </div>
    </PageShell>
  );
}

// Download everything SmartPost stores about you, or delete the account for good (password to confirm).
function YourData({ isAdmin }: { isAdmin: boolean }) {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [downloading, setDownloading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDownload() {
    setError(null);
    setDownloading(true);
    try {
      await downloadMyData();
    } catch (err: unknown) {
      setError(apiErrorMessage(err, 'Could not download your data. Please try again.'));
    } finally {
      setDownloading(false);
    }
  }

  async function handleDelete(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setDeleting(true);
    try {
      await deleteMyAccount(password);
      logout();
      navigate('/login', { replace: true });
    } catch (err: unknown) {
      setError(apiErrorMessage(err, 'Could not delete your account. Please try again.'));
      setDeleting(false);
    }
  }

  return (
    <section className="mt-12 space-y-4 border-t border-white/5 pt-8" aria-labelledby="your-data">
      <div>
        <h2 id="your-data" className="text-base font-semibold text-white">Your data</h2>
        <p className="mt-1 text-sm text-gray-500">
          See what is stored and sent to the AI in the <Link to="/privacy" className="text-blue-400 hover:text-blue-300">privacy notice</Link>.
        </p>
      </div>

      {error && (
        <div role="alert" className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-xl px-4 py-3">{error}</div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/8 bg-white/3 p-4">
        <div>
          <p className="text-sm font-semibold text-white">Download my data</p>
          <p className="text-xs text-gray-500">Your account, briefs, posts and schedules as a JSON file.</p>
        </div>
        <button
          type="button"
          onClick={handleDownload}
          disabled={downloading}
          className="rounded-lg border border-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/5 disabled:opacity-50"
        >
          {downloading ? 'Preparing…' : 'Download'}
        </button>
      </div>

      <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-4">
        <p className="text-sm font-semibold text-white">Delete my account</p>
        {isAdmin ? (
          <p className="mt-1 text-xs text-gray-400">Admin accounts can't be deleted here. Ask another admin to remove it.</p>
        ) : !confirming ? (
          <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-gray-400">Permanently removes your account, briefs, posts and schedules. This can't be undone.</p>
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="rounded-lg border border-red-500/40 px-4 py-2 text-sm font-semibold text-red-400 hover:bg-red-500/10"
            >
              Delete account
            </button>
          </div>
        ) : (
          <form onSubmit={handleDelete} className="mt-3 space-y-3">
            <label htmlFor="delete-password" className="block text-xs text-gray-300">Enter your password to confirm. This can't be undone.</label>
            <input
              id="delete-password"
              type="password"
              required
              autoComplete="current-password"
              maxLength={200}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-white/3 border border-white/8 text-white rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-red-500/50"
            />
            <div className="flex gap-3">
              <button
                type="submit"
                disabled={deleting || !password}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {deleting ? 'Deleting…' : 'Permanently delete my account'}
              </button>
              <button
                type="button"
                onClick={() => { setConfirming(false); setPassword(''); setError(null); }}
                disabled={deleting}
                className="text-sm text-gray-400 hover:text-white"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
