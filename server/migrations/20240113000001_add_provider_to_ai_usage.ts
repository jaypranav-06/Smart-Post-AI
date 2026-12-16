import type { Knex } from 'knex';

// AI calls can now go to Gemini (first choice) or Groq (backup), and are used for captions and tone checks,
// so each call records which provider answered and what it was for. Earlier calls were all Groq captions.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('ai_usage', (t) => {
    t.string('provider').notNullable().defaultTo('groq');
    t.string('purpose').notNullable().defaultTo('captions');
    t.index(['provider']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('ai_usage', (t) => {
    t.dropIndex(['provider']);
    t.dropColumn('provider');
    t.dropColumn('purpose');
  });
}
