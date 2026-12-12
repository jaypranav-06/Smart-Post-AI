import { z } from 'zod';

// Shared field rules. Limits match the database columns (varchar(255)) and bcrypt (it only reads the first
// 72 bytes of a password), so bad input is answered with a 400 instead of a database error.
export const nameField = z.string().trim().min(1, 'Name is required').max(100, 'Name must be at most 100 characters');

export const emailField = (message = 'Invalid email address') =>
  z.string().trim().toLowerCase().max(254, 'Email must be at most 254 characters').email(message);

export const passwordField = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .refine((p) => Buffer.byteLength(p, 'utf8') <= 72, 'Password must be at most 72 characters');
