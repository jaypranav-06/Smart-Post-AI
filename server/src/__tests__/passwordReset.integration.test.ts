import request from 'supertest';
import app from './testServer';
import db from '../db/connection';
import nodemailer from 'nodemailer';
import { registerUser, removeUsers, TestUser } from './helpers';

// Only the mail transport is mocked; tokens, passwords and logins use the real database.
const mockSendMail = jest.fn();
jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({ sendMail: (...args: unknown[]) => mockSendMail(...args) })),
  getTestMessageUrl: jest.fn(() => false),
}));

const email = 'reset-user@example.com';
const GENERIC = { message: 'If that email exists, a reset link has been sent.' };
const realEnv = { ...process.env };

// forgot-password replies first and sends the mail afterwards, so poll for the side effects.
async function waitFor<T>(fn: () => Promise<T | undefined | false>, ms = 3000): Promise<T | undefined> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v as T;
    await new Promise((r) => setTimeout(r, 50));
  }
  return undefined;
}
const tokenRow = (userId: number) => db('password_reset_tokens').where({ user_id: userId }).orderBy('id', 'desc').first();
const forgot = (e: string) => request(app).post('/api/auth/forgot-password').send({ email: e });
const reset = (token: string, password: string) => request(app).post('/api/auth/reset-password').send({ token, password });
const login = (e: string, password: string) => request(app).post('/api/auth/login').send({ email: e, password });

