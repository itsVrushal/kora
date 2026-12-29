import { useEffect, useMemo, useRef, useState } from 'react';
import catalogJson from './data/catalog.json';
import { AuthModal } from './components/AuthModal.tsx';
import { Header, type AppView } from './components/Header.tsx';
import { LandingHero } from './components/LandingHero.tsx';
import { OnboardingFlow } from './components/OnboardingFlow.tsx';
import { SavedWardrobe } from './components/SavedWardrobe.tsx';
import { SwipeDeck } from './components/SwipeDeck.tsx';
import { TasteProfile } from './components/TasteProfile.tsx';
import { getFeatureLabel } from './engine/features.ts';
import {
  applyOnboarding,
  buildVectorIndex,
  createInitialState,
  nudgeTasteFeature,
  rankDeck,
  recordInteraction,
  removeSavedItem,
  undoLastSwipe,
} from './engine/recommender.ts';
import type {
  ActiveFilters,
  CatalogFile,
  CatalogItem,
  OnboardingProfile,
  RecommenderState,
  SwipeAction,
} from './engine/types.ts';
import {
  fetchCurrentSession,
  logoutAccount,
  resetAccountState,
  syncAccountState,
  type AuthUser,
} from './lib/api.ts';
import {
  clearRecommenderState,
  getCachedOwnerUserId,
  loadRecommenderState,
  saveRecommenderState,
} from './lib/storage.ts';

const catalog = catalogJson as CatalogFile;
const allItems: CatalogItem[] = catalog.items;

