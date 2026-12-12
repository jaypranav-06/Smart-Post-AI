import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Logo from '../ui/Logo';

// The frame for the signed-out pages (log in, register, reset password): logo, one card, a line of links.
export default function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 px-4 py-10 text-white">
      <Link to="/login" aria-label="SmartPost" className="mb-8 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60">
        <Logo className="text-2xl" />
      </Link>

      <div className="w-full max-w-sm rounded-xl border border-zinc-800 bg-zinc-900 p-6 sm:p-8">
        <h1 className="text-xl font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-400">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </div>

      {footer && <p className="mt-6 text-sm text-zinc-400">{footer}</p>}
      <p className="mt-10 text-xs text-zinc-600">© 2026 SmartPost · BSc Computer Science Project</p>
    </div>
  );
}
