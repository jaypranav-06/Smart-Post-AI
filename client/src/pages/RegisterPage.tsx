import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { registerUser } from '../api/auth';
import { useAuth } from '../context/AuthContext';
import AuthLayout from '../components/layout/AuthLayout';
import { apiErrorMessage } from '../lib/apiError';
import Icon from '../components/ui/Icon';
import { inputCls, labelCls, linkCls, primaryBtn } from '../components/ui/styles';

function getPasswordStrength(pass: string): { label: string; color: string; width: string } {
  if (!pass) return { label: '', color: 'bg-zinc-800', width: '0%' };
  let score = 0;
  if (pass.length >= 8) score += 1;
  if (/[A-Z]/.test(pass) && /[a-z]/.test(pass)) score += 1;
  if (/[0-9]/.test(pass)) score += 1;
  if (/[^A-Za-z0-9]/.test(pass)) score += 1;

  if (score <= 1) return { label: 'Weak', color: 'bg-red-500', width: '25%' };
  if (score === 2) return { label: 'Fair', color: 'bg-amber-500', width: '50%' };
  if (score === 3) return { label: 'Good', color: 'bg-blue-500', width: '75%' };
  return { label: 'Strong', color: 'bg-green-500', width: '100%' };
}

// Sign up page
// The screen for creating a new account.
export default function RegisterPage() {
  const navigate = useNavigate();
  const { login } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const strength = getPasswordStrength(password);

  // Sign up button
  // Sends the name, email and password to the server and logs the new user in.
  async function handleSubmit(e: React.SyntheticEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    setIsSubmitting(true);
    try {
      const { token, user } = await registerUser(name, email, password);
      login(token, user);
      navigate('/dashboard');
    } catch (err: unknown) {
      const msg =
        apiErrorMessage(err, 'Registration failed. Please try a different email.');
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Write, schedule and publish social posts for your business."
      footer={<>Already have an account? <Link to="/login" className={linkCls}>Log in</Link></>}
    >
      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-400">
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="reg-email" className={labelCls}>Email</label>
          <input maxLength={254} id="reg-email" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
        </div>

        <div>
          <label htmlFor="reg-name" className={labelCls}>Full name</label>
          <input maxLength={100} id="reg-name" type="text" required autoComplete="name" placeholder="Full Name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </div>

        <div>
          <label htmlFor="reg-password" className={labelCls}>Password</label>
          <div className="relative">
            <input maxLength={72} id="reg-password" type={showPassword ? 'text' : 'password'} required autoComplete="new-password" placeholder="Password (min 8 chars)" value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputCls} pr-16`} />
            {password && (
              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-pressed={showPassword} className="absolute inset-y-0 right-0 px-3 text-sm text-zinc-400 hover:text-white">
                {showPassword ? 'Hide' : 'Show'}
              </button>
            )}
          </div>

          {password && (
            <div className="mt-2 space-y-1">
              <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-800">
                <div className={`h-full ${strength.color} transition-all duration-300`} style={{ width: strength.width }} />
              </div>
              <div className="flex justify-between text-xs text-zinc-500">
                <span>Strength: {strength.label}</span>
                <span>Min 8 characters</span>
              </div>
            </div>
          )}
        </div>

        <p className="text-xs text-zinc-500">
          To write captions, your brief, ideas and photos are sent to Groq (or Google Gemini as backup).{' '}
          <Link to="/privacy" className={linkCls}>Privacy notice</Link>
        </p>

        <button type="submit" disabled={isSubmitting} className={`${primaryBtn} w-full`}>{isSubmitting ? 'Creating account…' : 'Sign up'}</button>
      </form>
    </AuthLayout>
  );
}
