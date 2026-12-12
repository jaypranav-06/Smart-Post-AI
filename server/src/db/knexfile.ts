import type { Knex } from 'knex';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

// Knex is chosen over node-pg-migrate because it provides both a migration
// runner and a query builder, meaning we don't need a separate ORM for
// simple queries in later sprints.
const config: { [key: string]: Knex.Config } = {
  development: {
    client: 'pg',
    connection: process.env.DATABASE_URL,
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
      connectionString: process.env.DATABASE_URL,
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
