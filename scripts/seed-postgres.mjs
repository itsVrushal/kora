#!/usr/bin/env node
/**
 * Seeds PostgreSQL (Neon / Supabase / Vercel Postgres) with the normalized
 * real INR women's clothing catalog from src/data/catalog.json.
 *
 * Usage:
 *   DATABASE_URL="postgresql://..." npm run db:seed
 */

import { getPostgresConnectionString } from '../server/db-factory.mjs';
import { createPostgresStore } from '../server/db-postgres.mjs';

async function main() {
  const connectionString = getPostgresConnectionString();
  if (!connectionString) {
    console.error('Error: Set DATABASE_URL or POSTGRES_URL before running npm run db:seed');
    process.exit(1);
  }

  const store = createPostgresStore({ connectionString });
  try {
    await store.ensureSchema();
    const count = await store.syncCatalogFromFile();
    console.log(`Schema ready and synced ${count} real listings into PostgreSQL.`);
  } finally {
    await store.close();
  }
}

main().catch((err) => {
  console.error('Failed to seed PostgreSQL:', err);
  process.exit(1);
});
