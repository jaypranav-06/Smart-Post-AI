import { useEffect, useRef, useState } from 'react';
import { type BestTimes } from '../../api/posts';

// Value format matches what the pages already store and validate: local "YYYY-MM-DDTHH:mm", or '' for none.
type Props = {
  value: string;
  onChange: (value: string) => void;
  // Suggested weekly posting times; the next few upcoming ones are offered as one-click picks.
  bestTimes?: BestTimes | null;
};

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
// Every 30 minutes across the day, as minutes after midnight; anything else goes through the custom editor.
const TIME_SLOTS = Array.from({ length: 48 }, (_, i) => i * 30);
const CUSTOM = 'custom';

const pad = (n: number) => String(n).padStart(2, '0');

function toValue(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromValue(value: string): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function at(day: Date, minutesOfDay: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutesOfDay / 60), minutesOfDay % 60);
}

function formatTime(minutesOfDay: number): string {
  const h = Math.floor(minutesOfDay / 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(minutesOfDay % 60)} ${h < 12 ? 'AM' : 'PM'}`;
}

// Shortcuts for the times people schedule most; ones already in the past are left out.
function quickPicks(now: Date): { label: string; date: Date }[] {
  const inAnHour = new Date(now.getTime() + 60 * 60 * 1000);
  inAnHour.setMinutes(Math.ceil(inAnHour.getMinutes() / 15) * 15, 0, 0);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const daysToMonday = ((8 - now.getDay()) % 7) || 7;
  const nextMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysToMonday);
  return [
    { label: 'In 1 hour', date: inAnHour },
    { label: 'Tonight 7 PM', date: at(now, 19 * 60) },
    { label: 'Tomorrow 9 AM', date: at(tomorrow, 9 * 60) },
    { label: 'Next Mon 9 AM', date: at(nextMonday, 9 * 60) },
  ].filter((p) => p.date.getTime() > now.getTime() + 60 * 1000);
}

// The next `count` dates that fall in the suggested weekly windows, soonest first.
// HOW IT WORKS - Next three best times: look at the next 7 days and pick the 3 soonest suggested times.
function nextBestTimes(best: BestTimes, now: Date, count = 3): Date[] {
  const found: Date[] = [];
  for (let offset = 0; offset < 8; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    for (const w of best.windows) {
      if (w.day !== day.getDay()) continue;
      const [h, m] = w.time.split(':').map(Number);
      const d = at(day, h * 60 + m);
      if (d.getTime() > now.getTime() + 5 * 60 * 1000) found.push(d);
    }
  }
  return found.sort((a, b) => a.getTime() - b.getTime()).slice(0, count);
}

function bestLabel(d: Date, now: Date): string {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const day = sameDay(d, now) ? 'Today' : sameDay(d, tomorrow) ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short' });
  return `${day} ${formatTime(d.getHours() * 60 + d.getMinutes()).replace(':00', '')}`;
}

export default function DateTimePicker({ value, onChange, bestTimes }: Props) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const selected = fromValue(value);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  // Bumped when the time changes from outside the custom editor, so the editor shows the new numbers.
  const [customKey, setCustomKey] = useState(0);
  const [month, setMonth] = useState(() => {
    const base = selected ?? now;
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });
  const wrapper = useRef<HTMLDivElement>(null);

  // Close the calendar on an outside click or Escape.
  useEffect(() => {
    if (!calendarOpen) return;
    const onDown = (e: MouseEvent) => {
      if (wrapper.current && !wrapper.current.contains(e.target as Node)) setCalendarOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setCalendarOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [calendarOpen]);

  const selectedMinutes = selected ? selected.getHours() * 60 + selected.getMinutes() : null;
  const day = selected ?? today;
  // On today, only times still ahead are offered.
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const slots = sameDay(day, today) ? TIME_SLOTS.filter((m) => m > nowMinutes) : TIME_SLOTS;
  // A time that is not a half-hour slot (e.g. 2:43 PM, or "in 1 hour") is shown as a custom time.
  const isCustom = customOpen || (selectedMinutes !== null && !slots.includes(selectedMinutes));
  const selectValue = selectedMinutes === null && !customOpen ? '' : isCustom ? CUSTOM : String(selectedMinutes);

  function onSelectTime(v: string) {
    if (v === CUSTOM) {
      setCustomOpen(true);
      setCustomKey((k) => k + 1);
      // Start the editor from the chosen time, or the next hour.
      if (selectedMinutes === null) onChange(toValue(at(day, Math.min((now.getHours() + 1) * 60, 23 * 60 + 59))));
      return;
    }
    setCustomOpen(false);
    onChange(toValue(at(day, Number(v))));
  }

  function pickDay(d: Date) {
    // Keep the chosen time when changing day; with none yet, 9 AM, or the next free slot if that has passed today.
    let minutes = selectedMinutes ?? 9 * 60;
    if (sameDay(d, today) && minutes <= nowMinutes) minutes = Math.ceil((nowMinutes + 1) / 30) * 30;
    onChange(toValue(at(d, Math.min(minutes, 23 * 60 + 30))));
    setCalendarOpen(false);
  }

  function pickQuick(d: Date) {
    setCustomOpen(false);
    setCustomKey((k) => k + 1);
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    onChange(toValue(d));
  }

  const isCurrentMonth = month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth();
  const leading = (month.getDay() + 6) % 7; // Monday-first grid
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1)),
  ];

  const inPast = selected !== null && selected.getTime() <= now.getTime();
  const field =
    'h-8 rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs text-white hover:border-white/20 focus:outline-none focus:ring-2 focus:ring-blue-500/50';

  return (
    <div ref={wrapper} className="space-y-2.5">
      {bestTimes && (
        <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2">
          <p className="text-[11px] font-semibold text-amber-300">Best times to post</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {nextBestTimes(bestTimes, now).map((d) => {
              const active = selected !== null && selected.getTime() === d.getTime();
              return (
                <button
                  key={d.getTime()}
                  type="button"
                  onClick={() => pickQuick(d)}
                  aria-pressed={active}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                    active ? 'border-amber-300/60 bg-amber-400 text-black' : 'border-amber-400/30 text-amber-200 hover:bg-amber-400/15'
                  }`}
                >
                  {bestLabel(d, now)}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px] text-gray-400">{bestTimes.reason}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {quickPicks(now).map((p) => {
          const active = selected !== null && selected.getTime() === p.date.getTime();
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => pickQuick(p.date)}
              aria-pressed={active}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                active ? 'border-blue-500/60 bg-blue-600 text-white' : 'border-white/10 bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      <div className="relative flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setCalendarOpen((o) => !o)}
          aria-expanded={calendarOpen}
          aria-haspopup="dialog"
          className={`${field} relative w-36 whitespace-nowrap pl-8 pr-7 text-left ${selected ? '' : 'text-gray-500'}`}
        >
          <CalendarIcon />
          {selected ? selected.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : 'Choose day'}
          <Chevron />
        </button>

        <div className="relative">
          <ClockIcon />
          <select
            aria-label="Time"
            value={selectValue}
            onChange={(e) => onSelectTime(e.target.value)}
            className={`${field} w-28 cursor-pointer appearance-none pl-8 pr-7 [color-scheme:dark] ${selected ? '' : 'text-gray-500'}`}
          >
            {selectValue === '' && <option value="" disabled>Time</option>}
            <option value={CUSTOM}>{isCustom ? 'Custom' : 'Custom…'}</option>
            {slots.map((m) => <option key={m} value={m}>{formatTime(m)}</option>)}
          </select>
          <Chevron />
        </div>

        {isCustom && selectedMinutes !== null && (
          <CustomTime key={customKey} minutes={selectedMinutes} onChange={(m) => onChange(toValue(at(day, m)))} fieldCls={field} />
        )}

        {calendarOpen && (
          <div role="dialog" aria-label="Choose a day" className="absolute left-0 top-11 z-20 w-60 rounded-xl border border-white/10 bg-zinc-900 p-2.5 shadow-xl shadow-black/40">
            <div className="mb-1.5 flex items-center justify-between">
              <button
                type="button"
                aria-label="Previous month"
                disabled={isCurrentMonth}
                onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
                className="flex h-6 w-6 items-center justify-center rounded-md text-gray-400 hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <MonthArrow dir="prev" />
              </button>
              <p className="text-xs font-semibold text-white">{month.toLocaleString('en-GB', { month: 'long', year: 'numeric' })}</p>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
                className="flex h-6 w-6 items-center justify-center rounded-md text-gray-400 hover:bg-white/10 hover:text-white"
              >
                <MonthArrow dir="next" />
              </button>
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center">
              {WEEKDAYS.map((w, i) => <span key={i} className="py-0.5 text-[10px] font-semibold text-gray-600">{w}</span>)}
              {cells.map((d, i) => {
                if (!d) return <span key={`blank-${i}`} />;
                const past = d < today;
                const isSelected = selected !== null && sameDay(d, selected);
                return (
                  <button
                    key={d.getDate()}
                    type="button"
                    disabled={past}
                    onClick={() => pickDay(d)}
                    aria-pressed={isSelected}
                    aria-label={d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
                    className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full text-[11px] ${
                      isSelected
                        ? 'bg-blue-600 font-bold text-white'
                        : past
                          ? 'cursor-not-allowed text-gray-700'
                          : `text-gray-300 hover:bg-white/10 ${sameDay(d, today) ? 'ring-1 ring-blue-500/60' : ''}`
                    }`}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {inPast && <p className="text-xs text-red-400">That time has already passed. Pick a later one.</p>}
    </div>
  );
}

// Exact time entry (any minute, e.g. 2:43 PM): hour, minute and an AM/PM toggle.
function CustomTime({ minutes, onChange, fieldCls }: { minutes: number; onChange: (m: number) => void; fieldCls: string }) {
  const h24 = Math.floor(minutes / 60);
  const pm = h24 >= 12;
  const [hourText, setHourText] = useState(String(h24 % 12 === 0 ? 12 : h24 % 12));
  const [minuteText, setMinuteText] = useState(pad(minutes % 60));

  // Commits only complete, valid values, so typing "1" on the way to "11" does not jump around.
  function commit(hText: string, mText: string, isPm: boolean) {
    const h = Number(hText);
    const m = Number(mText);
    if (!Number.isInteger(h) || h < 1 || h > 12 || !Number.isInteger(m) || m < 0 || m > 59 || mText === '') return;
    onChange(((h % 12) + (isPm ? 12 : 0)) * 60 + m);
  }

  const box = `${fieldCls} w-10 px-0 text-center`;
  return (
    <div className="inline-flex items-center gap-1" role="group" aria-label="Custom time">
      <input
        aria-label="Hour"
        inputMode="numeric"
        maxLength={2}
        value={hourText}
        onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setHourText(v); commit(v, minuteText, pm); }}
        onBlur={() => setHourText(String(h24 % 12 === 0 ? 12 : h24 % 12))}
        className={box}
      />
      <span className="text-xs text-gray-500">:</span>
      <input
        aria-label="Minute"
        inputMode="numeric"
        maxLength={2}
        value={minuteText}
        onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setMinuteText(v); commit(hourText, v, pm); }}
        onBlur={() => setMinuteText(pad(minutes % 60))}
        className={box}
      />
      <div className="ml-0.5 flex h-8 rounded-lg border border-white/10 bg-white/5 p-0.5">
        {(['AM', 'PM'] as const).map((label) => {
          const on = (label === 'PM') === pm;
          return (
            <button
              key={label}
              type="button"
              aria-pressed={on}
              onClick={() => commit(hourText, minuteText, label === 'PM')}
              className={`rounded-md px-2 text-[11px] font-semibold ${on ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'}`}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Small icons, vertically centred inside the 32px-tall fields.
function Chevron() {
  return (
    <svg aria-hidden viewBox="0 0 20 20" fill="currentColor" className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500">
      <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg aria-hidden viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500">
      <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
      <path d="M3 8.5h14M7 2.5v3.5M13 2.5v3.5" strokeLinecap="round" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg aria-hidden viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500">
      <circle cx="10" cy="10" r="7.25" />
      <path d="M10 6v4l2.5 1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MonthArrow({ dir }: { dir: 'prev' | 'next' }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" fill="currentColor" className={`h-4 w-4 ${dir === 'prev' ? 'rotate-90' : '-rotate-90'}`}>
      <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
    </svg>
  );
}
