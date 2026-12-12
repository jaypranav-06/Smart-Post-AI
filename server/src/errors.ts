// An error whose message is safe to show to API clients, with the HTTP status to send.
// Anything that is NOT an AppError (or a validation / body-parser / known database error) is treated
// as a bug: it is logged on the server and the client only sees "Internal server error".
export class AppError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'AppError';
  }
}

// Postgres unique-constraint violation (e.g. two sign-ups with the same email racing each other).
export function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505';
}