export default function App() {
  const vectorIndex = useMemo(() => buildVectorIndex(allItems), []);
  const itemById = useMemo(
    () => new Map<string, CatalogItem>(allItems.map((i) => [i.id, i])),
    [],
  );

  const [state, setState] = useState<RecommenderState>(() => loadRecommenderState());
  const [activeView, setActiveView] = useState<AppView>(() =>
    loadRecommenderState().onboarding.completed ? 'discover' : 'landing',
  );
  const [filters, setFilters] = useState<ActiveFilters>({
    category: null,
    maxPriceInr: undefined,
    searchQuery: '',
  });
  const [lastUpdateLabel, setLastUpdateLabel] = useState<string | null>(null);

  // Auth & SQLite cloud sync state
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const skipNextSyncRef = useRef(false);

  // Restore authenticated session via HttpOnly cookie on initial mount
  useEffect(() => {
    let active = true;
    fetchCurrentSession()
      .then((res) => {
        if (!active || !res.user || !res.state) return;
        skipNextSyncRef.current = true;
        setUser(res.user);
        setState(res.state);
        saveRecommenderState(res.state, res.user.id);
        if (res.state.onboarding.completed) {
          setActiveView((curr) => (curr === 'landing' ? 'discover' : curr));
        }
        setSyncStatus('saved');
      })
      .catch(() => {
        // Offline / API server not started — stay seamlessly in guest localStorage mode
      });
    return () => {
      active = false;
    };
  }, []);

  // Persist locally on every update (tagged with owner ID so two accounts never cross-merge),
  // and debounce-sync to SQLite/Postgres when authenticated
  useEffect(() => {
    saveRecommenderState(state, user?.id ?? null);

    if (!user) return;
    if (skipNextSyncRef.current) {
      skipNextSyncRef.current = false;
      return;
    }

    setSyncStatus('saving');
    const t = window.setTimeout(() => {
      syncAccountState(state)
        .then(() => setSyncStatus('saved'))
        .catch(() => setSyncStatus('error'));
    }, 350);

    return () => window.clearTimeout(t);
  }, [state, user]);

  // Always land cleanly at the top when switching between views
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeView]);

  // Clear transient live-update status after a few seconds
  useEffect(() => {
    if (!lastUpdateLabel) return;
    const t = window.setTimeout(() => setLastUpdateLabel(null), 2600);
    return () => window.clearTimeout(t);
  }, [lastUpdateLabel]);

  // Pick two distinct minimalist/editorial pieces for the landing hero showcase
  const featuredItems = useMemo(() => {
    const preferredBrands = ['The Summer House', 'Nicobar', 'Doodlage', 'Shaye', 'Femella'];
    const picks: CatalogItem[] = [];
    for (const b of preferredBrands) {
      const match = allItems.find((i) => i.brand === b && !picks.some((p) => p.id === i.id));
      if (match) picks.push(match);
      if (picks.length === 2) break;
    }
    return picks.length >= 2 ? picks : allItems.slice(0, 2);
  }, []);

  const heroItemIds = useMemo(() => featuredItems.map((i) => i.id), [featuredItems]);

  // Real-time ranked deck recomputes immediately after every swipe, undo, nudge, or filter change
  const deck = useMemo(
    () => rankDeck(allItems, state, vectorIndex, { limit: 24, filters }),
    [state, vectorIndex, filters],
  );

  const savedItems = useMemo(
    () =>
      state.savedIds
        .map((id) => itemById.get(id))
        .filter((i): i is CatalogItem => Boolean(i)),
    [state.savedIds, itemById],
  );

  const totalSwiped = state.events.filter((e) => e.action !== 'click').length;
  const canUndo = totalSwiped > 0;
  const cachedOwner = getCachedOwnerUserId();
  const hasGuestActivity =
    !cachedOwner &&
    (state.onboarding.completed ||
      totalSwiped > 0 ||
      state.savedIds.length > 0 ||
      Object.keys(state.manualNudges ?? {}).length > 0);

  const handleCompleteOnboarding = (profile: OnboardingProfile) => {
    const next = applyOnboarding(state, profile, vectorIndex);
    setState(next);
    setFilters((prev) => ({ ...prev, maxPriceInr: undefined }));
    setActiveView('discover');
    setLastUpdateLabel('Taste profile set. Feed re-ranked.');
  };

  const handleSwipe = (itemId: string, action: Exclude<SwipeAction, 'click'>) => {
    const vec = vectorIndex.get(itemId);
    const next = recordInteraction(state, itemId, action, vectorIndex);
    setState(next);

    const topTrait = vec ? getFeatureLabel(vec.primaryStyle) : 'taste';
    if (action === 'like') {
      setLastUpdateLabel(`Saved. Boosted ${topTrait.toLowerCase()} matches live.`);
    } else if (action === 'superlike') {
      setLastUpdateLabel(`Kept close. Strongly boosted ${topTrait.toLowerCase()} picks.`);
    } else {
      setLastUpdateLabel('Passed. Upcoming picks shifted immediately.');
    }
  };

  const handleUndo = () => {
    const { nextState, undoneItemId } = undoLastSwipe(state, vectorIndex);
    if (!undoneItemId) return;
    setState(nextState);
    setLastUpdateLabel('Last swipe undone and weights restored.');
  };

  const handleVisitListing = (itemId: string) => {
    setState((prev) => recordInteraction(prev, itemId, 'click', vectorIndex));
  };

  const handleRemoveSaved = (itemId: string) => {
    setState((prev) => removeSavedItem(prev, itemId));
  };

  const handleNudge = (featureKey: string, delta: number | 'reset') => {
    setState((prev) => nudgeTasteFeature(prev, featureKey, delta));
    setLastUpdateLabel(
      delta === 'reset'
        ? `Reset weight and any veto for ${getFeatureLabel(featureKey).toLowerCase()}.`
        : `Updated weight for ${getFeatureLabel(featureKey).toLowerCase()}.`,
    );
  };

  const handleResetSeen = () => {
    setState((prev) => ({
      ...prev,
      seenIds: [],
      recentIds: [],
    }));
    setLastUpdateLabel('Seen deck cleared. Your learned weights are kept.');
  };

  const handleResetAll = async () => {
    clearRecommenderState();
    const fresh = createInitialState();
    skipNextSyncRef.current = Boolean(user);
    setState(fresh);
    setFilters({ category: null, maxPriceInr: undefined, searchQuery: '' });

    if (user) {
      try {
        await resetAccountState();
        setSyncStatus('saved');
      } catch {
        setSyncStatus('error');
      }
    }

    setActiveView('onboarding');
    setLastUpdateLabel('Taste data cleared.');
  };

  const handleAuthSuccess = (signedInUser: AuthUser, mergedState: RecommenderState) => {
    skipNextSyncRef.current = true;
    setUser(signedInUser);
    setState(mergedState);
    saveRecommenderState(mergedState, signedInUser.id);
    setSyncStatus('saved');
    setAuthModalOpen(false);
    setLastUpdateLabel(`Signed in as ${signedInUser.displayName}. Data synced.`);
  };

  const handleLogout = async () => {
    try {
      await logoutAccount();
    } catch {
      // Clear local session state regardless
    }
    setUser(null);
    setSyncStatus('idle');
    clearRecommenderState();
    setState(createInitialState());
    setActiveView('landing');
    setLastUpdateLabel('Signed out.');
  };

  return (
    <div className="app-shell">
      <div className="air-backdrop" aria-hidden="true" />

      <Header
        activeView={activeView}
        savedCount={savedItems.length}
        hasCompletedOnboarding={state.onboarding.completed}
        user={user}
        syncStatus={syncStatus}
        onNavigate={setActiveView}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
      />

      {activeView === 'landing' ? (
        <LandingHero
          featuredItems={featuredItems}
          catalogCount={catalog.count}
          brandCount={catalog.brands.length}
          hasProgress={state.onboarding.completed || totalSwiped > 0}
          onStartOnboarding={() => setActiveView('onboarding')}
          onSkipToDiscover={() => setActiveView('discover')}
        />
      ) : null}

      {activeView === 'onboarding' ? (
        <OnboardingFlow
          initialProfile={state.onboarding}
          items={allItems}
          vectorIndex={vectorIndex}
          heroItemIds={heroItemIds}
          onComplete={handleCompleteOnboarding}
          onCancel={() => setActiveView(state.onboarding.completed ? 'discover' : 'landing')}
        />
      ) : null}

      {activeView === 'discover' ? (
        <SwipeDeck
          deck={deck}
          filters={filters}
          totalSwiped={totalSwiped}
          canUndo={canUndo}
          lastUpdateLabel={lastUpdateLabel}
          onSwipe={handleSwipe}
          onUndo={handleUndo}
          onVisitListing={handleVisitListing}
          onFilterChange={setFilters}
          onResetSeen={handleResetSeen}
          onOpenSaved={() => setActiveView('saved')}
        />
      ) : null}

      {activeView === 'saved' ? (
        <SavedWardrobe
          items={savedItems}
          superLikedIds={state.superLikedIds}
          onRemove={handleRemoveSaved}
          onVisitListing={handleVisitListing}
          onBackToDiscover={() => setActiveView('discover')}
        />
      ) : null}

      {activeView === 'taste' ? (
        <TasteProfile
          state={state}
          onNudge={handleNudge}
          onRetune={() => setActiveView('onboarding')}
          onResetAll={handleResetAll}
        />
      ) : null}

      {authModalOpen ? (
        <AuthModal
          guestState={state}
          hasGuestActivity={hasGuestActivity}
          onSuccess={handleAuthSuccess}
          onClose={() => setAuthModalOpen(false)}
        />
      ) : null}

      <footer className="site-footer">
        <div className="container site-footer__inner">
          <p className="footer-note">
            Kora indexes real public listings in INR from independent Indian labels. Prices and availability update at source.
          </p>
          <p className="footer-meta">
            Catalog snapshot {new Date(catalog.fetchedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
          </p>
        </div>
      </footer>
    </div>
  );
}
