import type { Knex } from 'knex';

// The scheduler used to retry a post that threw on every pass, forever. These columns let it count attempts
// (so the cap survives a restart) and remember why the last one failed.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('scheduled_posts', (t) => {
    t.integer('attempts').notNullable().defaultTo(0);
    t.text('last_error').nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('scheduled_posts', (t) => {
    t.dropColumn('attempts');
    t.dropColumn('last_error');
  });
}
