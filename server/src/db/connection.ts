import Knex from 'knex';
import knexConfig from './knexfile';

const env = process.env.NODE_ENV || (process.env.VERCEL ? 'production' : 'development');

// Single shared Knex instance — imported by all models/controllers
// Database connection
// One Knex connection to PostgreSQL, shared by the whole server.
const db = Knex(knexConfig[env]);

export default db;
