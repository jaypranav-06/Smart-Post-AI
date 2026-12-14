import { apiErrorMessage } from './apiError';

const pad = (n: number) => String(n).padStart(2, '0');

// A Date → the value a datetime-local input expects, in the user's local time.
function toInputValue(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// An ISO time from the API → a datetime-local input value.
export function toLocalInput(iso: string): string {
  return toInputValue(new Date(iso));
}

// Shared check for the schedule and reschedule pickers: an error message, or the chosen time.
export function parseFutureTime(value: string): { error: string } | { when: Date } {
  if (!value) return { error: 'Please choose a date and time.' };
  const when = new Date(value);
  if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) return { error: 'Please choose a time in the future.' };
  return { when };
}

export function friendlyScheduleError(err: unknown, fallback: string): string {
  const raw = apiErrorMessage(err, '');
  // Never surface raw backend field names (e.g. "scheduled_at must be ...") to users.
  return raw && /scheduled_at/.test(raw) ? 'Please choose a time in the future.' : raw || fallback;
}
