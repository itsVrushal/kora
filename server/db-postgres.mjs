import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createDefaultState, safeParseJson } from './db-shared.mjs';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CATALOG_PATH = path.resolve(__dirname, '../src/data/catalog.json');

export const POSTGRES_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS user_onboarding (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  occasions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  styles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  categories_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  colors_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  fabrics_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  vetoes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  budget_min_inr INTEGER NOT NULL DEFAULT 0,
  budget_max_inr INTEGER NOT NULL DEFAULT 60000,
  comparisons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS swipe_events (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  action TEXT NOT NULL,
  reward DOUBLE PRECISION NOT NULL,
  timestamp BIGINT NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_swipe_events_user_ts ON swipe_events(user_id, timestamp);

CREATE TABLE IF NOT EXISTS saved_items (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  is_super_liked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_saved_items_user_created ON saved_items(user_id, created_at);

CREATE TABLE IF NOT EXISTS clicked_items (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  clicked_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS user_taste_state (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  prior_w_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  b_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  a_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  seen_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  recent_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  manual_nudges_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS catalog_items (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL,
  title TEXT NOT NULL,
  price_inr INTEGER NOT NULL,
  compare_at_price_inr INTEGER,
  currency TEXT NOT NULL DEFAULT 'INR',
  image_url TEXT NOT NULL,
  alt_image_url TEXT,
  listing_url TEXT NOT NULL,
  source_domain TEXT NOT NULL,
  product_type TEXT NOT NULL DEFAULT '',
  tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  description TEXT NOT NULL DEFAULT '',
  sizes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  fetched_at TEXT NOT NULL
);
`;

function shouldUseSsl(connectionString) {
  if (!connectionString) return false;
  if (/sslmode=disable/i.test(connectionString)) return false;
  if (/localhost|127\.0\.0\.1/.test(connectionString)) return false;
  return true;
}

export function createPostgresStore({ connectionString, pool: injectedPool, catalogPath = DEFAULT_CATALOG_PATH } = {}) {
  const pool =
    injectedPool ||
    new Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX || 3),
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 10000,
      ...(shouldUseSsl(connectionString) ? { ssl: { rejectUnauthorized: false } } : {}),
    });

  let schemaPromise = null;

  const ensureSchema = () => {
    if (!schemaPromise) {
      schemaPromise = pool.query(POSTGRES_SCHEMA_SQL).catch((err) => {
        schemaPromise = null;
        throw err;
      });
    }
    return schemaPromise;
  };

  return {
    driver: 'postgres',
    ensureSchema,

    async close() {
      if (!injectedPool) {
        await pool.end();
      }
    },

    async syncCatalogFromFile(filePath = catalogPath) {
      await ensureSchema();
      if (!fs.existsSync(filePath)) return 0;
      const raw = safeParseJson(fs.readFileSync(filePath, 'utf8'), null);
      const items = Array.isArray(raw?.items) ? raw.items : [];
      if (items.length === 0) return 0;

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const item of items) {
          await client.query(
            `
            INSERT INTO catalog_items (
              id, brand, title, price_inr, compare_at_price_inr, currency,
              image_url, alt_image_url, listing_url, source_domain,
              product_type, tags_json, description, sizes_json, fetched_at
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14::jsonb,$15)
            ON CONFLICT (id) DO UPDATE SET
              brand = EXCLUDED.brand,
              title = EXCLUDED.title,
              price_inr = EXCLUDED.price_inr,
              compare_at_price_inr = EXCLUDED.compare_at_price_inr,
              image_url = EXCLUDED.image_url,
              alt_image_url = EXCLUDED.alt_image_url,
              listing_url = EXCLUDED.listing_url,
              source_domain = EXCLUDED.source_domain,
              product_type = EXCLUDED.product_type,
              tags_json = EXCLUDED.tags_json,
              description = EXCLUDED.description,
              sizes_json = EXCLUDED.sizes_json,
              fetched_at = EXCLUDED.fetched_at
            `,
            [
              String(item.id),
              String(item.brand),
              String(item.title),
              Number(item.priceInr) || 0,
              item.compareAtPriceInr ? Number(item.compareAtPriceInr) : null,
              String(item.currency || 'INR'),
              String(item.imageUrl),
              item.altImageUrl ? String(item.altImageUrl) : null,
              String(item.listingUrl),
              String(item.sourceDomain || ''),
              String(item.productType || ''),
              JSON.stringify(Array.isArray(item.tags) ? item.tags : []),
              String(item.description || ''),
              JSON.stringify(Array.isArray(item.sizes) ? item.sizes : []),
              String(item.fetchedAt || new Date().toISOString()),
            ],
          );
        }
        await client.query('COMMIT');
        return items.length;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async getCatalogCount() {
      await ensureSchema();
      const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM catalog_items');
      return rows[0]?.count ?? 0;
    },

    async getCatalog() {
      await ensureSchema();
      const { rows } = await pool.query('SELECT * FROM catalog_items ORDER BY brand, title');
      const items = rows.map((r) => ({
        id: r.id,
        handle: r.id.includes(':') ? r.id.split(':').slice(1).join(':') : r.id,
        brand: r.brand,
        title: r.title,
        priceInr: Number(r.price_inr),
        ...(r.compare_at_price_inr ? { compareAtPriceInr: Number(r.compare_at_price_inr) } : {}),
        currency: r.currency,
        imageUrl: r.image_url,
        ...(r.alt_image_url ? { altImageUrl: r.alt_image_url } : {}),
        listingUrl: r.listing_url,
        sourceDomain: r.source_domain,
        productType: r.product_type,
        tags: safeParseJson(r.tags_json, []),
        description: r.description,
        sizes: safeParseJson(r.sizes_json, []),
        fetchedAt: r.fetched_at,
      }));
      return {
        fetchedAt: items[0]?.fetchedAt || new Date().toISOString(),
        currency: 'INR',
        count: items.length,
        brands: Array.from(new Set(items.map((i) => i.brand))).sort(),
        items,
      };
    },

    async findUserByEmail(email) {
      await ensureSchema();
      const { rows } = await pool.query(
        'SELECT id, email, display_name, password_hash, created_at FROM users WHERE email = $1',
        [email],
      );
      return rows[0] || null;
    },

    async createUser({ id, email, displayName, passwordHash, createdAt }) {
      await ensureSchema();
      await pool.query(
        `INSERT INTO users (id, email, display_name, password_hash, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $5)`,
        [id, email, displayName, passwordHash, createdAt],
      );
    },

    async createSession({ tokenHash, userId, expiresAt, createdAt }) {
      await ensureSchema();
      await pool.query(
        'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, $3, $4)',
        [tokenHash, userId, expiresAt, createdAt],
      );
    },

    async getSessionUser(tokenHash) {
      await ensureSchema();
      const { rows } = await pool.query(
        `
        SELECT s.token_hash, s.expires_at, u.id, u.email, u.display_name, u.created_at
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1
        `,
        [tokenHash],
      );
      return rows[0] || null;
    },

    async deleteSession(tokenHash) {
      await ensureSchema();
      await pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    },

    async getUserState(userId) {
      await ensureSchema();
      const base = createDefaultState();

      const [obRes, tasteRes, evRes, savedRes, clickedRes] = await Promise.all([
        pool.query('SELECT * FROM user_onboarding WHERE user_id = $1', [userId]),
        pool.query('SELECT * FROM user_taste_state WHERE user_id = $1', [userId]),
        pool.query(
          'SELECT id, item_id, action, reward, timestamp FROM swipe_events WHERE user_id = $1 ORDER BY timestamp ASC',
          [userId],
        ),
        pool.query(
          'SELECT item_id, is_super_liked FROM saved_items WHERE user_id = $1 ORDER BY created_at ASC',
          [userId],
        ),
        pool.query(
          'SELECT item_id FROM clicked_items WHERE user_id = $1 ORDER BY clicked_at ASC',
          [userId],
        ),
      ]);

      const ob = obRes.rows[0];
      if (ob) {
        base.onboarding = {
          completed: Boolean(ob.completed),
          occasions: safeParseJson(ob.occasions_json, []),
          styles: safeParseJson(ob.styles_json, []),
          categories: safeParseJson(ob.categories_json, []),
          colors: safeParseJson(ob.colors_json, []),
          fabrics: safeParseJson(ob.fabrics_json, []),
          vetoes: safeParseJson(ob.vetoes_json, []),
          budgetMinInr: Number(ob.budget_min_inr) || 0,
          budgetMaxInr: Number(ob.budget_max_inr) || 60000,
          comparisons: safeParseJson(ob.comparisons_json, []),
        };
      }

      const taste = tasteRes.rows[0];
      if (taste) {
        base.priorW = safeParseJson(taste.prior_w_json, {});
        base.b = safeParseJson(taste.b_json, {});
        base.a = safeParseJson(taste.a_json, {});
        base.seenIds = safeParseJson(taste.seen_ids_json, []);
        base.recentIds = safeParseJson(taste.recent_ids_json, []);
        base.manualNudges = safeParseJson(taste.manual_nudges_json, {});
      }

      base.events = evRes.rows.map((e) => ({
        id: e.id,
        itemId: e.item_id,
        action: e.action,
        reward: Number(e.reward),
        timestamp: Number(e.timestamp),
      }));

      base.savedIds = savedRes.rows.map((s) => s.item_id);
      base.superLikedIds = savedRes.rows.filter((s) => s.is_super_liked).map((s) => s.item_id);
      base.clickedIds = clickedRes.rows.map((c) => c.item_id);

      return base;
    },

    async saveUserState(userId, incoming) {
      await ensureSchema();
      const state = incoming && typeof incoming === 'object' ? incoming : createDefaultState();
      const ob = state.onboarding || createDefaultState().onboarding;
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();

      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        await client.query(
          `
          INSERT INTO user_onboarding (
            user_id, completed, occasions_json, styles_json, categories_json,
            colors_json, fabrics_json, vetoes_json, budget_min_inr, budget_max_inr,
            comparisons_json, updated_at
          ) VALUES ($1,$2,$3::jsonb,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10,$11::jsonb,$12)
          ON CONFLICT (user_id) DO UPDATE SET
            completed = EXCLUDED.completed,
            occasions_json = EXCLUDED.occasions_json,
            styles_json = EXCLUDED.styles_json,
            categories_json = EXCLUDED.categories_json,
            colors_json = EXCLUDED.colors_json,
            fabrics_json = EXCLUDED.fabrics_json,
            vetoes_json = EXCLUDED.vetoes_json,
            budget_min_inr = EXCLUDED.budget_min_inr,
            budget_max_inr = EXCLUDED.budget_max_inr,
            comparisons_json = EXCLUDED.comparisons_json,
            updated_at = EXCLUDED.updated_at
          `,
          [
            userId,
            Boolean(ob.completed),
            JSON.stringify(Array.isArray(ob.occasions) ? ob.occasions : []),
            JSON.stringify(Array.isArray(ob.styles) ? ob.styles : []),
            JSON.stringify(Array.isArray(ob.categories) ? ob.categories : []),
            JSON.stringify(Array.isArray(ob.colors) ? ob.colors : []),
            JSON.stringify(Array.isArray(ob.fabrics) ? ob.fabrics : []),
            JSON.stringify(Array.isArray(ob.vetoes) ? ob.vetoes : []),
            Number(ob.budgetMinInr) || 0,
            Number(ob.budgetMaxInr) || 60000,
            JSON.stringify(Array.isArray(ob.comparisons) ? ob.comparisons : []),
            nowIso,
          ],
        );

        await client.query(
          `
          INSERT INTO user_taste_state (
            user_id, prior_w_json, b_json, a_json, seen_ids_json,
            recent_ids_json, manual_nudges_json, updated_at
          ) VALUES ($1,$2::jsonb,$3::jsonb,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8)
          ON CONFLICT (user_id) DO UPDATE SET
            prior_w_json = EXCLUDED.prior_w_json,
            b_json = EXCLUDED.b_json,
            a_json = EXCLUDED.a_json,
            seen_ids_json = EXCLUDED.seen_ids_json,
            recent_ids_json = EXCLUDED.recent_ids_json,
            manual_nudges_json = EXCLUDED.manual_nudges_json,
            updated_at = EXCLUDED.updated_at
          `,
          [
            userId,
            JSON.stringify(state.priorW || {}),
            JSON.stringify(state.b || {}),
            JSON.stringify(state.a || {}),
            JSON.stringify(Array.isArray(state.seenIds) ? state.seenIds : []),
            JSON.stringify(Array.isArray(state.recentIds) ? state.recentIds : []),
            JSON.stringify(state.manualNudges || {}),
            nowIso,
          ],
        );

        await client.query('DELETE FROM swipe_events WHERE user_id = $1', [userId]);
        const seenEventIds = new Set();
        for (const ev of Array.isArray(state.events) ? state.events : []) {
          const id = String(ev.id || `${ev.timestamp || nowMs}-${Math.random().toString(36).slice(2, 7)}`);
          if (seenEventIds.has(id)) continue;
          seenEventIds.add(id);
          await client.query(
            `INSERT INTO swipe_events (id, user_id, item_id, action, reward, timestamp)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              id,
              userId,
              String(ev.itemId),
              String(ev.action),
              Number(ev.reward) || 0,
              Number(ev.timestamp) || nowMs,
            ],
          );
        }

        const superSet = new Set(Array.isArray(state.superLikedIds) ? state.superLikedIds : []);
        await client.query('DELETE FROM saved_items WHERE user_id = $1', [userId]);
        const seenSaved = new Set();
        let idx = 0;
        for (const itemId of Array.isArray(state.savedIds) ? state.savedIds : []) {
          if (seenSaved.has(itemId)) continue;
          seenSaved.add(itemId);
          await client.query(
            `INSERT INTO saved_items (user_id, item_id, is_super_liked, created_at)
             VALUES ($1, $2, $3, $4)`,
            [userId, String(itemId), superSet.has(itemId), nowMs + idx++],
          );
        }

        await client.query('DELETE FROM clicked_items WHERE user_id = $1', [userId]);
        const seenClicked = new Set();
        for (const itemId of Array.isArray(state.clickedIds) ? state.clickedIds : []) {
          if (seenClicked.has(itemId)) continue;
          seenClicked.add(itemId);
          await client.query(
            `INSERT INTO clicked_items (user_id, item_id, clicked_at) VALUES ($1, $2, $3)`,
            [userId, String(itemId), nowMs],
          );
        }

        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      return this.getUserState(userId);
    },

    async resetUserState(userId) {
      return this.saveUserState(userId, createDefaultState());
    },
  };
}
