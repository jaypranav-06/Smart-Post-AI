import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import db from '../db/connection';
import { SafeUser } from '../types';
import { emailField, nameField, passwordField } from '../validation';

function makeTransport() {
  const port = Number(process.env.SMTP_PORT) || 587;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.ethereal.email',
    port,
    // 465 is implicit TLS and needs `secure`; 587 connects in plain text and upgrades with STARTTLS.
    // Without this a provider on 465 (Gmail supports it) just hangs.
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

// Copy-pasted example values ("replace_with_…") count as not configured, so a half-set-up .env
// doesn't fail on every request with an opaque 535 from the mail server.
const SMTP_PLACEHOLDER = /^(replace|your[_-]|changeme|xxx)/i;

function isSmtpConfigured(): boolean {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS } = process.env;
  return Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS) && !SMTP_PLACEHOLDER.test(SMTP_USER!) && !SMTP_PLACEHOLDER.test(SMTP_PASS!);
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const registerSchema = z.object({
  name: nameField,
  email: emailField('Invalid email address'),
  password: passwordField,
});

const loginSchema = z.object({
  email: emailField('Invalid email address'),
  password: z.string().min(1).max(256),
});

function signToken(user: SafeUser): string {
  // Token create
  // A JWT that holds the user's id and role and lasts 7 days.
  return jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role },
    process.env.JWT_SECRET as string,
    { expiresIn: '7d' },
  );
}

// Account sign up
// Check the details, hash the password with bcrypt, save the user, return a login token.
export async function register(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { name, email, password } = registerSchema.parse(req.body);

    const existing = await db('users').where({ email }).first();
    if (existing) {
      res.status(409).json({ error: 'Email already in use' });
      return;
    }

    // Password bcrypt
    // Bcrypt turns the password into a hash. The real password is never saved.
    // 12 salt rounds — balance between security and response time on modest hardware
    const password_hash = await bcrypt.hash(password, 12);

    const [user]: SafeUser[] = await db('users')
      .insert({ name, email, password_hash })
      .returning(['id', 'name', 'email', 'role', 'created_at', 'updated_at']);

    const token = signToken(user);
    res.status(201).json({ user, token });
  } catch (err) {
    next(err);
  }
}

// Login check
// Find the user by email, compare the password with the saved hash, return a token.
export async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email, password } = loginSchema.parse(req.body);

    const user = await db('users').where({ email }).first();
    if (!user) {
      // Return the same message for unknown email and wrong password to prevent user enumeration
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const safeUser: SafeUser = { id: user.id, name: user.name, email: user.email, role: user.role, created_at: user.created_at, updated_at: user.updated_at };
    const token = signToken(safeUser);
    res.json({ user: safeUser, token });
  } catch (err) {
    next(err);
  }
}

export async function me(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await db('users')
      .where({ id: req.user!.id })
      .select('id', 'name', 'email', 'role', 'created_at', 'updated_at')
      .first();
    res.json({ user });
  } catch (err) {
    next(err);
  }
}

const updateProfileSchema = z.object({
  name: nameField.optional(),
  email: emailField('Invalid email').optional(),
});

export async function updateProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.id;
    const data = updateProfileSchema.parse(req.body);

    if (data.email) {
      const existing = await db('users').where({ email: data.email }).whereNot({ id: userId }).first();
      if (existing) {
        res.status(409).json({ error: 'Email already in use' });
        return;
      }
    }

    const [updated]: SafeUser[] = await db('users')
      .where({ id: userId })
      .update({ ...data, updated_at: db.fn.now() })
      .returning(['id', 'name', 'email', 'role', 'created_at', 'updated_at']);

    const newToken = signToken(updated);
    res.json({ user: updated, token: newToken });
  } catch (err) {
    next(err);
  }
}

const forgotPasswordSchema = z.object({
  email: emailField('Invalid email address'),
});

// Password reset link
// Makes a reset link. Email is not set up yet, so in development the link is printed in the server log.
export async function forgotPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email } = forgotPasswordSchema.parse(req.body);

    // Always respond with success to prevent email enumeration
    res.json({ message: 'If that email exists, a reset link has been sent.' });

    const user = await db('users').where({ email }).first();
    if (!user) return;

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await db('password_reset_tokens').insert({ user_id: user.id, token, expires_at: expiresAt });

    const resetUrl = `${process.env.CLIENT_URL}/reset-password?token=${token}`;

    if (!isSmtpConfigured()) {
      if (process.env.NODE_ENV === 'production') {
        console.error('SMTP is not configured, so the password reset email was not sent. Set SMTP_HOST, SMTP_USER and SMTP_PASS.');
      } else {
        // Dev convenience only — the link is a credential, so it is never logged in production.
        console.warn(`SMTP is not configured — password reset link for ${email} (dev only): ${resetUrl}`);
      }
      return;
    }

    const transporter = makeTransport();
    const info = await transporter.sendMail({
      from: process.env.SMTP_FROM || `"SmartPost" <${process.env.SMTP_USER}>`,
      to: email,
      subject: 'Reset your SmartPost password',
      html: `
        <p>Hi ${escapeHtml(user.name)},</p>
        <p>Click the link below to reset your password. It expires in 1 hour.</p>
        <p><a href="${resetUrl}">${resetUrl}</a></p>
        <p>If you didn't request this, ignore this email.</p>
      `,
    });

    // Only Ethereal (the free test mailbox) returns a preview URL; real providers return false.
    const preview = nodemailer.getTestMessageUrl(info);
    if (preview) console.log(`Password reset email preview: ${preview}`);
  } catch (err) {
    next(err);
  }
}

const resetPasswordSchema = z.object({
  token: z.string().min(1).max(128),
  password: passwordField,
});

// Password reset save
// Checks the reset link is valid and not expired, then saves the new password as a hash.
export async function resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { token, password } = resetPasswordSchema.parse(req.body);

    const row = await db('password_reset_tokens')
      .where({ token, used: false })
      .where('expires_at', '>', new Date())
      .first();

    if (!row) {
      res.status(400).json({ error: 'Reset link is invalid or has expired.' });
      return;
    }

    const password_hash = await bcrypt.hash(password, 12);

    await db.transaction(async (trx) => {
      await trx('users').where({ id: row.user_id }).update({ password_hash, updated_at: trx.fn.now() });
      await trx('password_reset_tokens').where({ id: row.id }).update({ used: true });
    });

    res.json({ message: 'Password updated. You can now sign in.' });
  } catch (err) {
    next(err);
  }
}