describe('Password reset', () => {
  let user: TestUser;
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeAll(async () => {
    await db.migrate.latest();
    user = await registerUser(email, 'Reset User', 'Original-Pw-1');
  });

  beforeEach(async () => {
    mockSendMail.mockReset();
    mockSendMail.mockResolvedValue({});
    await db('password_reset_tokens').where({ user_id: user.id }).del();
    Object.assign(process.env, { SMTP_HOST: 'smtp.test', SMTP_PORT: '587', SMTP_USER: 'mailer@test.dev', SMTP_PASS: 'secret', CLIENT_URL: 'http://client.test' });
    delete process.env.SMTP_FROM;
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    process.env = realEnv;
    await removeUsers(email);
    await db.destroy();
  });

  describe('POST /forgot-password', () => {
    it('stores a 1-hour token and emails a reset link to the user', async () => {
      const res = await forgot(email);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(GENERIC);

      const row = await waitFor(() => tokenRow(user.id));
      expect(row.token).toMatch(/^[0-9a-f]{64}$/);
      expect(row.used).toBe(false);
      const ttl = new Date(row.expires_at).getTime() - Date.now();
      expect(ttl).toBeGreaterThan(55 * 60_000);
      expect(ttl).toBeLessThanOrEqual(60 * 60_000);

      await waitFor(async () => mockSendMail.mock.calls.length > 0);
      const mail = mockSendMail.mock.calls[0][0];
      expect(mail.to).toBe(email);
      expect(mail.from).toContain('mailer@test.dev');
      expect(mail.html).toContain(`http://client.test/reset-password?token=${row.token}`);
    });

    it('matches the account regardless of letter case or surrounding spaces', async () => {
      await forgot('  RESET-User@Example.COM ');

      expect(await waitFor(() => tokenRow(user.id))).toBeDefined();
    });

    it.each([
      ['587', '587', false],
      ['465 (implicit TLS)', '465', true],
      ['unset (defaults to 587)', '', false],
    ])('opens the SMTP connection correctly for port %s', async (_label, port, secure) => {
      process.env.SMTP_PORT = port;
      (nodemailer.createTransport as jest.Mock).mockClear();

      await forgot(email);
      await waitFor(async () => mockSendMail.mock.calls.length > 0); // the whole async tail, so nothing leaks into the next test

      expect((nodemailer.createTransport as jest.Mock).mock.calls[0][0]).toMatchObject({ port: Number(port) || 587, secure });
    });

    it('uses SMTP_FROM as the sender when set', async () => {
      process.env.SMTP_FROM = '"SmartPost" <no-reply@smartpost.test>';
      await forgot(email);
      await waitFor(async () => mockSendMail.mock.calls.length > 0);

      expect(mockSendMail.mock.calls[0][0].from).toBe('"SmartPost" <no-reply@smartpost.test>');
    });

    it('gives the same answer for an unknown email and sends nothing (no account enumeration)', async () => {
      const res = await forgot('nobody-here@example.com');
      await new Promise((r) => setTimeout(r, 300));

      expect(res.status).toBe(200);
      expect(res.body).toEqual(GENERIC);
      expect(mockSendMail).not.toHaveBeenCalled();
    });

    it('rejects a malformed email with 400', async () => {
      expect((await forgot('not-an-email')).status).toBe(400);
    });

    // Regression: a failing mail server used to crash the error handler ("headers already sent").
    it('still answers 200 and logs the error when the mail server fails', async () => {
      mockSendMail.mockRejectedValue(new Error('535 Authentication failed'));

      const res = await forgot(email);
      await waitFor(async () => errorSpy.mock.calls.length > 0);

      expect(res.status).toBe(200);
      expect(errorSpy).toHaveBeenCalledWith('Error after response was sent:', expect.objectContaining({ message: '535 Authentication failed' }));
    });

    it.each([
      ['missing', undefined],
      ['a placeholder', 'replace_with_your_smtp_user'],
    ])('skips sending and logs the reset link outside production when SMTP is %s', async (_label, smtpUser) => {
      if (smtpUser) process.env.SMTP_USER = smtpUser;
      else delete process.env.SMTP_USER;

      const res = await forgot(email);
      const row = await waitFor(() => tokenRow(user.id));
      await waitFor(async () => warnSpy.mock.calls.length > 0);

      expect(res.status).toBe(200);
      expect(mockSendMail).not.toHaveBeenCalled();
      expect(warnSpy.mock.calls.flat().join(' ')).toContain(`http://client.test/reset-password?token=${row.token}`);
    });

    it('never logs the reset link in production', async () => {
      delete process.env.SMTP_USER;
      const prev = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';

      await forgot(email);
      await waitFor(() => tokenRow(user.id));
      await waitFor(async () => errorSpy.mock.calls.length > 0);
      process.env.NODE_ENV = prev;

      expect(warnSpy.mock.calls.flat().join(' ')).not.toContain('reset-password?token=');
      expect(errorSpy.mock.calls.flat().join(' ')).not.toContain('reset-password?token=');
    });
  });

  describe('POST /reset-password', () => {
    const issueToken = async (over: Record<string, unknown> = {}) => {
      const token = `t${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`.padEnd(64, '0');
      await db('password_reset_tokens').insert({ user_id: user.id, token, expires_at: new Date(Date.now() + 60 * 60_000), ...over });
      return token;
    };

    it('sets the new password, marks the token used, and the old password stops working', async () => {
      const token = await issueToken();

      const res = await reset(token, 'Brand-New-Pw-2');

      expect(res.status).toBe(200);
      expect((await login(email, 'Brand-New-Pw-2')).status).toBe(200);
      expect((await login(email, 'Original-Pw-1')).status).toBe(401);
      expect((await db('password_reset_tokens').where({ token }).first()).used).toBe(true);
    });

    it('refuses to reuse a token', async () => {
      const token = await issueToken();
      await reset(token, 'First-New-Pw-3');

      expect((await reset(token, 'Second-New-Pw-4')).status).toBe(400);
      expect((await login(email, 'Second-New-Pw-4')).status).toBe(401);
    });

    it('refuses an expired token', async () => {
      const token = await issueToken({ expires_at: new Date(Date.now() - 1000) });

      const res = await reset(token, 'Whatever-Pw-5');

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/invalid or has expired/i);
    });

    it('refuses an unknown token', async () => {
      expect((await reset('0'.repeat(64), 'Whatever-Pw-6')).status).toBe(400);
    });

    it('rejects a too-short password and leaves the token usable', async () => {
      const token = await issueToken();

      expect((await reset(token, 'short')).status).toBe(400);
      expect((await db('password_reset_tokens').where({ token }).first()).used).toBe(false);
    });
  });
});
