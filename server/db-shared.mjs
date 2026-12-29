import crypto from 'node:crypto';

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

export function safeParseJson(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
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

  const compMap = new Map();
  for (const c of [...(obA.comparisons || []), ...(obB.comparisons || [])]) {
    compMap.set(`${c.winnerId}>${c.loserId}`, c);
  }

  const evMap = new Map();
  for (const ev of [...existing.events, ...(guest.events || [])]) {
    const key = ev.id || `${ev.itemId}:${ev.action}:${ev.timestamp}`;
    if (!evMap.has(key)) evMap.set(key, ev);
  }
  const mergedEvents = Array.from(evMap.values()).sort((x, y) => x.timestamp - y.timestamp);

  const mergeWeights = (wA = {}, wB = {}) => {
    const out = { ...wA };
    for (const [k, v] of Object.entries(wB)) {
      if (typeof v !== 'number') continue;
      out[k] = out[k] === undefined ? v : out[k] + v * 0.5;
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
