import assert from 'node:assert/strict';
import test from 'node:test';
import type { CatalogItem } from '../types.ts';
import {
  applyOnboarding,
  buildVectorIndex,
  createDefaultOnboarding,
  createInitialState,
  getPosteriorWeight,
  getTasteInsights,
  nudgeTasteFeature,
  rankDeck,
  recordInteraction,
  selectOnboardingPairs,
  undoLastSwipe,
} from '../recommender.ts';

function makeItem(overrides: Partial<CatalogItem> & { id: string; title: string }): CatalogItem {
  return {
    brand: 'Test House',
    handle: overrides.id,
    priceInr: 2400,
    currency: 'INR',
    imageUrl: `https://example.com/${overrides.id}.jpg`,
    listingUrl: `https://example.com/products/${overrides.id}`,
    sourceDomain: 'example.com',
    productType: '',
    tags: [],
    description: '',
    sizes: ['S', 'M', 'L'],
    fetchedAt: '2026-12-29T00:00:00.000Z',
    ...overrides,
  };
}

const SAMPLE_CATALOG: CatalogItem[] = [
  makeItem({ id: 'd1', brand: 'House A', title: 'Ivory Linen Midi Dress', tags: ['minimalist', 'linen', 'summer', 'brunch'] }),
  makeItem({ id: 'd2', brand: 'House B', title: 'Cream Cotton Minimalist Midi Dress', tags: ['minimalist', 'cotton', 'relaxed'] }),
  makeItem({ id: 'd3', brand: 'House C', title: 'Sand Linen A-Line Dress', tags: ['minimalist', 'linen', 'daywear'] }),
  makeItem({ id: 'k1', brand: 'House D', title: 'Festive Red Zari Silk Anarkali Kurta', priceInr: 6800, tags: ['festive', 'ethnic', 'wedding'] }),
  makeItem({ id: 'k2', brand: 'House E', title: 'Emerald Embroidered Festive Kurta Set', priceInr: 5500, tags: ['festive', 'ethnic', 'traditional'] }),
  makeItem({ id: 'j1', brand: 'House F', title: 'Distressed Baggy Cargo Denim Jeans', priceInr: 1800, tags: ['streetwear', 'cargo', 'baggy'] }),
  makeItem({ id: 'b1', brand: 'House G', title: 'Black Tailored Wool Blazer', priceInr: 4200, tags: ['workwear', 'office', 'formal'] }),
  makeItem({ id: 'm1', brand: 'House H', title: 'Neon Pink Fitted Bodycon Mini Dress', priceInr: 1400, tags: ['party', 'bodycon', 'mini', 'neon'] }),
  makeItem({ id: 's1', brand: 'House I', title: 'Blush Handloom Mulmul Saree', priceInr: 3600, tags: ['handloom', 'artisan', 'pastel'] }),
];

test('onboarding prior pushes matching minimalist linen dresses above ethnic & streetwear', () => {
  const index = buildVectorIndex(SAMPLE_CATALOG);
  const onboarding = {
    ...createDefaultOnboarding(),
    styles: ['style:minimalist'],
    colors: ['color:neutral'],
    fabrics: ['fabric:linen'],
    vetoes: ['silhouette:mini', 'silhouette:fitted'],
    budgetMaxInr: 5000,
  };

  const state = applyOnboarding(createInitialState(), onboarding, index);
  const ranked = rankDeck(SAMPLE_CATALOG, state, index, { limit: 9 });

  assert.equal(ranked[0].item.id, 'd1');
  const bodyconIdx = ranked.findIndex((r) => r.item.id === 'm1');
  assert.ok(bodyconIdx >= ranked.length - 2, 'vetoed bodycon mini should sink to the bottom');
});

test('pairwise comparisons nudge feature weights toward winner over loser', () => {
  const index = buildVectorIndex(SAMPLE_CATALOG);
  const onboarding = {
    ...createDefaultOnboarding(),
    comparisons: [{ winnerId: 'b1', loserId: 'j1', timestamp: Date.now() }],
  };
  const state = applyOnboarding(createInitialState(), onboarding, index);

  assert.ok(getPosteriorWeight(state, 'style:workwear') > 0);
  assert.ok(getPosteriorWeight(state, 'style:streetwear') < 0);
});

test('real-time right and left swipes immediately shift deck rankings', () => {
  const index = buildVectorIndex(SAMPLE_CATALOG);
  let state = createInitialState();

  // Swipe right on festive kurta k1, left on minimalist linen d1
  state = recordInteraction(state, 'k1', 'like', index);
  state = recordInteraction(state, 'd1', 'pass', index);

  const ranked = rankDeck(SAMPLE_CATALOG, state, index, { limit: 7 });
  const k2Rank = ranked.findIndex((r) => r.item.id === 'k2');
  const d2Rank = ranked.findIndex((r) => r.item.id === 'd2');

  assert.ok(k2Rank < d2Rank, `Expected k2 (rank ${k2Rank}) above d2 (rank ${d2Rank}) after liking festive kurta`);
  assert.ok(state.savedIds.includes('k1'));
  assert.ok(!state.savedIds.includes('d1'));
});

