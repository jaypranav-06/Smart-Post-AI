import type { Knex } from 'knex';

// Hashtags column
// Adds hashtag and tone columns to the posts table.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('generated_posts', (table) => {
    table.jsonb('tone_analysis').nullable();
    table.specificType('hashtags', 'text[]').nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('generated_posts', (table) => {
    table.dropColumn('tone_analysis');
    table.dropColumn('hashtags');
  });
}
