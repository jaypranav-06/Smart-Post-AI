import { Request, Response, NextFunction } from 'express';

// Postgres `integer` ceiling. Anything larger would be rejected by the database as "out of range".
const MAX_INT = 2_147_483_647;

// Used as `router.param('id', validateIdParam)`. A malformed id can never match a row, so answer 404
// here instead of letting the database throw (which surfaced as a 500 with a SQL error message).
export function validateIdParam(_req: Request, res: Response, next: NextFunction, value: string): void {
  const id = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(id) || id < 1 || id > MAX_INT) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  next();
}
