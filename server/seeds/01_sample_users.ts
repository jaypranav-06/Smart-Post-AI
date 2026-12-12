import type { Knex } from 'knex';
import bcrypt from 'bcrypt';

// Sample users for local development — passwords are intentionally weak and well-known
export async function seed(knex: Knex): Promise<void> {
  await knex('business_briefs').del();
  await knex('users').del();

  const hash1 = await bcrypt.hash('password123', 12);
  const hash2 = await bcrypt.hash('password456', 12);

  const adminHash = await bcrypt.hash('admin1234', 12);

  const [alice, bob] = await knex('users')
    .insert([
      { name: 'Alice Demo', email: 'alice@example.com', password_hash: hash1, role: 'user' },
      { name: 'Bob Demo', email: 'bob@example.com', password_hash: hash2, role: 'user' },
    ])
    .returning(['id']);

  await knex('users').insert({
    name: 'Admin',
    email: 'admin@smartpost.dev',
    password_hash: adminHash,
    role: 'admin',
  });

  await knex('business_briefs').insert([
    {
      user_id: alice.id,
      business_name: "Alice's Bakery",
      industry: 'Food & Beverage',
      target_audience: 'Local families looking for fresh artisan bread',
      preferred_tone: 'casual',
      platforms: ['instagram', 'facebook'],
    },
    {
      user_id: bob.id,
      business_name: 'Bob Consulting',
      industry: 'Professional Services',
      target_audience: 'Small business owners seeking financial advice',
      preferred_tone: 'formal',
      platforms: ['facebook'],
    },
  ]);
}
