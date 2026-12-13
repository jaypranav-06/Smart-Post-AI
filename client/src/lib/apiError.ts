// Our API answers failures with { error: "<message>" }, but other layers do not: Vercel returns
// { error: { code, message } } when a function crashes or times out, and a proxy may send HTML.
// Only ever hand a string to the UI, or React throws when it tries to render the object.
export function apiErrorMessage(err: unknown, fallback: string): string {
  const error = (err as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
  return typeof error === 'string' && error.trim() ? error : fallback;
}
