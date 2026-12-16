import type { Knex } from 'knex';

// User role column
// Adds the role (user or admin) to every account.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('users', (t) => {
    t.string('role').notNullable().defaultTo('user');
  });

  await knex.schema.alterTable('generated_posts', (t) => {
    t.string('ai_provider').nullable(); // 'gemini' | 'groq'
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('users', (t) => {
    t.dropColumn('role');
  });
  await knex.schema.alterTable('generated_posts', (t) => {
    t.dropColumn('ai_provider');
  });
}
