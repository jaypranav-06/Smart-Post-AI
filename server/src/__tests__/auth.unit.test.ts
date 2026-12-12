import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';

// Unit tests for the core auth primitives — no database, no HTTP

describe('bcrypt password hashing', () => {
  it('hashes a password and verifies it correctly', async () => {
    const plain = 'supersecret99';
    const hash = await bcrypt.hash(plain, 10);

    expect(hash).not.toBe(plain);
    await expect(bcrypt.compare(plain, hash)).resolves.toBe(true);
  });

  it('rejects an incorrect password', async () => {
    const hash = await bcrypt.hash('correct', 10);
    await expect(bcrypt.compare('wrong', hash)).resolves.toBe(false);
  });
});

describe('JWT generation and verification', () => {
  const SECRET = 'test-secret';
  const payload = { id: 1, name: 'Test User', email: 'test@example.com' };

  it('signs and verifies a token', () => {
    const token = jwt.sign(payload, SECRET, { expiresIn: '1h' });
    const decoded = jwt.verify(token, SECRET) as typeof payload;

    expect(decoded.id).toBe(1);
    expect(decoded.email).toBe('test@example.com');
  });

  it('throws when the secret is wrong', () => {
    const token = jwt.sign(payload, SECRET);
    expect(() => jwt.verify(token, 'wrong-secret')).toThrow();
  });

  it('throws on an expired token', async () => {
    const token = jwt.sign(payload, SECRET, { expiresIn: '0s' });
    // Small delay ensures the token is expired by the time we verify
    await new Promise((r) => setTimeout(r, 10));
    expect(() => jwt.verify(token, SECRET)).toThrow();
  });
});
