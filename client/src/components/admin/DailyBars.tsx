import { useState } from 'react';

export type BarSeries = { key: string; label: string; color: string };
type Day = { date: string; values: Record<string, number> };

const DAYS = 14;
const fmt = (n: number) => n.toLocaleString('en-GB');
const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

// Fills the days the API left out (no activity) so the chart always spans the last 14 days, oldest first.
export function lastTwoWeeks(rows: { date: string; [key: string]: number | string }[], keys: string[], now = Date.now()): Day[] {
  const byDate = new Map(rows.map((r) => [String(r.date).slice(0, 10), r]));
  return Array.from({ length: DAYS }, (_, i) => {
    const date = new Date(now - (DAYS - 1 - i) * 86_400_000).toLocaleDateString('en-CA');
    const row = byDate.get(date);
    return { date, values: Object.fromEntries(keys.map((k) => [k, Number(row?.[k] ?? 0)])) };
  });
}

// A 14-day bar chart; with more than one series the bars are stacked, with a legend. Hovering (or focusing)
// a day shows its numbers, and the same figures are available as a table.
export default function DailyBars({ title, series, days }: { title: string; series: BarSeries[]; days: Day[] }) {
  const [active, setActive] = useState<number | null>(null);
  const totals = days.map((d) => series.reduce((sum, s) => sum + d.values[s.key], 0));
  const max = Math.max(...totals, 1);
  const total = totals.reduce((a, b) => a + b, 0);

  return (
    <figure className="bg-white/5 border border-white/10 rounded-2xl px-6 py-5" data-chart={title}>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-4">
        <span className="text-xs text-white/40 uppercase tracking-widest">{title}</span>
        <span className="text-xs text-white/50">{fmt(total)} in 14 days</span>
      </figcaption>

      {series.length > 1 && (
        <ul className="flex flex-wrap gap-4 mb-3 text-xs text-white/60" aria-label="Legend">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
              {s.label}
            </li>
          ))}
        </ul>
      )}

      <div className="relative">
        <div className="flex items-end gap-1.5 h-24 border-b border-white/10" role="list" aria-label={title}>
          {days.map((d, i) => (
            <div
              key={d.date}
              role="listitem"
              tabIndex={0}
              aria-label={`${dayLabel(d.date)}: ${series.map((s) => `${fmt(d.values[s.key])} ${s.label}`).join(', ')}`}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              // The whole column is the hover target, not just the (possibly tiny) bar.
              className="flex-1 h-full flex flex-col-reverse justify-start gap-[2px] rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
            >
              {series.map((s, si) => {
                const v = d.values[s.key];
                if (!v) return null;
                const isTop = series.slice(si + 1).every((t) => !d.values[t.key]);
                return (
                  <div
                    key={s.key}
                    data-bar
                    className={isTop ? 'rounded-t-[4px]' : ''}
                    style={{ height: `calc(${(v / max) * 100}% - 2px)`, minHeight: 2, background: s.color, opacity: active === null || active === i ? 1 : 0.55 }}
                  />
                );
              })}
            </div>
          ))}
        </div>

        {active !== null && (
          <div
            className="pointer-events-none absolute -top-2 z-10 rounded-lg border border-white/10 bg-black px-2.5 py-1.5 text-[11px] text-white whitespace-nowrap shadow-lg"
            style={{ left: `${((active + 0.5) / DAYS) * 100}%`, transform: `translate(${active > DAYS / 2 ? '-100%' : '0'}, -100%)` }}
          >
            <p className="font-semibold mb-0.5">{dayLabel(days[active].date)}</p>
            {series.map((s) => (
              <p key={s.key} className="flex items-center gap-1.5 text-white/80">
                {series.length > 1 && <span className="inline-block w-2 h-2 rounded-sm" style={{ background: s.color }} aria-hidden />}
                {s.label}: <span className="font-semibold text-white">{fmt(days[active].values[s.key])}</span>
              </p>
            ))}
          </div>
        )}
      </div>

      <div className="flex justify-between mt-1.5 text-[10px] text-white/30">
        <span>{dayLabel(days[0].date)}</span>
        <span>Today</span>
      </div>

      <details className="mt-3 text-xs text-white/50">
        <summary className="cursor-pointer hover:text-white/80 w-fit">Show as table</summary>
        <table className="mt-2 w-full text-left">
          <thead>
            <tr className="text-white/40">
              <th className="font-medium py-1">Day</th>
              {series.map((s) => <th key={s.key} className="font-medium py-1 text-right">{s.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date} className="border-t border-white/5">
                <td className="py-1">{dayLabel(d.date)}</td>
                {series.map((s) => <td key={s.key} className="py-1 text-right tabular-nums text-white/70">{fmt(d.values[s.key])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
