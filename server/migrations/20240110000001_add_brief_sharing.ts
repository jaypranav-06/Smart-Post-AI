import type { Knex } from 'knex';

// An admin can mark a brief as shared so every account can generate posts from it. Existing briefs stay private.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('business_briefs', (t) => {
    t.boolean('is_shared').notNullable().defaultTo(false);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('business_briefs', (t) => {
    t.dropColumn('is_shared');
  });
}
