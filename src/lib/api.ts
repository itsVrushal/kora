import type { RecommenderState } from '../engine/types.ts';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface AuthSessionResponse {
  user: AuthUser | null;
  state: RecommenderState | null;
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
    ...init,
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function fetchCurrentSession(): Promise<AuthSessionResponse> {
  return requestJson<AuthSessionResponse>('/api/auth/me', { method: 'GET' });
}

export function registerAccount(payload: {
  email: string;
  password: string;
  displayName?: string;
  guestState?: RecommenderState;
}): Promise<{ user: AuthUser; state: RecommenderState }> {
  return requestJson('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginAccount(payload: {
  email: string;
  password: string;
  guestState?: RecommenderState;
}): Promise<{ user: AuthUser; state: RecommenderState }> {
  return requestJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function logoutAccount(): Promise<{ ok: boolean }> {
  return requestJson('/api/auth/logout', { method: 'POST' });
}

export function syncAccountState(state: RecommenderState): Promise<{ state: RecommenderState }> {
  return requestJson('/api/state', {
    method: 'PUT',
    body: JSON.stringify({ state }),
  });
}

export function resetAccountState(): Promise<{ state: RecommenderState }> {
  return requestJson('/api/state', { method: 'DELETE' });
}
