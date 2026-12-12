import type { Knex } from 'knex';

// Posts are now written by the user, so the columns that only existed for generated content are removed:
// which provider produced the post, the tone analysis, the suggested hashtags and the prompt topic.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('generated_posts', (table) => {
    table.dropColumn('ai_provider');
    table.dropColumn('tone_analysis');
    table.dropColumn('hashtags');
    table.dropColumn('prompt_context');
  });
}

// Restores the (empty) columns. The data they held cannot be recovered.
export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('generated_posts', (table) => {
    table.string('ai_provider').nullable();
    table.jsonb('tone_analysis').nullable();
    table.specificType('hashtags', 'text[]').nullable();
    table.text('prompt_context').nullable();
  });
}
