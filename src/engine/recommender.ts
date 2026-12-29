import {
  buildVectorIndex,
  cosineSimilarity,
  getFeatureGroup,
  getFeatureLabel,
} from './features.ts';
import type {
  ActiveFilters,
  CatalogItem,
  OnboardingProfile,
  RankedItem,
  RecommenderState,
  SparseItemVector,
  SwipeAction,
  SwipeEvent,
  TasteInsight,
} from './types.ts';

/** Hyperparameters for the diagonal Bayesian LinUCB + MMR recommender */
export const RECOMMENDER_CONFIG = {
  /** Regularization / prior strength λ (higher = slower drift from onboarding prior) */
  lambda: 1.4,
  /** Exponential forgetting factor γ per swipe (0.985 ≈ ~45-swipe half-life) */
  decay: 0.985,
  /** LinUCB exploration bonus multiplier α */
  alpha: 0.48,
  /** Exploration decay as user completes more swipes */
  minAlpha: 0.14,
  /** MMR diversity penalty β against recently shown items */
  mmrBeta: 0.55,
  /** Soft penalty per matching veto feature */
  vetoPenalty: -2.2,
  /** Reward magnitudes */
  rewards: {
    like: 1.0,
    superlike: 1.85,
    pass: -0.65,
    click: 0.55,
  } as Record<SwipeAction, number>,
  /** Onboarding prior contributions */
  priorWeights: {
    occasion: 0.55,
    style: 0.85,
    category: 0.65,
    color: 0.6,
    fabric: 0.55,
    veto: -1.45,
    pairwiseEta: 0.55,
  },
  /** Periodic serendipity slot frequency (every ~9th item) */
  serendipityInterval: 9,
};

export function createDefaultOnboarding(): OnboardingProfile {
  return {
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
  };
}

