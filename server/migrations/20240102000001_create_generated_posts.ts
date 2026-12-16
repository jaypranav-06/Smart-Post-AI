import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // HOW IT WORKS - Posts table: the saved captions, linked to a user and a business brief.
  await knex.schema.createTable('generated_posts', (table) => {
    table.increments('id').primary();
    table.integer('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.integer('brief_id').notNullable().references('id').inTable('business_briefs').onDelete('CASCADE');
    table.enum('platform', ['instagram', 'facebook']).notNullable();
    table.text('prompt_context').nullable();
    // jsonb array of 3 variation strings
    table.jsonb('variations').notNullable();
    table.timestamp('created_at').defaultTo(knex.fn.now());
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('generated_posts');
}
