import { useEffect, useMemo, useState } from 'react';
import { ONBOARDING_OPTIONS, formatInr } from '../engine/features.ts';
import { selectOnboardingPairs } from '../engine/recommender.ts';
import type { CatalogItem, OnboardingProfile, SparseItemVector } from '../engine/types.ts';

interface OnboardingFlowProps {
  initialProfile: OnboardingProfile;
  items: CatalogItem[];
  vectorIndex: Map<string, SparseItemVector>;
  heroItemIds: string[];
  onComplete: (profile: OnboardingProfile) => void;
  onCancel: () => void;
}

function toggleKey(list: string[], key: string): string[] {
  return list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
}

export function OnboardingFlow({
  initialProfile,
  items,
  vectorIndex,
  heroItemIds,
  onComplete,
  onCancel,
}: OnboardingFlowProps) {
  const [step, setStep] = useState<'preferences' | 'compare'>('preferences');
  const [occasions, setOccasions] = useState<string[]>(initialProfile.occasions);
  const [styles, setStyles] = useState<string[]>(initialProfile.styles);
  const [colors, setColors] = useState<string[]>(initialProfile.colors);
  const [vetoes, setVetoes] = useState<string[]>(initialProfile.vetoes);
  const [budgetMaxInr, setBudgetMaxInr] = useState<number>(initialProfile.budgetMaxInr);
  const [pairIdx, setPairIdx] = useState(0);
  const [comparisons, setComparisons] = useState<
    Array<{ winnerId: string; loserId: string; timestamp: number }>
  >([]);

  const pairs = useMemo(
    () =>
      selectOnboardingPairs(items, vectorIndex, 4, {
        budgetMaxInr,
        excludeIds: heroItemIds,
      }),
    [items, vectorIndex, budgetMaxInr, heroItemIds],
  );

  const activePair = pairs[pairIdx];

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [step]);

  const finishWithComparisons = (
    finalComparisons: Array<{ winnerId: string; loserId: string; timestamp: number }>,
  ) => {
    onComplete({
      completed: true,
      occasions,
      styles,
      categories: [],
      colors,
      fabrics: [],
      vetoes,
      budgetMinInr: 0,
      budgetMaxInr,
      comparisons: finalComparisons,
    });
  };

  const handleChoosePair = (winner: CatalogItem, loser: CatalogItem) => {
    const next = [
      ...comparisons,
      { winnerId: winner.id, loserId: loser.id, timestamp: Date.now() },
    ];
    setComparisons(next);
    if (pairIdx + 1 >= pairs.length) {
      finishWithComparisons(next);
    } else {
      setPairIdx((i) => i + 1);
    }
  };

  const handleSkipPair = () => {
    if (pairIdx + 1 >= pairs.length) {
      finishWithComparisons(comparisons);
    } else {
      setPairIdx((i) => i + 1);
    }
  };

  if (step === 'preferences') {
    return (
      <main className="container onboarding">
        <div className="onboarding__head">
          <p className="step-note">Step 1 of 2</p>
          <h1 className="section-title">Set your baseline</h1>
          <p className="lead">
            Choose what feels like you. Leave anything blank to let the swipe deck learn it organically.
          </p>
        </div>

        <div className="stock onboarding-sheet">
          <fieldset className="pref-group">
            <legend>Where you wear it</legend>
            <div className="chip-row">
              {ONBOARDING_OPTIONS.occasions.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className="chip"
                  aria-pressed={occasions.includes(opt.key)}
                  onClick={() => setOccasions((prev) => toggleKey(prev, opt.key))}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="pref-group">
            <legend>Silhouettes &amp; aesthetics</legend>
            <div className="chip-row">
              {ONBOARDING_OPTIONS.styles.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className="chip"
                  aria-pressed={styles.includes(opt.key)}
                  onClick={() => setStyles((prev) => toggleKey(prev, opt.key))}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="pref-group">
            <legend>Colours you reach for</legend>
            <div className="chip-row">
              {ONBOARDING_OPTIONS.colors.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className="chip"
                  aria-pressed={colors.includes(opt.key)}
                  onClick={() => setColors((prev) => toggleKey(prev, opt.key))}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="pref-group">
            <legend>Typical spend per piece</legend>
            <div className="chip-row">
              {ONBOARDING_OPTIONS.budgets.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className="chip"
                  aria-pressed={budgetMaxInr === b.max}
                  onClick={() => setBudgetMaxInr(b.max)}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="pref-group">
            <legend>Anything to keep out of your feed</legend>
            <div className="chip-row">
              {ONBOARDING_OPTIONS.vetoes.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className="chip chip--veto"
                  aria-pressed={vetoes.includes(opt.key)}
                  onClick={() => setVetoes((prev) => toggleKey(prev, opt.key))}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="onboarding-sheet__actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => (pairs.length > 0 ? setStep('compare') : finishWithComparisons([]))}
            >
              Continue to visual picks
            </button>
            <button
              type="button"
              className="btn-link"
              onClick={() => finishWithComparisons([])}
            >
              Skip straight to swiping
            </button>
            <button type="button" className="btn-quiet" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="container onboarding">
      <div className="onboarding__head">
        <p className="step-note">
          Step 2 of 2, pair {pairIdx + 1} of {pairs.length}
        </p>
        <h1 className="section-title">Which would you wear?</h1>
        <p className="lead">
          Each choice compares silhouettes, fabrics, and moods directly in the ranking vector.
        </p>
      </div>

      {activePair ? (
        <div className="compare-grid">
          {activePair.map((item, idx) => {
            const other = activePair[idx === 0 ? 1 : 0];
            return (
              <button
                key={item.id}
                type="button"
                className="stock compare-card"
                onClick={() => handleChoosePair(item, other)}
                aria-label={`Choose ${item.title} by ${item.brand}`}
              >
                <div className="compare-card__media">
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    width={460}
                    height={600}
                    loading="eager"
                  />
                </div>
                <div className="compare-card__meta">
                  <span className="compare-card__brand">{item.brand}</span>
                  <h2 className="compare-card__title">{item.title}</h2>
                  <span className="compare-card__price">{formatInr(item.priceInr)}</span>
                </div>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="compare-actions">
        <button type="button" className="btn-quiet" onClick={() => setStep('preferences')}>
          Back to choices
        </button>
        <button type="button" className="btn-link" onClick={handleSkipPair}>
          Neither, next pair
        </button>
        <button type="button" className="btn-quiet" onClick={() => finishWithComparisons(comparisons)}>
          Finish now
        </button>
      </div>
    </main>
  );
}
