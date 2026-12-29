import { useMemo, useState } from 'react';
import { ExternalLink, Trash2 } from 'lucide-react';
import { formatInr } from '../engine/features.ts';
import type { CatalogItem } from '../engine/types.ts';

interface SavedWardrobeProps {
  items: CatalogItem[];
  superLikedIds: string[];
  onRemove: (itemId: string) => void;
  onVisitListing: (itemId: string) => void;
  onBackToDiscover: () => void;
}

type SortMode = 'recent' | 'price-asc' | 'price-desc';

export function SavedWardrobe({
  items,
  superLikedIds,
  onRemove,
  onVisitListing,
  onBackToDiscover,
}: SavedWardrobeProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'super'>('all');
  const [sortMode, setSortMode] = useState<SortMode>('recent');

  const superSet = useMemo(() => new Set(superLikedIds), [superLikedIds]);

  const displayed = useMemo(() => {
    const base =
      filterMode === 'super' ? items.filter((item) => superSet.has(item.id)) : items;
    if (sortMode === 'price-asc') {
      return [...base].sort((a, b) => a.priceInr - b.priceInr);
    }
    if (sortMode === 'price-desc') {
      return [...base].sort((a, b) => b.priceInr - a.priceInr);
    }
    return [...base].reverse();
  }, [items, filterMode, sortMode, superSet]);

  if (items.length === 0) {
    return (
      <main className="container saved-page">
        <section className="stock empty-state">
          <h1 className="section-title">Your saved wardrobe is empty</h1>
          <p>
            Swipe right on pieces you love while browsing. Every saved item stays here with its direct link to the original store.
          </p>
          <div className="empty-state__actions">
            <button type="button" className="btn btn-primary" onClick={onBackToDiscover}>
              Browse recommendations
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="container saved-page">
      <div className="saved-head">
        <div>
          <h1 className="section-title">Saved listings</h1>
          <p className="lead">
            {items.length} {items.length === 1 ? 'piece' : 'pieces'} saved locally. Prices reflect the latest catalog snapshot in INR.
          </p>
        </div>

        <div className="saved-controls">
          <div className="filter-rail" role="tablist" aria-label="Filter saved items">
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'all'}
              className="filter-tab"
              onClick={() => setFilterMode('all')}
            >
              All ({items.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'super'}
              className="filter-tab"
              onClick={() => setFilterMode('super')}
            >
              Kept close ({superLikedIds.length})
            </button>
          </div>

          <label className="sort-select">
            <span className="sr-only">Sort saved listings</span>
            <select value={sortMode} onChange={(e) => setSortMode(e.target.value as SortMode)}>
              <option value="recent">Most recent</option>
              <option value="price-asc">Price low to high</option>
              <option value="price-desc">Price high to low</option>
            </select>
          </label>
        </div>
      </div>

      <div className="saved-grid">
        {displayed.map((item) => (
          <article key={item.id} className="stock saved-card">
            <div className="saved-card__media">
              <img src={item.imageUrl} alt={item.title} width={380} height={500} loading="lazy" />
            </div>

            <div className="saved-card__body">
              <div className="swipe-card__row">
                <span className="swipe-card__brand">{item.brand}</span>
                {superSet.has(item.id) ? (
                  <span className="saved-tag">Kept close</span>
                ) : null}
              </div>

              <h2 className="saved-card__title">{item.title}</h2>

              <div className="swipe-card__row swipe-card__price-row">
                <span className="swipe-card__price">{formatInr(item.priceInr)}</span>
                {item.compareAtPriceInr ? (
                  <span className="swipe-card__compare">{formatInr(item.compareAtPriceInr)}</span>
                ) : null}
              </div>

              <div className="saved-card__actions">
                <a
                  href={item.listingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-link saved-visit-link"
                  onClick={() => onVisitListing(item.id)}
                >
                  <span>Visit listing</span>
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
                <button
                  type="button"
                  className="btn-quiet saved-remove-btn"
                  onClick={() => onRemove(item.id)}
                  aria-label={`Remove ${item.title} from saved`}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  <span>Remove</span>
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}
