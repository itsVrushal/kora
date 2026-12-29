import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApiServer } from '../index.mjs';

function makeTempDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kora-api-test-'));
  return path.join(dir, 'test.db');
}

async function startTestServer() {
  const dbPath = makeTempDbPath();
  const { server, store, ready } = createApiServer({ dbPath, serveStatic: false });
  await ready;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    store,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await store.close();
      fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
    },
  };
}

function getCookie(res) {
  const raw = res.headers.get('set-cookie');
  if (!raw) return '';
  return raw.split(';')[0];
}

test('auth, session cookie, protected endpoints, guest merge, persistence & reset', async () => {
  const srv = await startTestServer();
  try {
    // 1. Health & catalog synced to SQLite
    const health = await fetch(`${srv.baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.dbReady, true);
    assert.ok(health.catalogSynced > 0, 'catalog_items should sync from catalog.json');

    // 2. Protected endpoint rejects unauthenticated requests
    const unauth = await fetch(`${srv.baseUrl}/api/state`);
    assert.equal(unauth.status, 401);

    // 3. Register with guest localStorage state merged atomically
    const guestState = {
      version: 1,
      onboarding: {
        completed: true,
        occasions: ['occasion:brunch'],
        styles: ['style:minimalist'],
        categories: [],
        colors: ['color:neutral'],
        fabrics: [],
        vetoes: ['silhouette:mini'],
        budgetMinInr: 0,
        budgetMaxInr: 4000,
        comparisons: [],
      },
      priorW: { 'style:minimalist': 0.85 },
      b: { 'style:minimalist': 0.5 },
      a: { 'style:minimalist': 0.25 },
      events: [{ id: 'ev-1', itemId: 'item-a', action: 'like', reward: 1, timestamp: 1700000000000 }],
      manualNudges: { 'fabric:linen': 0.4 },
      seenIds: ['item-a'],
      savedIds: ['item-a'],
      superLikedIds: [],
      clickedIds: ['item-a'],
      recentIds: ['item-a'],
    };

    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'aanya@example.com',
        password: 'strong-password-123',
        displayName: 'Aanya',
        guestState,
      }),
    });
    assert.equal(regRes.status, 201);
    const setCookieHeader = regRes.headers.get('set-cookie') || '';
    assert.ok(setCookieHeader.includes('HttpOnly'), 'session cookie must be HttpOnly');
    assert.ok(setCookieHeader.includes('SameSite=Lax'), 'session cookie must be SameSite=Lax');

    const cookie = getCookie(regRes);
    const regData = await regRes.json();
    assert.equal(regData.user.email, 'aanya@example.com');
    assert.deepEqual(regData.state.savedIds, ['item-a']);
    assert.equal(regData.state.manualNudges['fabric:linen'], 0.4);

    // 4. Duplicate registration rejected with 409
    const dupRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'aanya@example.com', password: 'strong-password-123' }),
    });
    assert.equal(dupRes.status, 409);

    // 5. Session restoration via /api/auth/me
    const meRes = await fetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    const meData = await meRes.json();
    assert.equal(meData.user.email, 'aanya@example.com');
    assert.deepEqual(meData.state.savedIds, ['item-a']);

    // 6. PUT /api/state persists normalized SQLite rows
    const updatedState = {
      ...meData.state,
      savedIds: ['item-a', 'item-b'],
      superLikedIds: ['item-b'],
      seenIds: ['item-a', 'item-b'],
      events: [
        ...meData.state.events,
        { id: 'ev-2', itemId: 'item-b', action: 'superlike', reward: 1.85, timestamp: 1700000005000 },
      ],
    };
    const putRes = await fetch(`${srv.baseUrl}/api/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ state: updatedState }),
    });
    assert.equal(putRes.status, 200);
    const putData = await putRes.json();
    assert.deepEqual(putData.state.savedIds, ['item-a', 'item-b']);
    assert.deepEqual(putData.state.superLikedIds, ['item-b']);

    // 7. Wrong password rejected with 401
    const badLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'aanya@example.com', password: 'wrong-password' }),
    });
    assert.equal(badLogin.status, 401);

    // 8. Logout invalidates session token in SQLite
    const logoutRes = await fetch(`${srv.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(logoutRes.status, 200);
    const afterLogout = await fetch(`${srv.baseUrl}/api/state`, {
      headers: { Cookie: cookie },
    });
    assert.equal(afterLogout.status, 401);

    // 9. Re-login restores full data & merges another guest item
    const loginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'aanya@example.com',
        password: 'strong-password-123',
        guestState: {
          ...guestState,
          events: [{ id: 'ev-3', itemId: 'item-c', action: 'like', reward: 1, timestamp: 1700000010000 }],
          savedIds: ['item-c'],
          seenIds: ['item-c'],
        },
      }),
    });
    assert.equal(loginRes.status, 200);
    const loginCookie = getCookie(loginRes);
    const loginData = await loginRes.json();
    assert.ok(loginData.state.savedIds.includes('item-a'));
    assert.ok(loginData.state.savedIds.includes('item-b'));
    assert.ok(loginData.state.savedIds.includes('item-c'));

    // 10. DELETE /api/state resets user taste data while keeping account active
    const delRes = await fetch(`${srv.baseUrl}/api/state`, {
      method: 'DELETE',
      headers: { Cookie: loginCookie },
    });
    assert.equal(delRes.status, 200);
    const delData = await delRes.json();
    assert.equal(delData.state.savedIds.length, 0);
    assert.equal(delData.state.events.length, 0);

    // 11. Strict per-user isolation: second user gets completely independent state
    const u2Res = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'user2@example.com',
        password: 'second-user-pass',
        displayName: 'Meera',
      }),
    });
    assert.equal(u2Res.status, 201);
    const u2Cookie = getCookie(u2Res);
    const u2Data = await u2Res.json();
    assert.equal(u2Data.state.savedIds.length, 0);
    assert.equal(u2Data.state.events.length, 0);

    // Save different items for User 1 vs User 2
    await fetch(`${srv.baseUrl}/api/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: loginCookie },
      body: JSON.stringify({ state: { ...delData.state, savedIds: ['dress-minimal'], priorW: { 'style:minimalist': 1.2 } } }),
    });
    await fetch(`${srv.baseUrl}/api/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: u2Cookie },
      body: JSON.stringify({ state: { ...u2Data.state, savedIds: ['kurta-festive'], priorW: { 'style:ethnic': 1.4 } } }),
    });

    const u1Check = await fetch(`${srv.baseUrl}/api/state`, { headers: { Cookie: loginCookie } }).then((r) => r.json());
    const u2Check = await fetch(`${srv.baseUrl}/api/state`, { headers: { Cookie: u2Cookie } }).then((r) => r.json());

    assert.deepEqual(u1Check.state.savedIds, ['dress-minimal']);
    assert.equal(u1Check.state.priorW['style:minimalist'], 1.2);
    assert.equal(u1Check.state.priorW['style:ethnic'], undefined);

    assert.deepEqual(u2Check.state.savedIds, ['kurta-festive']);
    assert.equal(u2Check.state.priorW['style:ethnic'], 1.4);
    assert.equal(u2Check.state.priorW['style:minimalist'], undefined);
  } finally {
    await srv.close();
  }
});
