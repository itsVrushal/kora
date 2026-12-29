import { useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { getTasteInsights } from '../engine/recommender.ts';
import type { RecommenderState } from '../engine/types.ts';

interface TasteProfileProps {
  state: RecommenderState;
  onNudge: (featureKey: string, delta: number | 'reset') => void;
  onRetune: () => void;
  onResetAll: () => void;
}

export function TasteProfile({ state, onNudge, onRetune, onResetAll }: TasteProfileProps) {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const { loved, avoided } = getTasteInsights(state);
  const swipeCount = state.events.filter((e) => e.action !== 'click').length;
  const passCount = state.events.filter((e) => e.action === 'pass').length;
  const saveCount = state.savedIds.length;
  const activeFeatures = new Set([
    ...Object.keys(state.priorW),
    ...Object.keys(state.a),
  ]).size;

  return (
    <main className="container taste-page">
      <div className="taste-head">
        <div>
          <h1 className="section-title">Your taste profile</h1>
          <p className="lead">
            Live weights from the linear bandit model. Nudge any dimension to steer the deck immediately.
          </p>
        </div>

        <div className="taste-head__actions">
          <button type="button" className="btn btn-primary" onClick={onRetune}>
            Retune onboarding
          </button>
          {confirmingReset ? (
            <div className="confirm-inline" role="group" aria-label="Confirm resetting all taste data">
              <button
                type="button"
                className="btn-quiet confirm-inline__danger"
                onClick={() => {
                  setConfirmingReset(false);
                  onResetAll();
                }}
              >
                Confirm reset
              </button>
              <button
                type="button"
                className="btn-quiet"
                onClick={() => setConfirmingReset(false)}
              >
                Keep data
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn-quiet"
              onClick={() => setConfirmingReset(true)}
            >
              Reset all data
            </button>
          )}
        </div>
      </div>

      <dl className="taste-stats ruled">
        <div>
          <dt>Swipes logged</dt>
          <dd>{swipeCount}</dd>
        </div>
        <div>
          <dt>Saved pieces</dt>
          <dd>{saveCount}</dd>
        </div>
        <div>
          <dt>Passed pieces</dt>
          <dd>{passCount}</dd>
        </div>
        <div>
          <dt>Active attributes</dt>
          <dd>{activeFeatures}</dd>
        </div>
      </dl>

      <div className="taste-columns">
        <section aria-labelledby="loved-heading">
          <h2 id="loved-heading" className="taste-col-title">Pulled forward</h2>
          {loved.length === 0 ? (
            <p className="taste-empty">
              Swipe right on a few listings or complete onboarding to see your strongest signals here.
            </p>
          ) : (
            <ul className="trait-list ruled">
              {loved.map((t) => (
                <li key={t.key} className="trait-row">
                  <div className="trait-row__info">
                    <span className="trait-row__label">{t.label}</span>
                    <div className="trait-bar" aria-hidden="true">
                      <span
                        className="trait-bar__fill"
                        style={{ transform: `scaleX(${Math.min(1, Math.max(0.08, t.score / 1.4))})` }}
                      />
                    </div>
                  </div>
                  <div className="trait-row__controls">
                    <span className="trait-score">+{t.score.toFixed(2)}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Boost ${t.label}`}
                      onClick={() => onNudge(t.key, 0.35)}
                    >
                      <Plus size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Lower ${t.label}`}
                      onClick={() => onNudge(t.key, -0.35)}
                    >
                      <Minus size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Reset ${t.label}`}
                      onClick={() => onNudge(t.key, 'reset')}
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="avoided-heading">
          <h2 id="avoided-heading" className="taste-col-title">Held back</h2>
          {avoided.length === 0 ? (
            <p className="taste-empty">
              Left swipes and skipped attributes appear here once the model spots a consistent pattern.
            </p>
          ) : (
            <ul className="trait-list ruled">
              {avoided.map((t) => (
                <li key={t.key} className="trait-row">
                  <div className="trait-row__info">
                    <span className="trait-row__label">{t.label}</span>
                    <div className="trait-bar trait-bar--neg" aria-hidden="true">
                      <span
                        className="trait-bar__fill"
                        style={{ transform: `scaleX(${Math.min(1, Math.max(0.08, Math.abs(t.score) / 1.4))})` }}
                      />
                    </div>
                  </div>
                  <div className="trait-row__controls">
                    <span className="trait-score">{t.score.toFixed(2)}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Bring back ${t.label}`}
                      onClick={() => onNudge(t.key, 0.4)}
                    >
                      <Plus size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Reset ${t.label}`}
                      onClick={() => onNudge(t.key, 'reset')}
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
