import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Icon from './ui/Icon';
import Logo from './ui/Logo';
import type { IconName } from './ui/iconPaths';

interface NavbarProps {
  currentPage?: string;
}

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60';

// Every sidebar row is built from the same pieces: a 48px-tall row, a fixed 24px icon box, then the label.
// Icons, the avatar and "More" therefore share one column and one label position — nothing can drift.
const rowCls = (active: boolean) =>
  `group relative flex h-12 w-full items-center gap-4 rounded-lg px-3 text-sm transition-colors md:justify-center lg:justify-start ${FOCUS} ${
    active ? 'bg-zinc-800 font-semibold text-white' : 'text-zinc-400 hover:bg-zinc-900 hover:text-white'
  }`;

function RowContent({ label, active, children }: { label: string; active: boolean; children: ReactNode }) {
  return (
    <>
      {active && <span aria-hidden className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r bg-blue-500" />}
      <span className="grid h-6 w-6 shrink-0 place-items-center">{children}</span>
      {/* Labels show from lg up; on tablets the sidebar is an icon-only rail (the title attribute is the tooltip). */}
      <span className="hidden truncate lg:block">{label}</span>
    </>
  );
}

function NavItem({ to, label, active, children }: { to: string; label: string; active: boolean; children: ReactNode }) {
  return (
    <Link to={to} title={label} aria-current={active ? 'page' : undefined} className={rowCls(active)}>
      <RowContent label={label} active={active}>{children}</RowContent>
    </Link>
  );
}

const navIcon = (name: IconName) => <Icon name={name} className="h-6 w-6" />;

export default function Navbar({ currentPage }: NavbarProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  const isAdmin = user?.role === 'admin';
  const firstName = user?.name?.split(' ')[0] ?? 'Profile';
  const initial = user?.name?.charAt(0).toUpperCase() || 'U';

  // Close the More menu on an outside click or Escape.
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => { if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  function handleLogout() {
    logout();
    navigate('/login');
  }

  const at = (path: string) => pathname === path;
  // A plain circle with the user's initial.
  const avatar = (size: string, active: boolean) => (
    <span className={`grid ${size} place-items-center rounded-full bg-zinc-700 text-[10px] font-semibold text-white ${active ? 'ring-2 ring-blue-500' : ''}`}>{initial}</span>
  );

  // Phone bottom bar: 44px square tap targets, one style for every item.
  const tab = (active: boolean) => `flex h-11 w-11 items-center justify-center rounded-lg transition-colors ${FOCUS} ${active ? 'bg-zinc-800 text-white' : 'text-zinc-400'}`;

  return (
    <>
      {/* ── Desktop / tablet sidebar ── */}
      <aside aria-label="Sidebar" className="fixed inset-y-0 left-0 z-50 hidden w-[72px] select-none flex-col justify-between border-r border-zinc-800 bg-zinc-950 px-3 py-5 md:flex lg:w-64">
        <div className="space-y-6">
          <Link to="/dashboard" aria-label="SmartPost — home" className={`flex h-12 items-center rounded-lg px-3 md:justify-center lg:justify-start ${FOCUS}`}>
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-blue-600 text-xs font-bold text-white lg:hidden">SP</span>
            <span className="hidden lg:block"><Logo className="text-xl" /></span>
          </Link>

          <nav aria-label="Main" className="space-y-1">
            <NavItem to="/dashboard" label="Home" active={at('/dashboard')}>{navIcon('home')}</NavItem>
            <NavItem to="/create" label="Create" active={at('/create')}>{navIcon('create')}</NavItem>
            <NavItem to="/history" label="History" active={at('/history')}>{navIcon('history')}</NavItem>
            <NavItem to="/schedule" label="Scheduled" active={at('/schedule')}>{navIcon('calendar')}</NavItem>
            <NavItem to="/brief" label="Business brief" active={at('/brief')}>{navIcon('briefcase')}</NavItem>
            {isAdmin && <NavItem to="/admin" label="Admin dashboard" active={at('/admin')}>{navIcon('shield')}</NavItem>}
            <NavItem to="/profile" label={firstName} active={at('/profile')}>{avatar('h-6 w-6', at('/profile'))}</NavItem>
          </nav>
        </div>

        <div ref={moreRef} className="relative border-t border-zinc-800 pt-3">
          {moreOpen && (
            <div role="menu" className="absolute bottom-full left-0 z-50 mb-2 w-56 space-y-1 rounded-lg border border-zinc-800 bg-zinc-900 p-2 shadow-xl lg:right-0 lg:w-auto">
              <Link role="menuitem" to="/profile" onClick={() => setMoreOpen(false)} className={`flex items-center rounded-md px-3 py-2.5 text-sm text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white ${FOCUS}`}>
                Profile settings
              </Link>
              {isAdmin && (
                <Link role="menuitem" to="/admin" onClick={() => setMoreOpen(false)} className={`flex items-center rounded-md px-3 py-2.5 text-sm text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white ${FOCUS}`}>
                  Admin dashboard
                </Link>
              )}
              <button role="menuitem" onClick={handleLogout} className={`flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-left text-sm text-red-400 transition-colors hover:bg-zinc-800 ${FOCUS}`}>
                <Icon name="logout" className="h-4 w-4" />
                <span>Log out</span>
              </button>
            </div>
          )}

          <button onClick={() => setMoreOpen((v) => !v)} aria-haspopup="menu" aria-expanded={moreOpen} title="More" className={rowCls(moreOpen)}>
            <span className="grid h-6 w-6 shrink-0 place-items-center"><Icon name="more" className="h-6 w-6" /></span>
            <span className="hidden truncate lg:block">More</span>
          </button>
        </div>
      </aside>

      {/* ── Phone top bar ── */}
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-zinc-800 bg-zinc-950 px-4 py-3 md:hidden">
        <Link to="/dashboard" aria-label="SmartPost — home" className={`rounded ${FOCUS}`}>
          <Logo className="text-lg" />
        </Link>
        <div className="flex items-center gap-3">
          {currentPage && <span className="text-sm text-zinc-400">{currentPage}</span>}
          <button onClick={handleLogout} title="Log out" aria-label="Log out" className={`flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:text-white ${FOCUS}`}>
            <Icon name="logout" className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* ── Phone bottom bar ── */}
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-around border-t border-zinc-800 bg-zinc-950 px-2 py-2 md:hidden">
        <Link to="/dashboard" aria-label="Home" aria-current={at('/dashboard') ? 'page' : undefined} className={tab(at('/dashboard'))}>{navIcon('home')}</Link>
        <Link to="/history" aria-label="History" aria-current={at('/history') ? 'page' : undefined} className={tab(at('/history'))}>{navIcon('history')}</Link>
        <Link to="/create" aria-label="Create a post" aria-current={at('/create') ? 'page' : undefined} className={`flex h-11 w-11 items-center justify-center rounded-lg bg-blue-600 text-white ${FOCUS}`}>{navIcon('create')}</Link>
        <Link to="/schedule" aria-label="Scheduled posts" aria-current={at('/schedule') ? 'page' : undefined} className={tab(at('/schedule'))}>{navIcon('calendar')}</Link>
        <Link to="/brief" aria-label="Business brief" aria-current={at('/brief') ? 'page' : undefined} className={tab(at('/brief'))}>{navIcon('briefcase')}</Link>
        {isAdmin && <Link to="/admin" aria-label="Admin dashboard" aria-current={at('/admin') ? 'page' : undefined} className={tab(at('/admin'))}>{navIcon('shield')}</Link>}
        <Link to="/profile" aria-label="Profile" aria-current={at('/profile') ? 'page' : undefined} className={tab(at('/profile'))}>{avatar('h-7 w-7', at('/profile'))}</Link>
      </nav>
    </>
  );
}
