import { Request, Response, NextFunction } from 'express';
import { STATUS_CODES } from 'http';
import { ZodError } from 'zod';
import { AppError } from '../errors';

// Centralised error handler — mounted last in the Express middleware chain.
// Rule: clients only ever see messages we chose to show them. Validation problems, body-parser problems,
// AppErrors and a few well-understood database errors get a 4xx; everything else is a bug, so it is logged
// here and answered with a generic 500 (never SQL, stack traces or library messages).
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  // Some handlers respond first and keep working (e.g. forgotPassword sends its reply, then the
  // email). A failure after that point can't be sent to the client, so log it instead of
  // throwing "Cannot set headers after they are sent".
  if (res.headersSent) {
    console.error('Error after response was sent:', err);
    return;
  }

  if (err instanceof ZodError) {
    const firstMessage = err.issues[0]?.message || 'Validation failed';
    res.status(400).json({
      error: firstMessage,
      details: err.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.status).json({ error: err.message });
    return;
  }

  const e = err as { status?: unknown; statusCode?: unknown; type?: unknown; code?: unknown; constraint?: unknown };

  // body-parser / http-errors: malformed JSON (400), body too large (413), unsupported charset (415), …
  const httpStatus = typeof e?.status === 'number' ? e.status : typeof e?.statusCode === 'number' ? e.statusCode : undefined;
  if (httpStatus && httpStatus >= 400 && httpStatus < 500) {
    const message =
      e.type === 'entity.parse.failed' ? 'Request body is not valid JSON'
      : e.type === 'entity.too.large' ? 'Request body is too large'
      : STATUS_CODES[httpStatus] ?? 'Bad request';
    res.status(httpStatus).json({ error: message });
    return;
  }

  // Postgres errors that mean "the client sent something the database can't take".
  switch (e?.code) {
    case '23505':                                                                                    // unique violation
      res.status(409).json({ error: String(e.constraint ?? '').includes('email') ? 'Email already in use' : 'That value is already in use' });
      return;
    case '23503': res.status(409).json({ error: 'A related record does not exist' }); return;        // foreign key
    case '22001': res.status(400).json({ error: 'One of the values is too long' }); return;          // string too long
    case '22P02': case '22003': case '22007': case '22008':                                          // bad text / range / date
      res.status(400).json({ error: 'One of the values is invalid' }); return;
  }

  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
}
