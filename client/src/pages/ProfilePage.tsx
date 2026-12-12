import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { updateProfile } from '../api/auth';
import { useAuth } from '../context/AuthContext';
import PageShell from '../components/layout/PageShell';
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
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to update profile. Please try again.';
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
      </div>
    </PageShell>
  );
}
