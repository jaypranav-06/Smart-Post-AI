import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // HOW IT WORKS - Scheduled posts table: which post goes out, on which platform, and when.
  await knex.schema.createTable('scheduled_posts', (table) => {
    table.increments('id').primary();
    table.integer('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.integer('post_id').notNullable().references('id').inTable('generated_posts').onDelete('CASCADE');
    table.enum('platform', ['instagram', 'facebook']).notNullable();
    table.integer('variation_index').notNullable().defaultTo(0);
    table.timestamp('scheduled_at').notNullable();
    table.enum('status', ['pending', 'sent', 'failed']).notNullable().defaultTo('pending');
    table.timestamp('created_at').defaultTo(knex.fn.now());
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('scheduled_posts');
}
