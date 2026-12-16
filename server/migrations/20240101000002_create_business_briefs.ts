import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // Create the enum type first — PostgreSQL requires this before the column can use it
  await knex.raw(`CREATE TYPE preferred_tone AS ENUM ('formal', 'casual', 'question-based')`);

  // HOW IT WORKS - Business brief table: one row per business (name, industry, audience, tone).
  await knex.schema.createTable('business_briefs', (table) => {
    table.increments('id').primary();
    table.integer('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.string('business_name').notNullable();
    table.string('industry').notNullable();
    table.text('target_audience').notNullable();
    // Using specificType to reference the Postgres enum defined above
    table.specificType('preferred_tone', 'preferred_tone').notNullable();
    // platforms stored as a text array — avoids a separate join table for a small fixed set
    table.specificType('platforms', 'text[]').notNullable();
    table.timestamps(true, true);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('business_briefs');
  await knex.raw(`DROP TYPE IF EXISTS preferred_tone`);
}
