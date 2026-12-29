import type { AuthUser } from '../lib/api.ts';

export type AppView = 'landing' | 'onboarding' | 'discover' | 'saved' | 'taste';

interface HeaderProps {
  activeView: AppView;
  savedCount: number;
  hasCompletedOnboarding: boolean;
  user: AuthUser | null;
  syncStatus: 'idle' | 'saving' | 'saved' | 'error';
  onNavigate: (view: AppView) => void;
  onOpenAuth: () => void;
  onLogout: () => void;
}

export function Header({
  activeView,
  savedCount,
  hasCompletedOnboarding,
  user,
  syncStatus,
  onNavigate,
  onOpenAuth,
  onLogout,
}: HeaderProps) {
  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <button
          type="button"
          className="wordmark"
          onClick={() => onNavigate('landing')}
          aria-label="Kora home"
        >
          Kora
        </button>

        <nav className="site-nav" aria-label="Primary navigation">
          <button
            type="button"
            className="nav-link"
            aria-current={activeView === 'discover' ? 'page' : undefined}
            onClick={() => onNavigate('discover')}
          >
            Discover
          </button>
          <button
            type="button"
            className="nav-link"
            aria-current={activeView === 'saved' ? 'page' : undefined}
            onClick={() => onNavigate('saved')}
          >
            Saved{savedCount > 0 ? <span className="nav-count">{savedCount}</span> : null}
          </button>
          <button
            type="button"
            className="nav-link"
            aria-current={activeView === 'taste' ? 'page' : undefined}
            onClick={() => onNavigate('taste')}
          >
            Taste
          </button>
          <button
            type="button"
            className="nav-link nav-link--retune"
            onClick={() => onNavigate('onboarding')}
          >
            {hasCompletedOnboarding ? 'Retune' : 'Start'}
          </button>

          {user ? (
            <div className="nav-account">
              <span
                className="nav-account__name"
                title={syncStatus === 'error' ? 'Sync paused — saved locally' : `Signed in as ${user.email}`}
              >
                {user.displayName}
              </span>
              <button type="button" className="nav-action" onClick={onLogout}>
                Sign out
              </button>
            </div>
          ) : (
            <button type="button" className="nav-action" onClick={onOpenAuth}>
              Sign in
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
