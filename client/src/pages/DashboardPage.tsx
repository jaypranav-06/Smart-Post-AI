import { useAuth } from '../context/AuthContext';
import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { getStats, type Stats } from '../api/stats';
import PageShell from '../components/layout/PageShell';
import Icon from '../components/ui/Icon';
import type { IconName } from '../components/ui/iconPaths';

const FEATURES: { path: string; label: string; description: string; icon: IconName }[] = [
  { path: '/create', label: 'Write a post', description: 'Write a post for Instagram or Facebook, then copy it or schedule it for later.', icon: 'create' },
  { path: '/history', label: 'Your posts', description: 'Browse, copy and delete everything you have written so far.', icon: 'history' },
  { path: '/schedule', label: 'Scheduled posts', description: 'View and manage posts queued for publishing. Cancel upcoming posts anytime.', icon: 'calendar' },
  { path: '/brief', label: 'Business brief', description: 'Set your business name, industry, target audience, and preferred tone of voice.', icon: 'clipboard' },
];

// Dashboard page
// The home page: shows the user's post counts and links to each part of the app.
export default function DashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    getStats().then(setStats).catch(() => {});
  }, []);

  const firstName = user?.name?.split(' ')[0] ?? 'there';

  return (
    <PageShell currentPage="Dashboard" hero eyebrow="Dashboard" title={`Hey, ${firstName}.`} description={<span className="text-lg">What are you creating today?</span>}>
      <div className="mb-8 grid grid-cols-3 gap-3">
        {[
          { label: 'Posts created', value: stats ? String(stats.posts_generated) : '—' },
          { label: 'Scheduled', value: stats ? String(stats.posts_scheduled) : '—' },
          { label: 'Published', value: stats ? String(stats.posts_published) : '—' },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3">
            <p className="text-xl font-bold text-white">{stat.value}</p>
            <p className="mt-0.5 text-xs text-zinc-500">{stat.label}</p>
          </div>
        ))}
      </div>

      <h2 className="mb-4 text-xs font-semibold uppercase tracking-wider text-zinc-500">Quick actions</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {FEATURES.map((feature) => (
          <Link
            key={feature.path}
            to={feature.path}
            className="group flex flex-col rounded-xl border border-zinc-800 bg-zinc-900 p-6 transition-colors hover:border-zinc-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
          >
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-800 text-blue-400">
              <Icon name={feature.icon} className="h-5 w-5" />
            </div>
            <h3 className="mb-1.5 text-base font-semibold text-white">{feature.label}</h3>
            <p className="text-sm leading-relaxed text-zinc-400">{feature.description}</p>
            <span className="mt-auto inline-flex items-center gap-1.5 pt-5 text-sm font-medium text-blue-400 group-hover:text-blue-300">
              Open <Icon name="arrow-right" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        ))}
      </div>
    </PageShell>
  );
}
