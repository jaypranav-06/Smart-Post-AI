import bcrypt from 'bcrypt';
import db from '../db/connection';

// Makes sure the admin account named by ADMIN_EMAIL exists, has the admin role and signs in with ADMIN_PASSWORD.
// Runs on every Vercel build after the migrations, and locally with `npm run admin:ensure`.
// Only this one account is touched: nothing is deleted, and other users are left alone.
// Changing ADMIN_PASSWORD and redeploying changes the admin's password.
const MIN_PASSWORD_LENGTH = 12;

export async function ensureAdmin(): Promise<'skipped' | 'created' | 'updated'> {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME?.trim() || 'Admin';

  if (!email || !password) {
    console.log('ensure-admin: ADMIN_EMAIL or ADMIN_PASSWORD is not set, so no admin account was created or changed.');
    return 'skipped';
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }

  const password_hash = await bcrypt.hash(password, 12);
  const existing = await db('users').where({ email }).first('id');

  if (existing) {
    await db('users').where({ id: existing.id }).update({ role: 'admin', password_hash, updated_at: db.fn.now() });
    console.log(`ensure-admin: updated ${email} (admin role and password set).`);
    return 'updated';
  }

  await db('users').insert({ name, email, password_hash, role: 'admin' });
  console.log(`ensure-admin: created admin account ${email}.`);
  return 'created';
}

if (require.main === module) {
  ensureAdmin()
    .then(() => db.destroy())
    .catch(async (err: unknown) => {
      console.error('ensure-admin failed:', err instanceof Error ? err.message : err);
      await db.destroy();
      process.exit(1);
    });
}
