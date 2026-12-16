import type { Knex } from 'knex';

// One row per call to the caption AI (Groq), so the admin dashboard can show how much it is used.
// Calls are kept when a user is deleted (user_id becomes null) so the totals stay accurate.
export async function up(knex: Knex): Promise<void> {
  // HOW IT WORKS - AI usage table: one row for every AI call, used by the admin dashboard.
  await knex.schema.createTable('ai_usage', (t) => {
    t.increments('id').primary();
    t.integer('user_id').nullable().references('id').inTable('users').onDelete('SET NULL');
    t.string('model').notNullable();
    t.string('status').notNullable(); // 'success' | 'failed'
    t.integer('prompt_tokens').notNullable().defaultTo(0);
    t.integer('completion_tokens').notNullable().defaultTo(0);
    t.integer('total_tokens').notNullable().defaultTo(0);
    t.integer('duration_ms').notNullable().defaultTo(0);
    t.string('error', 500).nullable();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.index(['created_at']);
    t.index(['user_id']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('ai_usage');
}
