import type { Knex } from 'knex';

// Brief extra fields
// Adds products, selling point, brand personality and content goal to the business brief.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('business_briefs', (t) => {
    t.text('products_services').nullable();
    t.text('usp').nullable();
    t.string('brand_personality').nullable();
    t.string('content_goal').nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('business_briefs', (t) => {
    t.dropColumn('products_services');
    t.dropColumn('usp');
    t.dropColumn('brand_personality');
    t.dropColumn('content_goal');
  });
}
