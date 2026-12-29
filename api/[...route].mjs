import { handleApiRequest, sendJson } from '../server/api-handler.mjs';
import { getSharedVercelStore } from '../server/db-factory.mjs';

/**
 * Vercel Serverless Function catch-all handler for /api/*
 *
 * Uses PostgreSQL automatically via DATABASE_URL / POSTGRES_URL
 * (Neon, Supabase, Vercel Marketplace Postgres, Prisma Postgres, or Railway).
 */
export default async function handler(req, res) {
  let store;
  try {
    store = getSharedVercelStore();
    await store.ensureSchema();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Database initialization error.';
    sendJson(res, 503, { error: message });
    return;
  }

  // Ensure URL includes /api/ prefix when invoked through Vercel rewrite
  if (req.url && !req.url.startsWith('/api/')) {
    const route = req.query?.route;
    const suffix = Array.isArray(route) ? route.join('/') : String(route || '');
    const qsIndex = req.url.indexOf('?');
    const qs = qsIndex >= 0 ? req.url.slice(qsIndex) : '';
    req.url = `/api/${suffix}${qs}`;
  }

  await handleApiRequest(req, res, store);
}
