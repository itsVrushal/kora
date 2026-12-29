import { createPostgresStore } from './db-postgres.mjs';
import { createSqliteStore } from './db-sqlite.mjs';

let cachedVercelStore = null;

export function getPostgresConnectionString() {
  return (
    process.env.POSTGRES_URL ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.POSTGRES_URL_NON_POOLING ||
    ''
  ).trim();
}

/**
 * Selects PostgreSQL when a connection string is configured (Vercel / production),
 * or local SQLite for zero-config local development.
 *
 * On Vercel without a Postgres URL, throws a clear configuration error instead of
 * attempting to write to the ephemeral read-only serverless filesystem.
 */
export function createStore({ dbPath, catalogPath, allowSqliteFallback = true } = {}) {
  const connectionString = getPostgresConnectionString();
  if (connectionString) {
    return createPostgresStore({ connectionString, catalogPath });
  }

  if (process.env.VERCEL === '1' && !allowSqliteFallback) {
    throw new Error(
      'Database not configured on Vercel. Add DATABASE_URL or POSTGRES_URL (e.g., Neon, Supabase, or Vercel Marketplace Postgres) in Project Settings > Environment Variables.',
    );
  }

  return createSqliteStore({ dbPath, catalogPath });
}

export function getSharedVercelStore() {
  if (!cachedVercelStore) {
    cachedVercelStore = createStore({ allowSqliteFallback: false });
  }
  return cachedVercelStore;
}
