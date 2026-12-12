import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../Navbar';
import Icon from '../ui/Icon';

type PageShellProps = {
  /** Label shown in the phone top bar. */
  currentPage: string;
  title: ReactNode;
  eyebrow?: string;
  description?: ReactNode;
  /** Show a "Back to Dashboard" link above the title. */
  back?: boolean;
  /** `wide` is for data-heavy pages (the admin console); everything else shares one column. */
  width?: 'default' | 'wide';
  /** Larger title, used by the dashboard greeting. */
  hero?: boolean;
  children: ReactNode;
};

// One layout for every signed-in page, so the sidebar, the content column, the gutters and the header
// sit in exactly the same place on every route. Pages supply content; this owns the geometry.
export default function PageShell({ currentPage, title, eyebrow, description, back = false, width = 'default', hero = false, children }: PageShellProps) {
  return (
    <div className="min-h-screen bg-zinc-950 text-white md:pl-[72px] lg:pl-64 pb-24 md:pb-10">
      <Navbar currentPage={currentPage} />

      <main className={`relative z-10 mx-auto w-full px-4 py-8 sm:px-6 md:py-10 lg:px-8 ${width === 'wide' ? 'max-w-6xl' : 'max-w-3xl'}`}>
        <header className="mb-8">
          {/* Eyebrow on the left, back link on the right: both share one row, so the title sits at the same
              height on every page whether or not it has a back link. */}
          {(eyebrow || back) && (
            <div className="mb-2 flex items-center justify-between gap-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-400">{eyebrow}</p>
              {back && (
                <Link to="/dashboard" className="inline-flex shrink-0 items-center gap-1.5 rounded text-xs text-gray-500 transition-colors hover:text-gray-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60">
                  <Icon name="chevron-left" className="h-3.5 w-3.5" />
                  Back to Dashboard
                </Link>
              )}
            </div>
          )}
          <h1 className={`font-extrabold tracking-tight text-white ${hero ? 'mb-2 text-4xl sm:text-5xl' : 'mb-1 text-3xl'}`}>{title}</h1>
          {description && <div className="text-sm text-gray-400">{description}</div>}
        </header>

        {children}
      </main>
    </div>
  );
}
