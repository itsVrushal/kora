import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  ExternalLink,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { FILTER_CATEGORIES, formatInr } from '../engine/features.ts';
import type { ActiveFilters, RankedItem, SwipeAction } from '../engine/types.ts';

interface SwipeDeckProps {
  deck: RankedItem[];
  filters: ActiveFilters;
  totalSwiped: number;
  canUndo: boolean;
  lastUpdateLabel: string | null;
  onSwipe: (itemId: string, action: Exclude<SwipeAction, 'click'>) => void;
  onUndo: () => void;
  onVisitListing: (itemId: string) => void;
  onFilterChange: (next: ActiveFilters) => void;
  onResetSeen: () => void;
  onOpenSaved: () => void;
}

const SWIPE_THRESHOLD = 72;
const FLICK_MIN_DISTANCE = 28;
const FLICK_VELOCITY_THRESHOLD = 0.35; // px/ms
const EXIT_DURATION_MS = 480;

interface LeavingCard {
  item: RankedItem;
  action: 'like' | 'pass' | 'superlike';
  startX: number;
  startY: number;
  key: string;
}

export function SwipeDeck({
  deck,
  filters,
  totalSwiped,
  canUndo,
  lastUpdateLabel,
  onSwipe,
  onUndo,
  onVisitListing,
  onFilterChange,
  onResetSeen,
  onOpenSaved,
}: SwipeDeckProps) {
  const top = deck[0];
  const hasMoreBehind = deck.length > 1;

  const [drag, setDrag] = useState({ x: 0, y: 0, active: false });
  const [leaving, setLeaving] = useState<LeavingCard | null>(null);
  const [showAltImage, setShowAltImage] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [showBudgetBar, setShowBudgetBar] = useState(false);

  const startRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const axisRef = useRef<'x' | 'y' | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;

  const cancelPendingSwipe = useCallback(() => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setLeaving(null);
  }, []);

  // Reset per-card UI states whenever top item changes
  useEffect(() => {
    setShowAltImage(false);
    setDrag({ x: 0, y: 0, active: false });
  }, [top?.item.id]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
    };
  }, []);

  const triggerSwipe = useCallback(
    (action: 'like' | 'pass' | 'superlike') => {
      if (!top) return;
      const currentDrag = dragRef.current;
      const snapshot: LeavingCard = {
        item: top,
        action,
        startX: currentDrag.x,
        startY: currentDrag.y,
        key: `${top.item.id}-${Date.now()}`,
      };

      // Clear active drag immediately so no transition:none interferes
      startRef.current = null;
      setDrag({ x: 0, y: 0, active: false });

      // Put old card on its own exiting ghost layer AND immediately promote next card
      // so old card glides+fades out while new card gently fades in underneath!
      setLeaving(snapshot);
      onSwipe(top.item.id, action);

      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(() => {
        timeoutRef.current = null;
        setLeaving((curr) => (curr?.key === snapshot.key ? null : curr));
      }, EXIT_DURATION_MS + 60);
    },
    [top, onSwipe],
  );

  const handleUndoClick = useCallback(() => {
    cancelPendingSwipe();
    onUndo();
  }, [cancelPendingSwipe, onUndo]);

  const handleFilterChange = useCallback(
    (nextFilters: ActiveFilters) => {
      cancelPendingSwipe();
      onFilterChange(nextFilters);
    },
    [cancelPendingSwipe, onFilterChange],
  );

  // Refs keep keydown listener stable (never churns on drag frames)
  const triggerSwipeRef = useRef(triggerSwipe);
  const handleUndoRef = useRef(handleUndoClick);
  const canUndoRef = useRef(canUndo);
  const hasTopRef = useRef(Boolean(top));
  triggerSwipeRef.current = triggerSwipe;
  handleUndoRef.current = handleUndoClick;
  canUndoRef.current = canUndo;
  hasTopRef.current = Boolean(top);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (e.key === 'ArrowRight' || key === 'l') {
        e.preventDefault();
        triggerSwipeRef.current('like');
      } else if (e.key === 'ArrowLeft' || key === 'h') {
        e.preventDefault();
        triggerSwipeRef.current('pass');
      } else if (e.key === 'ArrowUp' || key === 's') {
        e.preventDefault();
        triggerSwipeRef.current('superlike');
      } else if (key === 'z' && canUndoRef.current) {
        e.preventDefault();
        handleUndoRef.current();
      } else if (key === 'i' && hasTopRef.current) {
        e.preventDefault();
        setDetailsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!top) return;
    // Let clicks on internal links/buttons behave natively
    if ((e.target as HTMLElement).closest('button, a')) return;
    startRef.current = { x: e.clientX, y: e.clientY, t: performance.now() };
    axisRef.current = null;
    // Do NOT capture pointer yet — allow native vertical scroll until horizontal intent is confirmed
    setDrag({ x: 0, y: 0, active: false });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startRef.current) return;
    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;

    // Lock gesture axis after 8px of movement so vertical swipes ALWAYS scroll the page naturally
    if (!axisRef.current) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        // Vertical gesture — yield completely to browser scroll
        startRef.current = null;
        axisRef.current = 'y';
        setDrag({ x: 0, y: 0, active: false });
        return;
      }
      axisRef.current = 'x';
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if browser already revoked pointer capture
      }
    }

    if (axisRef.current !== 'x') return;
    setDrag({ x: dx, y: dy * 0.14, active: true });
  };

  const handlePointerUp = () => {
    const lockedAxis = axisRef.current;
    axisRef.current = null;
    if (lockedAxis !== 'x' || !dragRef.current.active) {
      startRef.current = null;
      return;
    }

    const dx = dragRef.current.x;
    const dt = startRef.current ? Math.max(16, performance.now() - startRef.current.t) : 500;
    const vx = dx / dt;
    startRef.current = null;

    const flickRight = dx > FLICK_MIN_DISTANCE && vx > FLICK_VELOCITY_THRESHOLD;
    const flickLeft = dx < -FLICK_MIN_DISTANCE && vx < -FLICK_VELOCITY_THRESHOLD;

    if (dx > SWIPE_THRESHOLD || flickRight) {
      triggerSwipe('like');
    } else if (dx < -SWIPE_THRESHOLD || flickLeft) {
      triggerSwipe('pass');
    } else {
      setDrag({ x: 0, y: 0, active: false });
    }
  };

  // Normalized 0..1 drag progress used to promote the backing card smoothly
  const dragProgress = Math.min(1, Math.abs(drag.x) / 150);

  const nextScale = 0.968 + dragProgress * 0.032;
  const nextOffsetY = 12 * (1 - dragProgress);
  const nextOpacity = 0.58 + dragProgress * 0.42;

  const likeOpacity = Math.min(1, Math.max(0, (drag.x - 16) / 80));
  const passOpacity = Math.min(1, Math.max(0, (-drag.x - 16) / 80));
  const superOpacity = 0;

  const cardTransform = `translate3d(${drag.x}px, ${drag.y}px, 0) rotate(${drag.x * 0.024}deg)`;
  const activeOpacity = Math.max(0.78, 1 - dragProgress * 0.14);

  const activeImage =
    top && showAltImage && top.item.altImageUrl ? top.item.altImageUrl : top?.item.imageUrl;

  return (
    <main className="container discover">
      <div className="discover-toolbar">
        <div className="filter-rail" role="tablist" aria-label="Filter by category">
          {FILTER_CATEGORIES.map((cat) => (
            <button
              key={cat.label}
              type="button"
              role="tab"
              aria-selected={filters.category === cat.key}
              className="filter-tab"
              onClick={() => handleFilterChange({ ...filters, category: cat.key })}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="toolbar-meta">
          <button
            type="button"
            className="btn-quiet filter-toggle"
            aria-expanded={showBudgetBar}
            onClick={() => setShowBudgetBar((v) => !v)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>
              {typeof filters.maxPriceInr === 'number'
                ? `Under ${formatInr(filters.maxPriceInr)}`
                : filters.maxPriceInr === null
                  ? 'Any price'
                  : 'Refine'}
            </span>
          </button>
          <span className="swipe-tally" role="status" aria-live="polite">
            {totalSwiped} swiped
          </span>
        </div>
      </div>

      {showBudgetBar ? (
        <div className="budget-drawer">
          <label className="search-field">
            <span className="sr-only">Search listings</span>
            <input
              type="search"
              placeholder="Search fabric, colour, or brand"
              value={filters.searchQuery}
              onChange={(e) => handleFilterChange({ ...filters, searchQuery: e.target.value })}
            />
          </label>
          <div className="chip-row">
            {[null, 1500, 2500, 4000, 8000].map((cap) => (
              <button
                key={String(cap)}
                type="button"
                className="chip"
                aria-pressed={filters.maxPriceInr === cap}
                onClick={() => handleFilterChange({ ...filters, maxPriceInr: cap })}
              >
                {cap === null ? 'Any price' : `Under ${formatInr(cap)}`}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {lastUpdateLabel ? (
        <p className="live-feedback" role="status" aria-live="polite">
          {lastUpdateLabel}
        </p>
      ) : (
        <div className="live-feedback-spacer" aria-hidden="true" />
      )}

      {!top ? (
        <section className="stock empty-state" aria-live="polite">
          <h1 className="section-title">No more listings in this view</h1>
          <p>
            {filters.category || typeof filters.maxPriceInr === 'number' || filters.searchQuery
              ? 'Clear your active filters to keep browsing real listings tailored to your taste.'
              : 'You have reviewed every garment in the current catalog. Reset your history to browse again or revisit your saved wardrobe.'}
          </p>
          <div className="empty-state__actions">
            {filters.category || typeof filters.maxPriceInr === 'number' || filters.searchQuery ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  handleFilterChange({ category: null, maxPriceInr: undefined, searchQuery: '' })
                }
              >
                Clear filters
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={onOpenSaved}>
                Open saved listings
              </button>
            )}
            <button type="button" className="btn-link" onClick={onResetSeen}>
              Reset seen deck
            </button>
          </div>
        </section>
      ) : (
        <div className="deck-stage">
          <div className="deck-column">
            <div className="card-stack">
              {hasMoreBehind ? (
                <div
                  className={`stock swipe-card swipe-card--backing ${drag.active ? 'is-dragging' : ''}`}
                  style={{
                    transform: `translate3d(0, ${nextOffsetY}px, 0) scale(${nextScale})`,
                    opacity: nextOpacity,
                  }}
                  aria-hidden="true"
                />
              ) : null}

              <div
                key={top.item.id}
                className={`stock swipe-card swipe-card--active ${drag.active ? 'is-dragging' : ''} ${leaving ? 'is-entering' : ''}`}
                style={{
                  transform: cardTransform,
                  opacity: activeOpacity,
                }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
              >
                <div className="swipe-card__media">
                  <img
                    src={activeImage}
                    alt={top.item.title}
                    width={460}
                    height={600}
                    draggable={false}
                  />

                  <span className="swipe-stamp swipe-stamp--like" style={{ opacity: likeOpacity }}>
                    Save
                  </span>
                  <span className="swipe-stamp swipe-stamp--pass" style={{ opacity: passOpacity }}>
                    Pass
                  </span>
                  <span className="swipe-stamp swipe-stamp--super" style={{ opacity: superOpacity }}>
                    Keep close
                  </span>

                  {top.item.altImageUrl ? (
                    <button
                      type="button"
                      className="alt-photo-toggle"
                      onClick={() => setShowAltImage((v) => !v)}
                      aria-label={showAltImage ? 'Show primary photo' : 'Show alternate photo'}
                    >
                      {showAltImage ? 'Photo 2 / 2' : 'Photo 1 / 2'}
                    </button>
                  ) : null}
                </div>

                <div className="swipe-card__body">
                  <div className="swipe-card__row">
                    <span className="swipe-card__brand">{top.item.brand}</span>
                    <span className="swipe-card__match" title="Live linear model match score">
                      {top.matchPercent}% match
                    </span>
                  </div>

                  <h1 className="swipe-card__title">{top.item.title}</h1>

                  <div className="swipe-card__row swipe-card__price-row">
                    <span className="swipe-card__price">{formatInr(top.item.priceInr)}</span>
                    {top.item.compareAtPriceInr ? (
                      <span className="swipe-card__compare">
                        {formatInr(top.item.compareAtPriceInr)}
                      </span>
                    ) : null}
                  </div>

                  <p className="swipe-card__reasons">
                    {top.reasons.join(', ')}
                  </p>
                </div>
              </div>

              {leaving ? (
                <div
                  key={leaving.key}
                  className={`stock swipe-card swipe-card--leaving swipe-card--leaving-${leaving.action}`}
                  style={
                    {
                      '--leave-from-x': `${leaving.startX}px`,
                      '--leave-from-y': `${leaving.startY}px`,
                      '--leave-from-rot': `${leaving.startX * 0.024}deg`,
                    } as React.CSSProperties
                  }
                  aria-hidden="true"
                >
                  <div className="swipe-card__media">
                    <img src={leaving.item.item.imageUrl} alt="" width={460} height={600} />
                    <span
                      className={`swipe-stamp swipe-stamp--${leaving.action === 'like' ? 'like' : leaving.action === 'pass' ? 'pass' : 'super'} is-visible`}
                    >
                      {leaving.action === 'like'
                        ? 'Save'
                        : leaving.action === 'pass'
                          ? 'Pass'
                          : 'Keep close'}
                    </span>
                  </div>
                  <div className="swipe-card__body">
                    <div className="swipe-card__row">
                      <span className="swipe-card__brand">{leaving.item.item.brand}</span>
                      <span className="swipe-card__match">{leaving.item.matchPercent}% match</span>
                    </div>
                    <p className="swipe-card__title">{leaving.item.item.title}</p>
                    <div className="swipe-card__row swipe-card__price-row">
                      <span className="swipe-card__price">{formatInr(leaving.item.item.priceInr)}</span>
                    </div>
                    <p className="swipe-card__reasons">{leaving.item.reasons.join(', ')}</p>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="deck-controls" aria-label="Swipe actions">
              <button
                type="button"
                className="ctrl-btn ctrl-btn--small"
                onClick={handleUndoClick}
                disabled={!canUndo}
                aria-label="Undo last swipe (Z)"
                title="Undo (Z)"
              >
                <RotateCcw size={18} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="ctrl-btn ctrl-btn--pass"
                onClick={() => triggerSwipe('pass')}
                aria-label="Pass on this listing (Left arrow)"
                title="Pass (Left arrow)"
              >
                <X size={24} aria-hidden="true" />
                <span>Pass</span>
              </button>

              <button
                type="button"
                className="ctrl-btn ctrl-btn--small"
                onClick={() => triggerSwipe('superlike')}
                aria-label="Super save this listing (Up arrow)"
                title="Super save (Up arrow)"
              >
                <Sparkles size={18} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="ctrl-btn ctrl-btn--like"
                onClick={() => triggerSwipe('like')}
                aria-label="Save this listing (Right arrow)"
                title="Save (Right arrow)"
              >
                <Bookmark size={21} aria-hidden="true" />
                <span>Save</span>
              </button>
            </div>

            <p className="keyboard-hint">
              Drag the card, or use left and right arrow keys. Press Z to undo.
            </p>
            <div className="mobile-card-actions">
              <a
                href={top.item.listingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-link"
                onClick={() => onVisitListing(top.item.id)}
              >
                <span>Visit on {top.item.sourceDomain}</span>
                <ExternalLink size={14} aria-hidden="true" />
              </a>
              <button
                type="button"
                className="btn-quiet"
                onClick={() => setDetailsOpen(true)}
              >
                Piece notes
              </button>
            </div>
          </div>

          <aside className="listing-inspector" aria-label="Current listing details">
            <div className="listing-inspector__section ruled">
              <div>
                <h2 className="inspector-label">About this piece</h2>
                <p className="inspector-desc">
                  {top.item.description
                    ? top.item.description.slice(0, 260) + (top.item.description.length > 260 ? '…' : '')
                    : `${top.item.productType || 'Women’s garment'} from ${top.item.brand}, listed directly in INR.`}
                </p>
              </div>

              {top.item.sizes.length > 0 ? (
                <div>
                  <h2 className="inspector-label">Available sizes</h2>
                  <p className="inspector-sizes">{top.item.sizes.join('  ')}</p>
                </div>
              ) : null}

              <div>
                <h2 className="inspector-label">Why it sits here</h2>
                <p className="inspector-desc">
                  Affinity {top.affinityScore.toFixed(2)}, exploration bonus {top.explorationScore.toFixed(2)}
                  {top.isSerendipity ? ', placed to widen your range.' : '.'}
                </p>
              </div>

              <div className="inspector-actions">
                <a
                  href={top.item.listingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary inspector-link"
                  onClick={() => onVisitListing(top.item.id)}
                >
                  <span>Visit listing on {top.item.sourceDomain}</span>
                  <ExternalLink size={16} aria-hidden="true" />
                </a>
                <button
                  type="button"
                  className="btn-quiet mobile-details-btn"
                  onClick={() => setDetailsOpen((v) => !v)}
                >
                  {detailsOpen ? 'Hide notes' : 'Show notes'}
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {detailsOpen && top ? (
        <div className="detail-modal-backdrop" onClick={() => setDetailsOpen(false)}>
          <div
            className="stock detail-modal"
            role="dialog"
            aria-modal="true"
            aria-label={top.item.title}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="detail-modal__head">
              <h2>{top.item.title}</h2>
              <button type="button" className="btn-quiet" onClick={() => setDetailsOpen(false)} aria-label="Close details">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <p className="detail-modal__brand">
              {top.item.brand}, {formatInr(top.item.priceInr)}
            </p>
            <p>{top.item.description || 'Direct storefront listing in INR.'}</p>
            {top.item.sizes.length > 0 ? (
              <p className="inspector-sizes">Sizes: {top.item.sizes.join('  ')}</p>
            ) : null}
            <a
              href={top.item.listingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary inspector-link"
              onClick={() => onVisitListing(top.item.id)}
            >
              <span>Visit real listing</span>
              <ExternalLink size={16} aria-hidden="true" />
            </a>
          </div>
        </div>
      ) : null}
    </main>
  );
}
