import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.resolve(__dirname, './data/kora.db');
const DEFAULT_CATALOG_PATH = path.resolve(__dirname, '../src/data/catalog.json');

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashSessionToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function createSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function safeParseJson(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function createDefaultState() {
  return {
    version: 1,
    onboarding: {
      completed: false,
      occasions: [],
      styles: [],
      categories: [],
      colors: [],
      fabrics: [],
      vetoes: [],
      budgetMinInr: 0,
      budgetMaxInr: 60000,
      comparisons: [],
    },
    priorW: {},
    b: {},
    a: {},
    events: [],
    manualNudges: {},
    seenIds: [],
    savedIds: [],
    superLikedIds: [],
    clickedIds: [],
    recentIds: [],
  };
}

export function openDatabase(dbPath = process.env.KORA_DB_PATH || DEFAULT_DB_PATH) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS user_onboarding (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      completed INTEGER NOT NULL DEFAULT 0,
      occasions_json TEXT NOT NULL DEFAULT '[]',
      styles_json TEXT NOT NULL DEFAULT '[]',
      categories_json TEXT NOT NULL DEFAULT '[]',
      colors_json TEXT NOT NULL DEFAULT '[]',
      fabrics_json TEXT NOT NULL DEFAULT '[]',
      vetoes_json TEXT NOT NULL DEFAULT '[]',
      budget_min_inr INTEGER NOT NULL DEFAULT 0,
      budget_max_inr INTEGER NOT NULL DEFAULT 60000,
      comparisons_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS swipe_events (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_id TEXT NOT NULL,
      action TEXT NOT NULL,
      reward REAL NOT NULL,
      timestamp INTEGER NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_swipe_events_user_ts ON swipe_events(user_id, timestamp);

    CREATE TABLE IF NOT EXISTS saved_items (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_id TEXT NOT NULL,
      is_super_liked INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, item_id)
    );
    CREATE INDEX IF NOT EXISTS idx_saved_items_user_created ON saved_items(user_id, created_at);

    CREATE TABLE IF NOT EXISTS clicked_items (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_id TEXT NOT NULL,
      clicked_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, item_id)
    );

    CREATE TABLE IF NOT EXISTS user_taste_state (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      prior_w_json TEXT NOT NULL DEFAULT '{}',
      b_json TEXT NOT NULL DEFAULT '{}',
      a_json TEXT NOT NULL DEFAULT '{}',
      seen_ids_json TEXT NOT NULL DEFAULT '[]',
      recent_ids_json TEXT NOT NULL DEFAULT '[]',
      manual_nudges_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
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
      tags_json TEXT NOT NULL DEFAULT '[]',
      description TEXT NOT NULL DEFAULT '',
      sizes_json TEXT NOT NULL DEFAULT '[]',
      fetched_at TEXT NOT NULL
    );
  `);

  return db;
}

export function syncCatalogFromFile(db, catalogPath = DEFAULT_CATALOG_PATH) {
  if (!fs.existsSync(catalogPath)) return 0;
  const raw = safeParseJson(fs.readFileSync(catalogPath, 'utf8'), null);
  const items = Array.isArray(raw?.items) ? raw.items : [];
  if (items.length === 0) return 0;

  const upsert = db.prepare(`
    INSERT INTO catalog_items (
      id, brand, title, price_inr, compare_at_price_inr, currency,
      image_url, alt_image_url, listing_url, source_domain,
      product_type, tags_json, description, sizes_json, fetched_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      brand = excluded.brand,
      title = excluded.title,
      price_inr = excluded.price_inr,
      compare_at_price_inr = excluded.compare_at_price_inr,
      image_url = excluded.image_url,
      alt_image_url = excluded.alt_image_url,
      listing_url = excluded.listing_url,
      source_domain = excluded.source_domain,
      product_type = excluded.product_type,
      tags_json = excluded.tags_json,
      description = excluded.description,
      sizes_json = excluded.sizes_json,
      fetched_at = excluded.fetched_at
  `);

  db.exec('BEGIN');
  try {
    for (const item of items) {
      upsert.run(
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
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return items.length;
}

export function getCatalogFromDb(db) {
  const rows = db.prepare('SELECT * FROM catalog_items').all();
  const items = rows.map((r) => ({
    id: r.id,
    handle: r.id.includes(':') ? r.id.split(':').slice(1).join(':') : r.id,
    brand: r.brand,
    title: r.title,
    priceInr: r.price_inr,
    ...(r.compare_at_price_inr ? { compareAtPriceInr: r.compare_at_price_inr } : {}),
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
  const brands = Array.from(new Set(items.map((i) => i.brand))).sort();
  return {
    fetchedAt: items[0]?.fetchedAt || new Date().toISOString(),
    currency: 'INR',
    count: items.length,
    brands,
    items,
  };
}

export function getUserState(db, userId) {
  const base = createDefaultState();

  const ob = db.prepare('SELECT * FROM user_onboarding WHERE user_id = ?').get(userId);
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

  const taste = db.prepare('SELECT * FROM user_taste_state WHERE user_id = ?').get(userId);
  if (taste) {
    base.priorW = safeParseJson(taste.prior_w_json, {});
    base.b = safeParseJson(taste.b_json, {});
    base.a = safeParseJson(taste.a_json, {});
    base.seenIds = safeParseJson(taste.seen_ids_json, []);
    base.recentIds = safeParseJson(taste.recent_ids_json, []);
    base.manualNudges = safeParseJson(taste.manual_nudges_json, {});
  }

  const events = db
    .prepare('SELECT id, item_id, action, reward, timestamp FROM swipe_events WHERE user_id = ? ORDER BY timestamp ASC')
    .all(userId);
  base.events = events.map((e) => ({
    id: e.id,
    itemId: e.item_id,
    action: e.action,
    reward: Number(e.reward),
    timestamp: Number(e.timestamp),
  }));

  const saved = db
    .prepare('SELECT item_id, is_super_liked FROM saved_items WHERE user_id = ? ORDER BY created_at ASC')
    .all(userId);
  base.savedIds = saved.map((s) => s.item_id);
  base.superLikedIds = saved.filter((s) => s.is_super_liked).map((s) => s.item_id);

  const clicked = db
    .prepare('SELECT item_id FROM clicked_items WHERE user_id = ? ORDER BY clicked_at ASC')
    .all(userId);
  base.clickedIds = clicked.map((c) => c.item_id);

  return base;
}

export function saveUserState(db, userId, incoming) {
  const state = incoming && typeof incoming === 'object' ? incoming : createDefaultState();
  const ob = state.onboarding || createDefaultState().onboarding;
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO user_onboarding (
        user_id, completed, occasions_json, styles_json, categories_json,
        colors_json, fabrics_json, vetoes_json, budget_min_inr, budget_max_inr,
        comparisons_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        completed = excluded.completed,
        occasions_json = excluded.occasions_json,
        styles_json = excluded.styles_json,
        categories_json = excluded.categories_json,
        colors_json = excluded.colors_json,
        fabrics_json = excluded.fabrics_json,
        vetoes_json = excluded.vetoes_json,
        budget_min_inr = excluded.budget_min_inr,
        budget_max_inr = excluded.budget_max_inr,
        comparisons_json = excluded.comparisons_json,
        updated_at = excluded.updated_at
    `).run(
      userId,
      ob.completed ? 1 : 0,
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
    );

    db.prepare(`
      INSERT INTO user_taste_state (
        user_id, prior_w_json, b_json, a_json, seen_ids_json,
        recent_ids_json, manual_nudges_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        prior_w_json = excluded.prior_w_json,
        b_json = excluded.b_json,
        a_json = excluded.a_json,
        seen_ids_json = excluded.seen_ids_json,
        recent_ids_json = excluded.recent_ids_json,
        manual_nudges_json = excluded.manual_nudges_json,
        updated_at = excluded.updated_at
    `).run(
      userId,
      JSON.stringify(state.priorW || {}),
      JSON.stringify(state.b || {}),
      JSON.stringify(state.a || {}),
      JSON.stringify(Array.isArray(state.seenIds) ? state.seenIds : []),
      JSON.stringify(Array.isArray(state.recentIds) ? state.recentIds : []),
      JSON.stringify(state.manualNudges || {}),
      nowIso,
    );

    db.prepare('DELETE FROM swipe_events WHERE user_id = ?').run(userId);
    const insEvent = db.prepare(`
      INSERT INTO swipe_events (id, user_id, item_id, action, reward, timestamp)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const seenEventIds = new Set();
    for (const ev of Array.isArray(state.events) ? state.events : []) {
      const id = String(ev.id || `${ev.timestamp || nowMs}-${Math.random().toString(36).slice(2, 7)}`);
      if (seenEventIds.has(id)) continue;
      seenEventIds.add(id);
      insEvent.run(
        id,
        userId,
        String(ev.itemId),
        String(ev.action),
        Number(ev.reward) || 0,
        Number(ev.timestamp) || nowMs,
      );
    }

    const superSet = new Set(Array.isArray(state.superLikedIds) ? state.superLikedIds : []);
    db.prepare('DELETE FROM saved_items WHERE user_id = ?').run(userId);
    const insSaved = db.prepare(`
      INSERT INTO saved_items (user_id, item_id, is_super_liked, created_at)
      VALUES (?, ?, ?, ?)
    `);
    const seenSaved = new Set();
    let idx = 0;
    for (const itemId of Array.isArray(state.savedIds) ? state.savedIds : []) {
      if (seenSaved.has(itemId)) continue;
      seenSaved.add(itemId);
      insSaved.run(userId, String(itemId), superSet.has(itemId) ? 1 : 0, nowMs + idx++);
    }

    db.prepare('DELETE FROM clicked_items WHERE user_id = ?').run(userId);
    const insClicked = db.prepare(`
      INSERT INTO clicked_items (user_id, item_id, clicked_at)
      VALUES (?, ?, ?)
    `);
    const seenClicked = new Set();
    for (const itemId of Array.isArray(state.clickedIds) ? state.clickedIds : []) {
      if (seenClicked.has(itemId)) continue;
      seenClicked.add(itemId);
      insClicked.run(userId, String(itemId), nowMs);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getUserState(db, userId);
}

export function resetUserState(db, userId) {
  return saveUserState(db, userId, createDefaultState());
}

/**
 * Merges a guest browser's localStorage state cleanly into an existing user's
 * persisted state without losing saved items or duplicating swipe events.
 */
export function mergeStates(existing, guest) {
  if (!guest || typeof guest !== 'object') return existing;
  const hasGuestActivity =
    Boolean(guest.onboarding?.completed) ||
    (Array.isArray(guest.events) && guest.events.length > 0) ||
    (Array.isArray(guest.savedIds) && guest.savedIds.length > 0) ||
    Object.keys(guest.manualNudges || {}).length > 0;

  if (!hasGuestActivity) return existing;

  const hasAccountActivity =
    Boolean(existing.onboarding?.completed) ||
    existing.events.length > 0 ||
    existing.savedIds.length > 0 ||
    Object.keys(existing.manualNudges || {}).length > 0;

  if (!hasAccountActivity) {
    return {
      ...createDefaultState(),
      ...guest,
      version: 1,
      onboarding: {
        ...createDefaultState().onboarding,
        ...(guest.onboarding || {}),
      },
    };
  }

  const union = (a = [], b = []) => Array.from(new Set([...a, ...b]));
  const obA = existing.onboarding;
  const obB = guest.onboarding || createDefaultState().onboarding;

  // Deduplicate comparisons by winner+loser
  const compMap = new Map();
  for (const c of [...(obA.comparisons || []), ...(obB.comparisons || [])]) {
    compMap.set(`${c.winnerId}>${c.loserId}`, c);
  }

  // Merge swipe events deduplicated by id or (itemId, action, timestamp bucket)
  const evMap = new Map();
  for (const ev of [...existing.events, ...(guest.events || [])]) {
    const key = ev.id || `${ev.itemId}:${ev.action}:${ev.timestamp}`;
    if (!evMap.has(key)) evMap.set(key, ev);
  }
  const mergedEvents = Array.from(evMap.values()).sort((x, y) => x.timestamp - y.timestamp);

  // Merge weight maps: account baseline preserved, guest-only keys added smoothly
  const mergeWeights = (wA = {}, wB = {}) => {
    const out = { ...wA };
    for (const [k, v] of Object.entries(wB)) {
      if (typeof v !== 'number') continue;
      if (out[k] === undefined) {
        out[k] = v;
      } else {
        out[k] = out[k] + v * 0.5;
      }
    }
    return out;
  };

  return {
    version: 1,
    onboarding: {
      completed: Boolean(obA.completed || obB.completed),
      occasions: union(obA.occasions, obB.occasions),
      styles: union(obA.styles, obB.styles),
      categories: union(obA.categories, obB.categories),
      colors: union(obA.colors, obB.colors),
      fabrics: union(obA.fabrics, obB.fabrics),
      vetoes: union(obA.vetoes, obB.vetoes),
      budgetMinInr: obA.budgetMinInr,
      budgetMaxInr: obA.budgetMaxInr < 60000 ? obA.budgetMaxInr : (obB.budgetMaxInr || 60000),
      comparisons: Array.from(compMap.values()),
    },
    priorW: mergeWeights(existing.priorW, guest.priorW),
    b: mergeWeights(existing.b, guest.b),
    a: mergeWeights(existing.a, guest.a),
    events: mergedEvents,
    manualNudges: { ...(guest.manualNudges || {}), ...(existing.manualNudges || {}) },
    seenIds: union(existing.seenIds, guest.seenIds),
    savedIds: union(existing.savedIds, guest.savedIds),
    superLikedIds: union(existing.superLikedIds, guest.superLikedIds),
    clickedIds: union(existing.clickedIds, guest.clickedIds),
    recentIds: union(existing.recentIds, guest.recentIds).slice(0, 12),
  };
}
