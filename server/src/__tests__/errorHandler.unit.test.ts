import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { errorHandler } from '../middleware/errorHandler';
import { AppError } from '../errors';

function mockRes(headersSent = false) {
  const res = { headersSent, status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

const call = (err: unknown, res: ReturnType<typeof mockRes>) =>
  errorHandler(err, {} as Request, res as unknown as Response, jest.fn() as unknown as NextFunction);

describe('errorHandler', () => {
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it('returns 400 with the first message for a ZodError', () => {
    const res = mockRes();
    const err = new ZodError([{ code: 'custom', path: ['email'], message: 'Invalid email' }]);

    call(err, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'Invalid email' }));
  });

  it('returns 500 for a generic Error', () => {
    const res = mockRes();

    call(new Error('boom'), res);

    expect(res.status).toHaveBeenCalledWith(500);
  });

  // Regression: forgotPassword replies before sending the email, so an SMTP failure reached the
  // handler after the response was sent and crashed with "Cannot set headers after they are sent".
  it('logs and does not respond again when the response was already sent', () => {
    const res = mockRes(true);

    expect(() => call(new Error('SMTP auth failed'), res)).not.toThrow();

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
  });
});

describe('errorHandler: what clients are allowed to see', () => {
  let errorSpy: jest.SpyInstance;
  beforeEach(() => { errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(() => errorSpy.mockRestore());

  const run = (err: unknown) => { const res = mockRes(); call(err, res); return res; };
  const body = (res: ReturnType<typeof mockRes>) => res.json.mock.calls[0][0];

  it('uses an AppError\'s own status and message', () => {
    const res = run(new AppError(502, 'Upstream is down'));
    expect(res.status).toHaveBeenCalledWith(502);
    expect(body(res)).toEqual({ error: 'Upstream is down' });
  });

  it.each([
    ['malformed JSON', { status: 400, type: 'entity.parse.failed' }, 400, 'Request body is not valid JSON'],
    ['an oversized body', { status: 413, type: 'entity.too.large' }, 413, 'Request body is too large'],
    ['an unsupported media type', { status: 415 }, 415, 'Unsupported Media Type'],
  ])('maps %s from the body parser to a %s without leaking the parser\'s text', (_l, err, status, message) => {
    const res = run(Object.assign(new Error('Unexpected end of JSON input at position 31'), err));
    expect(res.status).toHaveBeenCalledWith(status);
    expect(body(res)).toEqual({ error: message });
  });

  it.each([
    ['a duplicate email', { code: '23505', constraint: 'users_email_unique' }, 409, 'Email already in use'],
    ['another duplicate', { code: '23505', constraint: 'password_reset_tokens_token_unique' }, 409, 'That value is already in use'],
    ['a missing related row', { code: '23503' }, 409, 'A related record does not exist'],
    ['a value that is too long', { code: '22001' }, 400, 'One of the values is too long'],
    ['a malformed value', { code: '22P02' }, 400, 'One of the values is invalid'],
  ])('maps a database error for %s to %s with a safe message', (_l, err, status, message) => {
    const res = run(Object.assign(new Error('insert into "users" (…) values ($1) violates …'), err));
    expect(res.status).toHaveBeenCalledWith(status);
    expect(body(res)).toEqual({ error: message });
  });

  it('answers an unexpected error with a generic 500, logs the real one, and never shows the message', () => {
    const res = run(new Error('select * from secrets where password = $1'));
    expect(res.status).toHaveBeenCalledWith(500);
    expect(body(res)).toEqual({ error: 'Internal server error' });
    expect(errorSpy).toHaveBeenCalledWith('Unhandled error:', expect.any(Error));
  });

  it('copes with a thrown string or null', () => {
    expect(body(run('boom'))).toEqual({ error: 'Internal server error' });
    expect(body(run(null))).toEqual({ error: 'Internal server error' });
  });
});