test('undoLastSwipe restores exact posterior weights and removes item from seen/saved', () => {
  const index = buildVectorIndex(SAMPLE_CATALOG);
  const base = createInitialState();
  const afterLike = recordInteraction(base, 'd1', 'like', index);

  assert.ok(getPosteriorWeight(afterLike, 'fabric:linen') > 0);
  assert.equal(afterLike.savedIds.length, 1);

  const { nextState, undoneItemId } = undoLastSwipe(afterLike, index);
  assert.equal(undoneItemId, 'd1');
  assert.equal(nextState.savedIds.length, 0);
  assert.equal(nextState.seenIds.length, 0);
  assert.equal(getPosteriorWeight(nextState, 'fabric:linen'), 0);
});

test('taste insights surface top loved and avoided dimensions cleanly', () => {
  const index = buildVectorIndex(SAMPLE_CATALOG);
  let state = createInitialState();
  state = recordInteraction(state, 'd1', 'like', index);
  state = recordInteraction(state, 'd3', 'like', index);
  state = recordInteraction(state, 'm1', 'pass', index);

  const { loved, avoided } = getTasteInsights(state);
  assert.ok(loved.length > 0);
  assert.ok(avoided.length > 0);
  assert.ok(loved.some((i) => i.key === 'fabric:linen' || i.key === 'style:minimalist'));
});

test('selectOnboardingPairs returns diverse pairs across distinct brands', () => {
  const index = buildVectorIndex(SAMPLE_CATALOG);
  const pairs = selectOnboardingPairs(SAMPLE_CATALOG, index, 3);
  assert.equal(pairs.length, 3);
  for (const [a, b] of pairs) {
    assert.notEqual(a.id, b.id);
    assert.notEqual(a.brand, b.brand);
  }
});

test('explainability reasons are populated without any LLM', () => {
  const index = buildVectorIndex(SAMPLE_CATALOG);
  const state = recordInteraction(createInitialState(), 'd1', 'like', index);
  const ranked = rankDeck(SAMPLE_CATALOG, state, index, { limit: 3 });
  assert.ok(ranked[0].reasons.length >= 1);
  assert.ok(ranked[0].matchPercent >= 48 && ranked[0].matchPercent <= 98);
});

test('resetting a vetoed feature removes it from onboarding.vetoes and clears penalty', () => {
  const index = buildVectorIndex(SAMPLE_CATALOG);
  const onboarding = {
    ...createDefaultOnboarding(),
    vetoes: ['silhouette:fitted'],
  };
  let state = applyOnboarding(createInitialState(), onboarding, index);
  const beforeReset = rankDeck(SAMPLE_CATALOG, state, index, { limit: 9 });
  const m1Before = beforeReset.find((r) => r.item.id === 'm1')!;

  state = nudgeTasteFeature(state, 'silhouette:fitted', 'reset');
  assert.ok(!state.onboarding.vetoes.includes('silhouette:fitted'));

  const afterReset = rankDeck(SAMPLE_CATALOG, state, index, { limit: 9 });
  const m1After = afterReset.find((r) => r.item.id === 'm1')!;
  assert.ok(m1After.affinityScore > m1Before.affinityScore + 2.0, 'veto penalty should be completely removed after reset');
});

test('manual nudges survive onboarding retunes', () => {
  const index = buildVectorIndex(SAMPLE_CATALOG);
  let state = applyOnboarding(createInitialState(), createDefaultOnboarding(), index);
  state = nudgeTasteFeature(state, 'fabric:silk', 0.9);
  state = applyOnboarding(state, { ...createDefaultOnboarding(), styles: ['style:minimalist'] }, index);
  assert.ok((state.priorW['fabric:silk'] ?? 0) >= 0.89);
  assert.ok((state.priorW['style:minimalist'] ?? 0) > 0);
});

test('selectOnboardingPairs respects budget and excludes hero items', () => {
  const index = buildVectorIndex(SAMPLE_CATALOG);
  const pairs = selectOnboardingPairs(SAMPLE_CATALOG, index, 2, {
    budgetMaxInr: 4000,
    excludeIds: ['d1', 'k1'],
  });
  for (const [a, b] of pairs) {
    assert.ok(!['d1', 'k1'].includes(a.id) && !['d1', 'k1'].includes(b.id));
    assert.ok(a.priceInr <= 4000 && b.priceInr <= 4000);
  }
});

test('explicit Any price filter (null) disables onboarding budget penalty', () => {
  const index = buildVectorIndex(SAMPLE_CATALOG);
  const state = applyOnboarding(
    createInitialState(),
    { ...createDefaultOnboarding(), budgetMaxInr: 2000 },
    index,
  );
  const softBudget = rankDeck(SAMPLE_CATALOG, state, index, {
    limit: 9,
    filters: { category: null, maxPriceInr: undefined, searchQuery: '' },
  });
  const anyPrice = rankDeck(SAMPLE_CATALOG, state, index, {
    limit: 9,
    filters: { category: null, maxPriceInr: null, searchQuery: '' },
  });

  const k1Soft = softBudget.find((r) => r.item.id === 'k1')!;
  const k1Any = anyPrice.find((r) => r.item.id === 'k1')!;
  assert.ok(k1Any.affinityScore > k1Soft.affinityScore + 1.0, 'Any price should remove onboarding budget penalty');
});
