import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { loginUser, forgotPassword } from '../api/auth';
import { useAuth } from '../context/AuthContext';
import AuthLayout from '../components/layout/AuthLayout';
import { apiErrorMessage } from '../lib/apiError';
import Icon from '../components/ui/Icon';
import { inputCls, labelCls, linkCls, primaryBtn } from '../components/ui/styles';

type Step = 'login' | 'forgot' | 'forgot-sent';

function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-400">
      <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

// Sign in page
// The sign-in screen.
export default function LoginPage() {
  const navigate = useNavigate();
  const { login } = useAuth();

  const [step, setStep] = useState<Step>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  // Login button
  // Sends the email and password to the server, saves the token and opens the dashboard.
  async function handleLogin(e: React.SyntheticEvent) {
    e.preventDefault();
    setLoginError(null);
    setIsLoggingIn(true);
    try {
      const { token, user } = await loginUser(email, password);
      login(token, user);
      navigate('/dashboard');
    } catch (err: unknown) {
      const msg =
        apiErrorMessage(err, 'Sorry, your password was incorrect. Please double-check your credentials.');
      setLoginError(msg);
    } finally {
      setIsLoggingIn(false);
    }
  }

  // Forgot password button
  // Asks the server to make a password reset link for this email.
  async function handleForgot(e: React.SyntheticEvent) {
    e.preventDefault();
    setForgotError(null);
    setIsSending(true);
    try {
      await forgotPassword(forgotEmail);
      setStep('forgot-sent');
    } catch {
      setForgotError('Could not send reset email. Please try again.');
    } finally {
      setIsSending(false);
    }
  }

  if (step === 'forgot-sent') {
    return (
      <AuthLayout title="Check your email" footer={<button type="button" onClick={() => setStep('login')} className={linkCls}>Back to log in</button>}>
        <div className="flex items-start gap-3 text-sm text-zinc-300">
          <Icon name="check-circle" className="mt-0.5 h-5 w-5 shrink-0 text-green-400" />
          <p>If an account exists for <span className="font-medium text-white">{forgotEmail}</span>, we've sent a link to reset your password.</p>
        </div>
      </AuthLayout>
    );
  }

  if (step === 'forgot') {
    return (
      <AuthLayout
        title="Reset your password"
        subtitle="Enter your email and we'll send you a link to reset your password."
        footer={<button type="button" onClick={() => setStep('login')} className={linkCls}>Back to log in</button>}
      >
        {forgotError && <ErrorBox>{forgotError}</ErrorBox>}
        <form onSubmit={handleForgot} className="space-y-4">
          <div>
            <label htmlFor="forgot-email" className={labelCls}>Email</label>
            <input maxLength={254} id="forgot-email" type="email" required autoComplete="email" placeholder="you@example.com" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} className={inputCls} />
          </div>
          <button type="submit" disabled={isSending} className={`${primaryBtn} w-full`}>{isSending ? 'Sending…' : 'Send reset link'}</button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Log in"
      subtitle="Welcome back. Log in to manage your posts."
      footer={<>Don't have an account? <Link to="/register" className={linkCls}>Sign up</Link></>}
    >
      {loginError && <ErrorBox>{loginError}</ErrorBox>}
      <form onSubmit={handleLogin} className="space-y-4">
        <div>
          <label htmlFor="login-email" className={labelCls}>Email</label>
          <input maxLength={254} id="login-email" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="login-password" className="text-sm font-medium text-zinc-300">Password</label>
            <button
              type="button"
              onClick={() => {
                setForgotEmail(email);
                setStep('forgot');
              }}
              className={`text-sm ${linkCls}`}
            >
              Forgot password?
            </button>
          </div>
          <div className="relative">
            <input maxLength={256} id="login-password" type={showPassword ? 'text' : 'password'} required autoComplete="current-password" placeholder="Your password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputCls} pr-16`} />
            {password && (
              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-pressed={showPassword} className="absolute inset-y-0 right-0 px-3 text-sm text-zinc-400 hover:text-white">
                {showPassword ? 'Hide' : 'Show'}
              </button>
            )}
          </div>
        </div>
        <button type="submit" disabled={isLoggingIn} className={`${primaryBtn} w-full`}>{isLoggingIn ? 'Logging in…' : 'Log in'}</button>
      </form>
    </AuthLayout>
  );
}
