import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('publish_log', (t) => {
    t.increments('id').primary();
    t.integer('scheduled_post_id').notNullable().references('id').inTable('scheduled_posts').onDelete('CASCADE');
    t.string('platform').notNullable();
    t.string('status').notNullable(); // 'published' | 'failed'
    t.string('meta_post_id').nullable();
    t.text('error_message').nullable();
    t.timestamp('published_at').defaultTo(knex.fn.now());
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('publish_log');
}