export function createInitialState(): RecommenderState {
  return {
    version: 1,
    onboarding: createDefaultOnboarding(),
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
 * Computes the cold-start prior vector w_0 from onboarding choices
 * and pairwise "This or That" comparisons (Bradley-Terry margin update).
 */
export function buildPriorFromOnboarding(
  onboarding: OnboardingProfile,
  vectorIndex: Map<string, SparseItemVector>,
): Record<string, number> {
  const prior: Record<string, number> = {};
  const add = (key: string, delta: number) => {
    prior[key] = (prior[key] ?? 0) + delta;
  };

  for (const k of onboarding.occasions) add(k, RECOMMENDER_CONFIG.priorWeights.occasion);
  for (const k of onboarding.styles) add(k, RECOMMENDER_CONFIG.priorWeights.style);
  for (const k of onboarding.categories) add(k, RECOMMENDER_CONFIG.priorWeights.category);
  for (const k of onboarding.colors) add(k, RECOMMENDER_CONFIG.priorWeights.color);
  for (const k of onboarding.fabrics) add(k, RECOMMENDER_CONFIG.priorWeights.fabric);
  for (const k of onboarding.vetoes) add(k, RECOMMENDER_CONFIG.priorWeights.veto);

  // Pairwise "This or That" updates: η · (x_winner - x_loser)
  const eta = RECOMMENDER_CONFIG.priorWeights.pairwiseEta;
  for (const pair of onboarding.comparisons) {
    const winVec = vectorIndex.get(pair.winnerId);
    const loseVec = vectorIndex.get(pair.loserId);
    if (!winVec || !loseVec) continue;

    const mapWin = new Map(winVec.entries.map((e) => [e.key, e.weight]));
    const mapLose = new Map(loseVec.entries.map((e) => [e.key, e.weight]));
    const allKeys = new Set([...mapWin.keys(), ...mapLose.keys()]);
    for (const k of allKeys) {
      const diff = (mapWin.get(k) ?? 0) - (mapLose.get(k) ?? 0);
      if (Math.abs(diff) > 1e-4) {
        add(k, eta * diff);
      }
    }
  }

  return prior;
}

/**
 * Applies onboarding completion while preserving swipe history AND any
 * explicit manual nudges the user made in Taste Profile.
 */
export function applyOnboarding(
  state: RecommenderState,
  onboarding: OnboardingProfile,
  vectorIndex: Map<string, SparseItemVector>,
): RecommenderState {
  const priorW = buildPriorFromOnboarding(onboarding, vectorIndex);
  const nudges = state.manualNudges ?? {};
  for (const [k, delta] of Object.entries(nudges)) {
    priorW[k] = Math.max(-2.2, Math.min(2.2, (priorW[k] ?? 0) + delta));
  }
  return {
    ...state,
    onboarding: { ...onboarding, completed: true },
    priorW,
  };
}

/**
 * Replays the full event log from scratch against the prior.
 * Used for exact Undo and state integrity (O(events * active_features), < 0.2 ms).
 */
export function replayAccumulators(
  events: SwipeEvent[],
  vectorIndex: Map<string, SparseItemVector>,
): { b: Record<string, number>; a: Record<string, number> } {
  const b: Record<string, number> = {};
  const a: Record<string, number> = {};
  const gamma = RECOMMENDER_CONFIG.decay;

  for (const ev of events) {
    const vec = vectorIndex.get(ev.itemId);
    if (!vec) continue;

    // Gentle exponential decay before applying new observation
    if (ev.action !== 'click') {
      for (const k of Object.keys(b)) b[k] *= gamma;
      for (const k of Object.keys(a)) a[k] *= gamma;
    }

    for (const { key, weight } of vec.entries) {
      b[key] = (b[key] ?? 0) + ev.reward * weight;
      a[key] = (a[key] ?? 0) + weight * weight;
    }
  }

  return { b, a };
}

/**
 * Returns the posterior mean weight w_k for feature k:
 *   w_k = (b_k + λ · w0_k) / (a_k + λ)
 */
export function getPosteriorWeight(state: RecommenderState, key: string): number {
  const λ = RECOMMENDER_CONFIG.lambda;
  const w0 = state.priorW[key] ?? 0;
  const bk = state.b[key] ?? 0;
  const ak = state.a[key] ?? 0;
  return (bk + λ * w0) / (ak + λ);
}

/**
 * Records a live swipe/click interaction and updates the online Bayesian
 * linear recommender state immediately in O(active_features).
 */
export function recordInteraction(
  state: RecommenderState,
  itemId: string,
  action: SwipeAction,
  vectorIndex: Map<string, SparseItemVector>,
): RecommenderState {
  const vec = vectorIndex.get(itemId);
  if (!vec) return state;

  const reward = RECOMMENDER_CONFIG.rewards[action];
  const event: SwipeEvent = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    itemId,
    action,
    timestamp: Date.now(),
    reward,
  };

  // Update accumulators incrementally (fast path)
  const gamma = RECOMMENDER_CONFIG.decay;
  const nextB: Record<string, number> = { ...state.b };
  const nextA: Record<string, number> = { ...state.a };

  if (action !== 'click') {
    for (const k of Object.keys(nextB)) nextB[k] *= gamma;
    for (const k of Object.keys(nextA)) nextA[k] *= gamma;
  }

  for (const { key, weight } of vec.entries) {
    nextB[key] = (nextB[key] ?? 0) + reward * weight;
    nextA[key] = (nextA[key] ?? 0) + weight * weight;
  }

  const seenSet = new Set(state.seenIds);
  const savedSet = new Set(state.savedIds);
  const superSet = new Set(state.superLikedIds);
  const clickedSet = new Set(state.clickedIds);
  let nextRecent = state.recentIds;

  if (action === 'like' || action === 'superlike' || action === 'pass') {
    seenSet.add(itemId);
    nextRecent = [itemId, ...state.recentIds.filter((id) => id !== itemId)].slice(0, 12);
  }
  if (action === 'like' || action === 'superlike') {
    savedSet.add(itemId);
  }
  if (action === 'superlike') {
    superSet.add(itemId);
  }
  if (action === 'click') {
    clickedSet.add(itemId);
  }

  return {
    ...state,
    b: nextB,
    a: nextA,
    events: [...state.events, event],
    seenIds: Array.from(seenSet),
    savedIds: Array.from(savedSet),
    superLikedIds: Array.from(superSet),
    clickedIds: Array.from(clickedSet),
    recentIds: nextRecent,
  };
}

/**
 * Undoes the most recent swipe (like, superlike, or pass) and restores
 * the exact posterior weights via deterministic replay.
 */
export function undoLastSwipe(
  state: RecommenderState,
  vectorIndex: Map<string, SparseItemVector>,
): { nextState: RecommenderState; undoneItemId: string | null } {
  let targetIdx = -1;
  for (let i = state.events.length - 1; i >= 0; i--) {
    if (state.events[i].action !== 'click') {
      targetIdx = i;
      break;
    }
  }
  if (targetIdx === -1) return { nextState: state, undoneItemId: null };

  const undone = state.events[targetIdx];
  const nextEvents = state.events.filter((_, i) => i !== targetIdx);
  const { b, a } = replayAccumulators(nextEvents, vectorIndex);

  // Reconstruct sets cleanly from remaining events
  const stillSaved = nextEvents.some(
    (e) => e.itemId === undone.itemId && (e.action === 'like' || e.action === 'superlike'),
  );
  const stillSuper = nextEvents.some(
    (e) => e.itemId === undone.itemId && e.action === 'superlike',
  );

  return {
    undoneItemId: undone.itemId,
    nextState: {
      ...state,
      b,
      a,
      events: nextEvents,
      seenIds: state.seenIds.filter((id) => id !== undone.itemId),
      savedIds: stillSaved
        ? state.savedIds
        : state.savedIds.filter((id) => id !== undone.itemId),
      superLikedIds: stillSuper
        ? state.superLikedIds
        : state.superLikedIds.filter((id) => id !== undone.itemId),
      recentIds: state.recentIds.filter((id) => id !== undone.itemId),
    },
  };
}

/** Removes an item from the saved list without erasing its negative/seen state. */
export function removeSavedItem(state: RecommenderState, itemId: string): RecommenderState {
  return {
    ...state,
    savedIds: state.savedIds.filter((id) => id !== itemId),
    superLikedIds: state.superLikedIds.filter((id) => id !== itemId),
  };
}

/**
 * Allows the user to manually nudge a single taste dimension up, down, or reset.
 * On 'reset', also removes the trait from onboarding.vetoes so no stale veto
 * penalty lingers during ranking.
 */
export function nudgeTasteFeature(
  state: RecommenderState,
  featureKey: string,
  delta: number | 'reset',
): RecommenderState {
  const nextPrior = { ...state.priorW };
  const nextB = { ...state.b };
  const nextA = { ...state.a };
  const nextNudges = { ...(state.manualNudges ?? {}) };
  let nextOnboarding = state.onboarding;

  if (delta === 'reset') {
    delete nextPrior[featureKey];
    delete nextB[featureKey];
    delete nextA[featureKey];
    delete nextNudges[featureKey];
    if (nextOnboarding.vetoes.includes(featureKey)) {
      nextOnboarding = {
        ...nextOnboarding,
        vetoes: nextOnboarding.vetoes.filter((k) => k !== featureKey),
      };
    }
  } else {
    nextPrior[featureKey] = Math.max(-2.2, Math.min(2.2, (nextPrior[featureKey] ?? 0) + delta));
    nextNudges[featureKey] = Math.max(-2.2, Math.min(2.2, (nextNudges[featureKey] ?? 0) + delta));
  }
  return {
    ...state,
    onboarding: nextOnboarding,
    priorW: nextPrior,
    b: nextB,
    a: nextA,
    manualNudges: nextNudges,
  };
}

function buildReasons(
  vec: SparseItemVector,
  state: RecommenderState,
  item: CatalogItem,
  isSerendipity: boolean,
): string[] {
  if (isSerendipity) {
    return ['Fresh pick to widen your feed', getFeatureLabel(vec.primaryStyle)];
  }

  const contributions: Array<{ key: string; contrib: number }> = [];
  for (const { key, weight } of vec.entries) {
    if (key.startsWith('brand:') || key.startsWith('priceTier:')) continue;
    const wk = getPosteriorWeight(state, key);
    const contrib = wk * weight;
    if (contrib > 0.03) {
      contributions.push({ key, contrib });
    }
  }
  contributions.sort((x, y) => y.contrib - x.contrib);

  const labels: string[] = [];
  const usedGroups = new Set<string>();
  for (const c of contributions) {
    const grp = getFeatureGroup(c.key);
    if (usedGroups.has(grp)) continue;
    usedGroups.add(grp);
    labels.push(getFeatureLabel(c.key));
    if (labels.length === 2) break;
  }

  if (labels.length === 0) {
    labels.push(getFeatureLabel(vec.primaryStyle), getFeatureLabel(vec.primaryCategory));
  }

  if (state.onboarding.budgetMaxInr < 50000 && item.priceInr <= state.onboarding.budgetMaxInr) {
    labels.push('Within your budget');
  }

  return labels.slice(0, 3);
}

/**
 * Selects up to `limit` diverse, real-time ranked items for the swipe deck.
 * Uses:
 *   1. Hard/soft budget & veto filtering
 *   2. Posterior affinity (w · x_i)
 *   3. Adaptive LinUCB exploration bonus (α · sqrt(sum(x_ik^2 / (A_k + λ))))
 *   4. Greedy MMR diversity re-ranking + brand/category streak caps
 *   5. Periodic serendipity slot to avoid filter bubbles
 */
export function rankDeck(
  items: CatalogItem[],
  state: RecommenderState,
  vectorIndex: Map<string, SparseItemVector>,
  options: { limit?: number; filters?: ActiveFilters } = {},
): RankedItem[] {
  const limit = options.limit ?? 24;
  const filters = options.filters;
  const seenSet = new Set(state.seenIds);
  const vetoSet = new Set(state.onboarding.vetoes);
  const λ = RECOMMENDER_CONFIG.lambda;

  // Exploration decays smoothly as user builds swipe history
  const swipeCount = state.events.filter((e) => e.action !== 'click').length;
  const adaptiveAlpha = Math.max(
    RECOMMENDER_CONFIG.minAlpha,
    RECOMMENDER_CONFIG.alpha / Math.sqrt(1 + swipeCount * 0.08),
  );

  // Filter unseen items
  const query = (filters?.searchQuery || '').trim().toLowerCase();
  const candidates: Array<{ item: CatalogItem; vec: SparseItemVector }> = [];
  for (const item of items) {
    if (seenSet.has(item.id)) continue;
    const vec = vectorIndex.get(item.id);
    if (!vec) continue;

    if (filters?.category && !vec.rawKeys.has(filters.category)) continue;
    if (typeof filters?.maxPriceInr === 'number' && item.priceInr > filters.maxPriceInr) continue;
    if (query) {
      const hay = `${item.title} ${item.brand} ${item.productType} ${item.tags.join(' ')}`.toLowerCase();
      if (!hay.includes(query)) continue;
    }

    candidates.push({ item, vec });
  }

  // Score base affinity + LinUCB exploration
  const baseScored = candidates.map(({ item, vec }) => {
    let affinity = 0;
    let varSum = 0;
    let vetoHits = 0;

    for (const { key, weight } of vec.entries) {
      const wk = getPosteriorWeight(state, key);
      affinity += wk * weight;

      const ak = state.a[key] ?? 0;
      varSum += (weight * weight) / (ak + λ);

      if (vetoSet.has(key)) vetoHits += 1;
    }

    // Gentle budget softness:
    // If user explicitly picked "Any price" (filters.maxPriceInr === null), disable onboarding budget penalty.
    const maxBudget =
      filters?.maxPriceInr === null
        ? Infinity
        : typeof filters?.maxPriceInr === 'number'
          ? filters.maxPriceInr
          : state.onboarding.budgetMaxInr;
    const budgetPenalty = item.priceInr > maxBudget ? -1.4 : 0;

    const exploration = adaptiveAlpha * Math.sqrt(varSum);
    const vetoPenalty = vetoHits * RECOMMENDER_CONFIG.vetoPenalty;

    return {
      item,
      vec,
      affinityScore: affinity + vetoPenalty + budgetPenalty,
      explorationScore: exploration,
      rawTotal: affinity + exploration + vetoPenalty + budgetPenalty,
    };
  });

  // Recent shown vectors for MMR diversity against immediate history
  const recentVecs: SparseItemVector[] = state.recentIds
    .slice(0, 6)
    .map((id) => vectorIndex.get(id))
    .filter((v): v is SparseItemVector => Boolean(v));

  // Track chosen sequence to enforce streak limits and MMR diversity
  const remaining = [...baseScored];
  const chosen: RankedItem[] = [];
  const chosenVecs: SparseItemVector[] = [...recentVecs];

  const targetCount = Math.min(limit, remaining.length);
  for (let slot = 0; slot < targetCount; slot++) {
    const isSerendipitySlot =
      swipeCount >= 4 &&
      slot > 0 &&
      (swipeCount + slot) % RECOMMENDER_CONFIG.serendipityInterval === 0;

    const lastOne = chosen[chosen.length - 1]?.vector;
    const lastTwo = chosen[chosen.length - 2]?.vector;

    let bestIdx = 0;
    let bestScore = -Infinity;
    let bestDivPenalty = 0;

    for (let i = 0; i < remaining.length; i++) {
      const c = remaining[i];

      // Max similarity to already chosen / recently viewed items
      let maxSim = 0;
      for (let j = 0; j < Math.min(chosenVecs.length, 6); j++) {
        const sim = cosineSimilarity(c.vec, chosenVecs[j]);
        if (sim > maxSim) maxSim = sim;
      }

      // Streak cap penalties: prevent repetitive brands/categories back-to-back
      let streakPenalty = 0;
      if (lastOne && c.vec.brandKey === lastOne.brandKey) streakPenalty += 0.45;
      if (!filters?.category && lastOne && lastTwo &&
          c.vec.primaryCategory === lastOne.primaryCategory &&
          c.vec.primaryCategory === lastTwo.primaryCategory) {
        streakPenalty += 0.65;
      }
      if (lastOne && c.vec.primaryColor === lastOne.primaryColor) streakPenalty += 0.14;

      const diversityPenalty = RECOMMENDER_CONFIG.mmrBeta * maxSim + streakPenalty;

      // On serendipity slots, prioritize high exploration/uncertainty & low similarity
      const mmrScore = isSerendipitySlot
        ? c.explorationScore * 2.2 - maxSim * 1.15 + c.affinityScore * 0.35 - streakPenalty
        : c.rawTotal - diversityPenalty;

      if (mmrScore > bestScore) {
        bestScore = mmrScore;
        bestIdx = i;
        bestDivPenalty = diversityPenalty;
      }
    }

    const picked = remaining.splice(bestIdx, 1)[0];
    chosenVecs.unshift(picked.vec);

    // Map affinity to intuitive 52–98% match range via smooth logistic curve
    const matchPercent = Math.round(
      Math.max(48, Math.min(98, 50 + 48 / (1 + Math.exp(-picked.affinityScore * 1.35)))),
    );

    chosen.push({
      item: picked.item,
      vector: picked.vec,
      totalScore: bestScore,
      affinityScore: picked.affinityScore,
      explorationScore: picked.explorationScore,
      diversityPenalty: bestDivPenalty,
      matchPercent,
      reasons: buildReasons(picked.vec, state, picked.item, isSerendipitySlot),
      isSerendipity: isSerendipitySlot,
    });
  }

  return chosen;
}

/**
 * Selects balanced, high-contrast garment pairs for onboarding "This or That"
 * visual comparisons across distinct styles and categories.
 * Respects optional budgetMaxInr and avoids repeating hero showcase items.
 */
export function selectOnboardingPairs(
  items: CatalogItem[],
  vectorIndex: Map<string, SparseItemVector>,
  pairCount = 4,
  options: { budgetMaxInr?: number; excludeIds?: string[] } = {},
): Array<[CatalogItem, CatalogItem]> {
  if (items.length < 2) return [];

  const excludeSet = new Set(options.excludeIds ?? []);
  const budgetCap = options.budgetMaxInr;

  // Prefer items that are not excluded AND within budget; widen gracefully if too sparse
  const nonExcluded = items.filter((i) => !excludeSet.has(i.id));
  const poolBase = nonExcluded.length >= pairCount * 2 ? nonExcluded : items;
  const inBudget =
    typeof budgetCap === 'number' && budgetCap > 0 && budgetCap < 50000
      ? poolBase.filter((i) => i.priceInr <= budgetCap)
      : poolBase;
  const pool = inBudget.length >= pairCount * 2 ? inBudget : poolBase;

  const preferredCategories = [
    ['category:dress', 'category:kurta'],
    ['category:coord', 'category:outerwear'],
    ['category:top', 'category:saree'],
    ['category:denim', 'category:trouser'],
  ];

  const usedIds = new Set<string>();
  const pairs: Array<[CatalogItem, CatalogItem]> = [];

  const pickByCategory = (catKey: string): CatalogItem | undefined => {
    return pool.find((item) => {
      if (usedIds.has(item.id)) return false;
      const vec = vectorIndex.get(item.id);
      return vec?.primaryCategory === catKey;
    });
  };

  for (const [catA, catB] of preferredCategories) {
    if (pairs.length >= pairCount) break;
    const a = pickByCategory(catA);
    const b = pickByCategory(catB);
    if (a && b && a.brand !== b.brand) {
      usedIds.add(a.id);
      usedIds.add(b.id);
      pairs.push([a, b]);
    }
  }

  // Fill any remaining pairs with maximally dissimilar unseen items
  while (pairs.length < pairCount) {
    const avail = pool.filter((i) => !usedIds.has(i.id));
    if (avail.length < 2) break;
    const a = avail[0];
    const vecA = vectorIndex.get(a.id)!;
    let bestB = avail[1];
    let lowestSim = Infinity;
    for (let i = 1; i < Math.min(avail.length, 30); i++) {
      const cand = avail[i];
      if (cand.brand === a.brand) continue;
      const sim = cosineSimilarity(vecA, vectorIndex.get(cand.id)!);
      if (sim < lowestSim) {
        lowestSim = sim;
        bestB = cand;
      }
    }
    usedIds.add(a.id);
    usedIds.add(bestB.id);
    pairs.push([a, bestB]);
  }

  return pairs;
}

/**
 * Extracts human-readable top positive and negative learned style dimensions
 * so the user can inspect and steer their live taste profile.
 */
export function getTasteInsights(state: RecommenderState): {
  loved: TasteInsight[];
  avoided: TasteInsight[];
} {
  const allKeys = new Set([
    ...Object.keys(state.priorW),
    ...Object.keys(state.b),
    ...Object.keys(state.a),
  ]);

  const insights: TasteInsight[] = [];
  for (const key of allKeys) {
    if (key.startsWith('brand:') || key.startsWith('priceTier:')) continue;
    const score = getPosteriorWeight(state, key);
    const ak = state.a[key] ?? 0;
    const confidence = Math.min(1, (ak + Math.abs(state.priorW[key] ?? 0)) / 2.2);
    if (Math.abs(score) < 0.08) continue;
    insights.push({
      key,
      group: getFeatureGroup(key),
      label: getFeatureLabel(key),
      score,
      confidence,
    });
  }

  const loved = insights
    .filter((i) => i.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, 6);

  const avoided = insights
    .filter((i) => i.score < 0)
    .sort((x, y) => x.score - y.score)
    .slice(0, 4);

  return { loved, avoided };
}

export { buildVectorIndex };
