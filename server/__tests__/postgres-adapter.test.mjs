import assert from 'node:assert/strict';
import test from 'node:test';
import { formatSessionCookie, isSecureRequest } from '../api-handler.mjs';
import { createStore } from '../db-factory.mjs';
import { POSTGRES_SCHEMA_SQL, createPostgresStore } from '../db-postgres.mjs';

function makeMockPool() {
  const queries = [];
  const state = {
    users: new Map(),
    sessions: new Map(),
    onboarding: new Map(),
    taste: new Map(),
    events: [],
    saved: [],
    clicked: [],
  };

  const runQuery = async (sql, params = []) => {
    const trimmed = String(sql).trim();
    queries.push({ sql: trimmed, params });

    if (trimmed === 'BEGIN' || trimmed === 'COMMIT' || trimmed === 'ROLLBACK') {
      return { rows: [] };
    }
    if (trimmed.includes('CREATE TABLE IF NOT EXISTS')) {
      return { rows: [] };
    }
    if (trimmed.startsWith('INSERT INTO users')) {
      const [id, email, display_name, password_hash, created_at] = params;
      state.users.set(email, { id, email, display_name, password_hash, created_at });
      return { rows: [] };
    }
    if (trimmed.startsWith('SELECT id, email, display_name, password_hash, created_at FROM users')) {
      const u = state.users.get(params[0]);
      return { rows: u ? [u] : [] };
    }
    if (trimmed.startsWith('INSERT INTO user_onboarding')) {
      state.onboarding.set(params[0], {
        completed: params[1],
        occasions_json: JSON.parse(params[2]),
        styles_json: JSON.parse(params[3]),
        categories_json: JSON.parse(params[4]),
        colors_json: JSON.parse(params[5]),
        fabrics_json: JSON.parse(params[6]),
        vetoes_json: JSON.parse(params[7]),
        budget_min_inr: params[8],
        budget_max_inr: params[9],
        comparisons_json: JSON.parse(params[10]),
      });
      return { rows: [] };
    }
    if (trimmed.startsWith('INSERT INTO user_taste_state')) {
      state.taste.set(params[0], {
        prior_w_json: JSON.parse(params[1]),
        b_json: JSON.parse(params[2]),
        a_json: JSON.parse(params[3]),
        seen_ids_json: JSON.parse(params[4]),
        recent_ids_json: JSON.parse(params[5]),
        manual_nudges_json: JSON.parse(params[6]),
      });
      return { rows: [] };
    }
    if (trimmed.startsWith('DELETE FROM swipe_events')) {
      state.events = state.events.filter((e) => e.user_id !== params[0]);
      return { rows: [] };
    }
    if (trimmed.startsWith('INSERT INTO swipe_events')) {
      state.events.push({
        id: params[0],
        user_id: params[1],
        item_id: params[2],
        action: params[3],
        reward: params[4],
        timestamp: params[5],
      });
      return { rows: [] };
    }
    if (trimmed.startsWith('DELETE FROM saved_items')) {
      state.saved = state.saved.filter((s) => s.user_id !== params[0]);
      return { rows: [] };
    }
    if (trimmed.startsWith('INSERT INTO saved_items')) {
      state.saved.push({
        user_id: params[0],
        item_id: params[1],
        is_super_liked: params[2],
        created_at: params[3],
      });
      return { rows: [] };
    }
    if (trimmed.startsWith('DELETE FROM clicked_items')) {
      state.clicked = state.clicked.filter((c) => c.user_id !== params[0]);
      return { rows: [] };
    }
    if (trimmed.startsWith('INSERT INTO clicked_items')) {
      state.clicked.push({ user_id: params[0], item_id: params[1], clicked_at: params[2] });
      return { rows: [] };
    }
    if (trimmed.startsWith('SELECT * FROM user_onboarding')) {
      const ob = state.onboarding.get(params[0]);
      return { rows: ob ? [ob] : [] };
    }
    if (trimmed.startsWith('SELECT * FROM user_taste_state')) {
      const t = state.taste.get(params[0]);
      return { rows: t ? [t] : [] };
    }
    if (trimmed.startsWith('SELECT id, item_id, action, reward, timestamp FROM swipe_events')) {
      return { rows: state.events.filter((e) => e.user_id === params[0]) };
    }
    if (trimmed.startsWith('SELECT item_id, is_super_liked FROM saved_items')) {
      return { rows: state.saved.filter((s) => s.user_id === params[0]) };
    }
    if (trimmed.startsWith('SELECT item_id FROM clicked_items')) {
      return { rows: state.clicked.filter((c) => c.user_id === params[0]) };
    }
    if (trimmed.startsWith('SELECT COUNT(*)::int AS count FROM catalog_items')) {
      return { rows: [{ count: 214 }] };
    }
    return { rows: [] };
  };

  return {
    queries,
    query: runQuery,
    connect: async () => ({
      query: runQuery,
      release: () => {},
    }),
    end: async () => {},
  };
}

