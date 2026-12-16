import { Request, Response, NextFunction } from 'express';

// Runs after requireAuth, which already loaded the role from the database — so this is always current.
// HOW IT WORKS - Admin only: if the user is not an admin, the request is refused with 403.
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required' });
    return;
  }
  next();
}
