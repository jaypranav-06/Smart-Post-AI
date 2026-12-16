import type { Knex } from 'knex';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

// Tolerate the usual copy-paste slips in a hosting dashboard: surrounding whitespace or quotes, the whole
// "NAME=value" line, or a full `psql '...'` command pasted as the value. Whatever surrounds it, the
// postgres:// or postgresql:// URL inside is used; without one the value is passed through unchanged.
export function cleanConnectionString(value: string | undefined): string | undefined {
  if (!value) return value;
  const match = value.match(/postgres(?:ql)?:\/\/[^\s'"]+/);
  return match ? match[0] : value.trim();
}

const databaseUrl = cleanConnectionString(process.env.DATABASE_URL);

// Knex is chosen over node-pg-migrate because it provides both a migration
// runner and a query builder, meaning we don't need a separate ORM for
// simple queries in later sprints.
// HOW IT WORKS - Database settings: where PostgreSQL is (DATABASE_URL) and where the migration files are.
const config: { [key: string]: Knex.Config } = {
  development: {
    client: 'pg',
    connection: databaseUrl,
    migrations: {
      directory: path.resolve(__dirname, '../../migrations'),
      extension: 'ts',
    },
    seeds: {
      directory: path.resolve(__dirname, '../../seeds'),
      extension: 'ts',
    },
  },
  test: {
    client: 'pg',
    connection: process.env.TEST_DATABASE_URL,
    migrations: {
      directory: path.resolve(__dirname, '../../migrations'),
      extension: 'ts',
    },
    seeds: {
      directory: path.resolve(__dirname, '../../seeds'),
      extension: 'ts',
    },
  },
  production: {
    client: 'pg',
    connection: {
      connectionString: databaseUrl,
      // Set DATABASE_SSL=false for hosts whose private network connection does not use SSL.
      ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
    },
    migrations: {
      directory: path.resolve(__dirname, '../../migrations'),
      extension: 'ts',
    },
  },
};

export default config;
