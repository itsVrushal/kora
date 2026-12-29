import { createInitialState } from '../engine/recommender.ts';
import type { RecommenderState } from '../engine/types.ts';

const STORAGE_KEY = 'kora_recommender_state_v1';
const OWNER_KEY = 'kora_recommender_owner_v1';

export function loadRecommenderState(): RecommenderState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<RecommenderState>;
    if (parsed.version !== 1 || !parsed.onboarding) return createInitialState();
    return {
      ...createInitialState(),
      ...parsed,
      onboarding: {
        ...createInitialState().onboarding,
        ...parsed.onboarding,
      },
    };
  } catch {
    return createInitialState();
  }
}

export function getCachedOwnerUserId(): string | null {
  try {
    return window.localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

export function saveRecommenderState(state: RecommenderState, ownerUserId: string | null = null): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (ownerUserId) {
      window.localStorage.setItem(OWNER_KEY, ownerUserId);
    } else {
      window.localStorage.removeItem(OWNER_KEY);
    }
  } catch {
    // Ignore storage quota or private-mode failures gracefully
  }
}

export function clearRecommenderState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(OWNER_KEY);
  } catch {
    // Ignore
  }
}
