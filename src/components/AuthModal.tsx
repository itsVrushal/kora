import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { loginAccount, registerAccount, type AuthUser } from '../lib/api.ts';
import type { RecommenderState } from '../engine/types.ts';

interface AuthModalProps {
  initialMode?: 'login' | 'register';
  guestState: RecommenderState;
  hasGuestActivity: boolean;
  onSuccess: (user: AuthUser, mergedState: RecommenderState) => void;
  onClose: () => void;
}

export function AuthModal({
  initialMode = 'login',
  guestState,
  hasGuestActivity,
  onSuccess,
  onClose,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const emailRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    emailRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload = {
        email: email.trim(),
        password,
        ...(hasGuestActivity ? { guestState } : {}),
      };
      const result =
        mode === 'register'
          ? await registerAccount({ ...payload, displayName: displayName.trim() })
          : await loginAccount(payload);
      onSuccess(result.user, result.state);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach the server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="detail-modal-backdrop" onClick={onClose}>
      <div
        className="stock auth-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="auth-modal__head">
          <div>
            <h2 id="auth-modal-title" className="auth-modal__title">
              {mode === 'login' ? 'Sign in to Kora' : 'Create your account'}
            </h2>
            <p className="auth-modal__sub">
              {hasGuestActivity
                ? 'Your current swipes, saved pieces, and taste weights will merge automatically.'
                : 'Keep your saved listings and live taste profile synced across devices.'}
            </p>
          </div>
          <button
            type="button"
            className="btn-quiet"
            onClick={onClose}
            aria-label="Close sign in dialog"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {mode === 'register' ? (
            <label className="auth-field">
              <span>Name (optional)</span>
              <input
                type="text"
                name="displayName"
                autoComplete="name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Aanya"
              />
            </label>
          ) : null}

          <label className="auth-field">
            <span>Email</span>
            <input
              ref={emailRef}
              type="email"
              name="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </label>

          <label className="auth-field">
            <span>Password</span>
            <input
              type="password"
              name="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'}
            />
          </label>

          {error ? (
            <p className="auth-error" role="alert">
              {error}
            </p>
          ) : (
            <div className="auth-error-spacer" aria-hidden="true" />
          )}

          <div className="auth-actions">
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
            </button>

            <button
              type="button"
              className="btn-link"
              onClick={() => {
                setMode((m) => (m === 'login' ? 'register' : 'login'));
                setError(null);
              }}
            >
              {mode === 'login' ? 'Need an account? Sign up' : 'Already have an account? Sign in'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
