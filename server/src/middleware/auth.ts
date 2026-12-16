import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import db from '../db/connection';
import { SafeUser } from '../types';

// Verifies the JWT, then loads the account it names. Two reasons for the lookup:
//  - a deleted user's token (valid for up to 7 days) must stop working immediately;
//  - the role is taken from the database, not the token, so demoting an admin takes effect at once.
// HOW IT WORKS - Check login token: every protected request must send a valid token, or it gets 401.
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No token provided' });
    return;
  }

  let payload: SafeUser;
  try {
    payload = jwt.verify(authHeader.slice(7), process.env.JWT_SECRET as string) as SafeUser;
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }

  if (!Number.isInteger(payload?.id)) {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }

  try {
    const account = await db('users').where({ id: payload.id }).first('id', 'name', 'email', 'role');
    if (!account) {
      res.status(401).json({ error: 'This account no longer exists' });
      return;
    }
    req.user = { ...payload, name: account.name, email: account.email, role: account.role };
    next();
  } catch (err) {
    next(err);
  }
}
