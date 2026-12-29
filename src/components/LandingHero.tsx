import type { CatalogItem } from '../engine/types.ts';
import { formatInr } from '../engine/features.ts';

interface LandingHeroProps {
  featuredItems: CatalogItem[];
  catalogCount: number;
  brandCount: number;
  hasProgress: boolean;
  onStartOnboarding: () => void;
  onSkipToDiscover: () => void;
}

export function LandingHero({
  featuredItems,
  catalogCount,
  brandCount,
  hasProgress,
  onStartOnboarding,
  onSkipToDiscover,
}: LandingHeroProps) {
  const lead = featuredItems[0];
  const secondary = featuredItems[1];

  return (
    <main className="hero-stage">
      <div className="container hero-stage__grid">
        <div className="hero-stage__copy">
          <h1 className="hero-title">Clothing picks shaped by every swipe.</h1>
          <p className="lead hero-lead">
            Answer a few visual prompts, swipe real Indian women&apos;s listings, and save pieces directly from the store.
          </p>

          <div className="hero-actions">
            <button type="button" className="btn btn-primary" onClick={onStartOnboarding}>
              {hasProgress ? 'Retune your taste' : 'Start taste profile'}
            </button>
            <button type="button" className="btn-link" onClick={onSkipToDiscover}>
              {hasProgress ? 'Continue swiping' : 'Browse the feed'}
            </button>
          </div>

          <dl className="hero-facts">
            <div>
              <dt>Live catalog</dt>
              <dd>{catalogCount} listings</dd>
            </div>
            <div>
              <dt>Indian labels</dt>
              <dd>{brandCount} brands</dd>
            </div>
            <div>
              <dt>Ranking</dt>
              <dd>Live linear</dd>
            </div>
          </dl>
        </div>

        <div className="hero-stage__visual" aria-label="Preview of real women's clothing listings">
          {lead ? (
            <figure className="stock hero-print hero-print--lead">
              <div className="hero-print__frame">
                <img
                  src={lead.imageUrl}
                  alt={lead.title}
                  width={480}
                  height={640}
                  loading="eager"
                />
              </div>
              <figcaption className="wall-label">
                <span className="wall-label__name">{lead.brand}</span>
                <span className="wall-label__meta">{formatInr(lead.priceInr)}</span>
              </figcaption>
            </figure>
          ) : null}

          {secondary ? (
            <figure className="stock hero-print hero-print--accent">
              <div className="hero-print__frame">
                <img
                  src={secondary.imageUrl}
                  alt={secondary.title}
                  width={320}
                  height={420}
                  loading="eager"
                />
              </div>
              <figcaption className="wall-label">
                <span className="wall-label__name">{secondary.brand}</span>
                <span className="wall-label__meta">{formatInr(secondary.priceInr)}</span>
              </figcaption>
            </figure>
          ) : null}
        </div>
      </div>

      <section className="container method-strip" aria-labelledby="how-it-works-heading">
        <div className="method-strip__head">
          <h2 id="how-it-works-heading" className="section-title">How Kora learns your eye</h2>
          <p className="method-strip__sub">
            No language model or black box. Every preference updates weighted fashion attributes in under a millisecond.
          </p>
        </div>

        <ol className="method-list ruled">
          <li>
            <h3 className="item-title">Pairwise calibration</h3>
            <p>Pick between garments side by side so the model separates silhouette, fabric, and palette right away.</p>
          </li>
          <li>
            <h3 className="item-title">Live swipe learning</h3>
            <p>Right swipes save listings and raise matching weights. Left swipes soften them without narrowing too fast.</p>
          </li>
          <li>
            <h3 className="item-title">Direct store links</h3>
            <p>Every piece comes from an Indian storefront listing in INR. Open any saved item on the original site.</p>
          </li>
        </ol>
      </section>
    </main>
  );
}
