import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Logo from '../components/ui/Logo';
import { useAuth } from '../context/useAuth';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold text-white">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-zinc-300">{children}</div>
    </section>
  );
}

// Privacy notice: what SmartPost stores, what it sends to the AI providers, and the user's choices.
// Public, so it can be read before signing up.
export default function PrivacyPage() {
  const { user } = useAuth();
  return (
    <div className="min-h-screen bg-zinc-950 px-4 py-10 text-white">
      <div className="mx-auto max-w-2xl">
        <Link to={user ? '/dashboard' : '/login'} aria-label="SmartPost" className="inline-block rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60">
          <Logo className="text-2xl" />
        </Link>
        <h1 className="mt-8 text-2xl font-semibold">Privacy notice</h1>
        <p className="mt-2 text-sm text-zinc-400">How SmartPost handles your information. SmartPost is a BSc Computer Science project.</p>

        <div className="mt-8 space-y-8">
          {/* HOW IT WORKS - Data store: what SmartPost saves in the database.
              users (name, email, hashed password, role), business_briefs, generated_posts,
              scheduled_posts and publish_log, and ai_usage (no text or photos).
              Photos are never saved. */}
          <Section title="What we store">
            <ul className="list-disc space-y-1 pl-5">
              <li>Your account: name, email address and a securely hashed password (never the password itself).</li>
              <li>Your business briefs: business name, industry, audience, tone and the other details you enter.</li>
              <li>The posts you save, when you schedule them, and the result of each (simulated) publish.</li>
              <li>A record of each AI request you make (when, which provider, success or failure, and its size), so the admin can watch usage and limits. It does not include your text or photos.</li>
            </ul>
            <p>Photos you attach are used for that request only and are not stored.</p>
          </Section>

          <Section title="What is sent to the AI providers">
            <p>
              To write captions and check their tone, SmartPost sends your business brief, your post idea or caption, and any photo
              you attach to <strong>Groq</strong>. If Groq is unavailable, the same request goes to <strong>Google Gemini</strong> instead.
              Nothing else is sent: not your password, and not your email address.
            </p>
            <p>
              These providers handle the request under their own terms and privacy policies. Please don't put other people's
              personal details (for example customers' names or faces) in ideas, captions or photos.
            </p>
          </Section>

          <Section title="Facebook and Instagram">
            <p>Publishing is simulated in this version: nothing is sent to Meta, and no Facebook or Instagram account is connected.</p>
          </Section>

          <Section title="Email">
            <p>Your email address is used to sign in and, if you ask, to send you a password-reset link. We don't send marketing email.</p>
          </Section>

          <Section title="Your choices">
            <ul className="list-disc space-y-1 pl-5">
              <li>See and change your name and email on your profile.</li>
              <li><strong>Download your data</strong> as a file from your profile at any time.</li>
              <li>
                <strong>Delete your account</strong> from your profile. This permanently removes your account, briefs, posts and schedules.
                The AI request records are kept without your name, so usage totals stay correct.
              </li>
            </ul>
            <p>Your data is kept until you delete your account.</p>
          </Section>
        </div>

        <p className="mt-10 text-sm">
          <Link to={user ? '/profile' : '/register'} className="font-semibold text-blue-400 hover:text-blue-300">
            {user ? 'Go to your profile' : 'Back to sign up'}
          </Link>
        </p>
      </div>
    </div>
  );
}
