export type FeatureGroup =
  | 'category'
  | 'silhouette'
  | 'style'
  | 'color'
  | 'fabric'
  | 'occasion'
  | 'priceTier'
  | 'season'
  | 'brand';

export interface CatalogItem {
  id: string;
  title: string;
  brand: string;
  handle: string;
  priceInr: number;
  compareAtPriceInr?: number;
  currency: 'INR';
  imageUrl: string;
  altImageUrl?: string;
  listingUrl: string;
  sourceDomain: string;
  productType: string;
  tags: string[];
  description: string;
  sizes: string[];
  fetchedAt: string;
}

export interface CatalogFile {
  fetchedAt: string;
  currency: 'INR';
  count: number;
  brands: string[];
  items: CatalogItem[];
}

export interface FeatureDef {
  key: string;
  group: FeatureGroup;
  label: string;
}

/**
 * Sparse L2-normalized feature representation of a garment.
 * Typical garment activates ~8–18 entries out of ~100 dimensions.
 */
export interface SparseItemVector {
  itemId: string;
  entries: Array<{ key: string; weight: number }>;
  rawKeys: Set<string>;
  primaryCategory: string;
  primaryColor: string;
  primaryStyle: string;
  brandKey: string;
}

export type SwipeAction = 'like' | 'superlike' | 'pass' | 'click';

export interface SwipeEvent {
  id: string;
  itemId: string;
  action: SwipeAction;
  timestamp: number;
  reward: number;
}

export interface OnboardingProfile {
  completed: boolean;
  occasions: string[];      // feature keys e.g. 'occasion:office'
  styles: string[];         // feature keys e.g. 'style:minimalist'
  categories: string[];     // feature keys e.g. 'category:dress'
  colors: string[];         // feature keys e.g. 'color:neutral'
  fabrics: string[];        // feature keys e.g. 'fabric:linen'
  vetoes: string[];         // feature keys to strongly suppress / hide
  budgetMinInr: number;
  budgetMaxInr: number;
  comparisons: Array<{
    winnerId: string;
    loserId: string;
    timestamp: number;
  }>;
}

export interface RecommenderState {
  version: 1;
  onboarding: OnboardingProfile;
  /** Prior weight vector derived from onboarding choices & pairwise picks */
  priorW: Record<string, number>;
  /** Exponentially decayed reward-weighted feature accumulator */
  b: Record<string, number>;
  /** Exponentially decayed diagonal precision accumulator (sum of x^2) */
  a: Record<string, number>;
  /** Ordered log of swipe/click events (enables clean Undo & replay) */
  events: SwipeEvent[];
  /** Explicit manual nudges applied in Taste Profile (preserved across onboarding retunes) */
  manualNudges?: Record<string, number>;
  /** Item IDs already decided via left/right/super swipe */
  seenIds: string[];
  /** Item IDs saved (right swipe or superlike) */
  savedIds: string[];
  /** Item IDs super-liked */
  superLikedIds: string[];
  /** Item IDs clicked through to real listing */
  clickedIds: string[];
  /** Recent shown order for MMR diversity & streak limits */
  recentIds: string[];
}

export interface RankedItem {
  item: CatalogItem;
  vector: SparseItemVector;
  totalScore: number;
  affinityScore: number;
  explorationScore: number;
  diversityPenalty: number;
  matchPercent: number;
  reasons: string[];
  isSerendipity: boolean;
}

export interface TasteInsight {
  key: string;
  group: FeatureGroup;
  label: string;
  score: number;
  confidence: number;
}

export interface ActiveFilters {
  category: string | null;   // feature key or null for all
  /**
   * undefined = follow onboarding budget softly;
   * null = user explicitly selected "Any price" (ignore onboarding budget penalty);
   * number = hard max INR filter
   */
  maxPriceInr?: number | null;
  searchQuery: string;
}