test('Postgres schema includes all required normalized tables', () => {
  const required = [
    'users',
    'sessions',
    'user_onboarding',
    'swipe_events',
    'saved_items',
    'clicked_items',
    'user_taste_state',
    'catalog_items',
  ];
  for (const table of required) {
    assert.ok(
      POSTGRES_SCHEMA_SQL.includes(`CREATE TABLE IF NOT EXISTS ${table}`),
      `Missing table ${table} in POSTGRES_SCHEMA_SQL`,
    );
  }
});

test('Postgres adapter runs transactional parameterized queries and hydrates JSONB state', async () => {
  const pool = makeMockPool();
  const store = createPostgresStore({ pool });

  assert.equal(store.driver, 'postgres');
  assert.equal(await store.getCatalogCount(), 214);

  const saved = await store.saveUserState('user-1', {
    version: 1,
    onboarding: {
      completed: true,
      occasions: ['occasion:office'],
      styles: ['style:minimalist'],
      categories: [],
      colors: ['color:neutral'],
      fabrics: ['fabric:linen'],
      vetoes: ['silhouette:mini'],
      budgetMinInr: 0,
      budgetMaxInr: 4000,
      comparisons: [],
    },
    priorW: { 'style:minimalist': 0.85 },
    b: { 'fabric:linen': 0.7 },
    a: { 'fabric:linen': 0.5 },
    events: [{ id: 'ev-pg-1', itemId: 'item-1', action: 'superlike', reward: 1.85, timestamp: 1700000000000 }],
    manualNudges: { 'fabric:linen': 0.35 },
    seenIds: ['item-1'],
    savedIds: ['item-1'],
    superLikedIds: ['item-1'],
    clickedIds: ['item-1'],
    recentIds: ['item-1'],
  });

  assert.equal(saved.onboarding.completed, true);
  assert.deepEqual(saved.savedIds, ['item-1']);
  assert.deepEqual(saved.superLikedIds, ['item-1']);
  assert.equal(saved.manualNudges['fabric:linen'], 0.35);

  const sqlList = pool.queries.map((q) => q.sql);
  assert.ok(sqlList.includes('BEGIN'));
  assert.ok(sqlList.includes('COMMIT'));
});

test('Vercel cookie security and missing-DB guard behave properly', () => {
  const prevVercel = process.env.VERCEL;
  const prevDb = process.env.DATABASE_URL;
  const prevPg = process.env.POSTGRES_URL;
  const prevSecure = process.env.KORA_SECURE_COOKIES;

  try {
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    delete process.env.KORA_SECURE_COOKIES;
    process.env.VERCEL = '1';

    assert.equal(isSecureRequest({ headers: {} }), true);
    assert.ok(formatSessionCookie('tok', 3600, true).includes('Secure'));
    assert.throws(
      () => createStore({ allowSqliteFallback: false }),
      /DATABASE_URL or POSTGRES_URL/,
    );
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = prevVercel;
    if (prevDb === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = prevDb;
    if (prevPg === undefined) delete process.env.POSTGRES_URL; else process.env.POSTGRES_URL = prevPg;
    if (prevSecure === undefined) delete process.env.KORA_SECURE_COOKIES; else process.env.KORA_SECURE_COOKIES = prevSecure;
  }
});
