import React, { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { resetPassword } from '../api/auth';
import AuthLayout from '../components/layout/AuthLayout';
import Icon from '../components/ui/Icon';
import { inputCls, labelCls, linkCls, primaryBtn } from '../components/ui/styles';

// Reset password page
// Opened from the reset link; lets the user choose a new password.
export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: React.SyntheticEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    if (!token) {
      setError('Missing reset token. Please use the link from your email.');
      return;
    }

    setIsSubmitting(true);
    try {
      await resetPassword(token, password);
      setDone(true);
    } catch {
      setError('This reset link is invalid or has expired.');
    } finally {
      setIsSubmitting(false);
    }
  }

  if (done) {
    return (
      <AuthLayout title="Password changed">
        <div className="flex items-start gap-3 text-sm text-zinc-300">
          <Icon name="check-circle" className="mt-0.5 h-5 w-5 shrink-0 text-green-400" />
          <p>Your password has been updated. You can now log in to SmartPost.</p>
        </div>
        <button type="button" onClick={() => navigate('/login')} className={`${primaryBtn} mt-6 w-full`}>Go to log in</button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create A Strong Password"
      subtitle="Your password must be at least 8 characters long."
      footer={<Link to="/login" className={`inline-flex items-center gap-1.5 ${linkCls}`}><Icon name="arrow-left" className="h-4 w-4" />Back to log in</Link>}
    >
      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-400">
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="new-password" className={labelCls}>New password</label>
          <div className="relative">
            <input maxLength={72} id="new-password" type={showPassword ? 'text' : 'password'} required autoComplete="new-password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputCls} pr-16`} />
            {password && (
              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-pressed={showPassword} className="absolute inset-y-0 right-0 px-3 text-sm text-zinc-400 hover:text-white">
                {showPassword ? 'Hide' : 'Show'}
              </button>
            )}
          </div>
        </div>
        <div>
          <label htmlFor="confirm-password" className={labelCls}>Confirm new password</label>
          <input maxLength={72} id="confirm-password" type={showPassword ? 'text' : 'password'} required autoComplete="new-password" placeholder="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputCls} />
        </div>
        <button type="submit" disabled={isSubmitting} className={`${primaryBtn} w-full`}>{isSubmitting ? 'Updating…' : 'Reset password'}</button>
      </form>
    </AuthLayout>
  );
}
