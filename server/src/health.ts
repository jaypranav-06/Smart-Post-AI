import db from './db/connection';

// Separate from the route so tests can swap it: knex's own `raw` is read-only and can't be spied on.
export async function checkDatabase(): Promise<void> {
  await db.raw('select 1');
}
