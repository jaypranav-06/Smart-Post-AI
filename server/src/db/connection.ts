import Knex from 'knex';
import knexConfig from './knexfile';

const env = process.env.NODE_ENV || (process.env.VERCEL ? 'production' : 'development');

// Single shared Knex instance — imported by all models/controllers
const db = Knex(knexConfig[env]);

export default db;
