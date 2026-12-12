import type { Knex } from 'knex';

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
