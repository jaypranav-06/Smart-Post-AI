import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // HOW IT WORKS - Users table: a migration file that creates the table. Passwords are stored as a hash, never as plain text.
  await knex.schema.createTable('users', (table) => {
    table.increments('id').primary();
    table.string('name').notNullable();
    table.string('email').notNullable().unique();
    table.string('password_hash').notNullable();
    table.timestamps(true, true); // adds created_at and updated_at with defaults
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('users');
}
