import crypto from 'node:crypto';
import {
  createSessionToken,
  hashPassword,
  hashSessionToken,
  mergeStates,
  verifyPassword,
} from './db-shared.mjs';

const SESSION_COOKIE = 'kora_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

export function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, limitBytes = 2 * 1024 * 1024) {
  // Vercel serverless runtime may pre-parse JSON bodies
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return Promise.resolve(req.body);
  }
  if (typeof req.body === 'string' && req.body.length > 0) {
    try {
      return Promise.resolve(JSON.parse(req.body));
    } catch {
      return Promise.reject(new Error('Invalid JSON payload'));
    }
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        req.destroy();
        reject(new Error('Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

export function isSecureRequest(req) {
  if (process.env.KORA_SECURE_COOKIES === 'true') return true;
  if (process.env.KORA_SECURE_COOKIES === 'false') return false;
  if (process.env.VERCEL === '1') return true;
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
  return proto === 'https';
}

export function formatSessionCookie(token, maxAgeSec, isSecure) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isSecure) parts.push('Secure');
  return parts.join('; ');
}

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/**
 * Handles all /api/* routes against either the local SQLite store
 * or the PostgreSQL store (Neon / Supabase / Vercel Postgres).
 */
export async function handleApiRequest(req, res, store, { catalogSynced } = {}) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const pathname = url.pathname;
  const method = (req.method || 'GET').toUpperCase();
  const secureCookie = isSecureRequest(req);

  const createSession = async (userId) => {
    const token = createSessionToken();
    const tokenHash = hashSessionToken(token);
    const expiresAt = Date.now() + SESSION_TTL_MS;
    await store.createSession({
      tokenHash,
      userId,
      expiresAt,
      createdAt: new Date().toISOString(),
    });
    return token;
  };

  const getAuthenticatedUser = async () => {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (!token) return null;

    const tokenHash = hashSessionToken(token);
    const row = await store.getSessionUser(tokenHash);
    if (!row) return null;

    if (Number(row.expires_at) < Date.now()) {
      await store.deleteSession(tokenHash);
      return null;
    }

    return {
      tokenHash: row.token_hash,
      user: {
        id: row.id,
        email: row.email,
        displayName: row.display_name || row.email.split('@')[0],
        createdAt: row.created_at,
      },
    };
  };

  try {
    // --- Health ---
    if (pathname === '/api/health' && method === 'GET') {
      await store.ensureSchema();
      const count = typeof catalogSynced === 'number' ? catalogSynced : await store.getCatalogCount();
      sendJson(res, 200, {
        ok: true,
        driver: store.driver,
        catalogSynced: count,
        dbReady: true,
      });
      return true;
    }

    // --- Catalog ---
    if (pathname === '/api/catalog' && method === 'GET') {
      sendJson(res, 200, await store.getCatalog());
      return true;
    }

    // --- Auth: Register ---
    if (pathname === '/api/auth/register' && method === 'POST') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const displayName = String(body.displayName || '').trim().slice(0, 60);

      if (!isValidEmail(email)) {
        sendJson(res, 400, { error: 'Enter a valid email address.' });
        return true;
      }
      if (password.length < 8) {
        sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
        return true;
      }

      const existing = await store.findUserByEmail(email);
      if (existing) {
        sendJson(res, 409, { error: 'An account with this email already exists. Try signing in.' });
        return true;
      }

      const userId = crypto.randomUUID();
      const now = new Date().toISOString();
      const passwordHash = hashPassword(password);

      await store.createUser({ id: userId, email, displayName, passwordHash, createdAt: now });

      const baseState = await store.getUserState(userId);
      const initial = body.guestState ? mergeStates(baseState, body.guestState) : baseState;
      const savedState = await store.saveUserState(userId, initial);
      const token = await createSession(userId);

      sendJson(
        res,
        201,
        {
          user: {
            id: userId,
            email,
            displayName: displayName || email.split('@')[0],
            createdAt: now,
          },
          state: savedState,
        },
        { 'Set-Cookie': formatSessionCookie(token, Math.floor(SESSION_TTL_MS / 1000), secureCookie) },
      );
      return true;
    }

    // --- Auth: Login ---
    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');

      const row = await store.findUserByEmail(email);
      if (!row || !verifyPassword(password, row.password_hash)) {
        sendJson(res, 401, { error: 'Email or password did not match.' });
        return true;
      }

      let state = await store.getUserState(row.id);
      if (body.guestState) {
        state = await store.saveUserState(row.id, mergeStates(state, body.guestState));
      }
      const token = await createSession(row.id);

      sendJson(
        res,
        200,
        {
          user: {
            id: row.id,
            email: row.email,
            displayName: row.display_name || row.email.split('@')[0],
            createdAt: row.created_at,
          },
          state,
        },
        { 'Set-Cookie': formatSessionCookie(token, Math.floor(SESSION_TTL_MS / 1000), secureCookie) },
      );
      return true;
    }

    // --- Auth: Logout ---
    if (pathname === '/api/auth/logout' && method === 'POST') {
      const auth = await getAuthenticatedUser();
      if (auth) {
        await store.deleteSession(auth.tokenHash);
      }
      sendJson(res, 200, { ok: true }, { 'Set-Cookie': formatSessionCookie('', 0, secureCookie) });
      return true;
    }

    // --- Auth: Me (Session restoration) ---
    if (pathname === '/api/auth/me' && method === 'GET') {
      const auth = await getAuthenticatedUser();
      if (!auth) {
        sendJson(res, 200, { user: null, state: null });
        return true;
      }
      sendJson(res, 200, {
        user: auth.user,
        state: await store.getUserState(auth.user.id),
      });
      return true;
    }

    // --- Protected User State Endpoints ---
    if (pathname.startsWith('/api/state')) {
      const auth = await getAuthenticatedUser();
      if (!auth) {
        sendJson(res, 401, { error: 'Sign in required.' });
        return true;
      }

      if (pathname === '/api/state' && method === 'GET') {
        sendJson(res, 200, { state: await store.getUserState(auth.user.id) });
        return true;
      }

      if (pathname === '/api/state' && method === 'PUT') {
        const body = await readJsonBody(req);
        const nextState = await store.saveUserState(auth.user.id, body.state || body);
        sendJson(res, 200, { state: nextState });
        return true;
      }

      if (pathname === '/api/state' && method === 'DELETE') {
        const reset = await store.resetUserState(auth.user.id);
        sendJson(res, 200, { state: reset });
        return true;
      }

      if (pathname === '/api/state/merge' && method === 'POST') {
        const body = await readJsonBody(req);
        const current = await store.getUserState(auth.user.id);
        const merged = await store.saveUserState(auth.user.id, mergeStates(current, body.guestState));
        sendJson(res, 200, { state: merged });
        return true;
      }
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: 'Endpoint not found.' });
      return true;
    }

    return false;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Server error';
    const status = msg.includes('JSON') || msg.includes('large') ? 400 : 500;
    sendJson(res, status, { error: msg });
    return true;
  }
}
