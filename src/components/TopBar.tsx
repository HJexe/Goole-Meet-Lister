import type { User } from 'firebase/auth';
import { LogOut } from 'lucide-react';
import type { ActiveTab } from '../types/attendance';
import { GoogleSignInButton } from './GoogleSignInButton';

interface TopBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  user: User | null;
  isAuthenticating: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'extension', label: 'Chrome Extension' },
  { id: 'matcher', label: 'Class Matcher' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'paste', label: 'Paste & Clean' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  user,
  isAuthenticating,
  onSignIn,
  onSignOut,
}: TopBarProps) {
  return (
    <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200/90">
      <header className="max-w-[1440px] mx-auto px-4 sm:px-6 h-15 flex items-center justify-between gap-4 md:gap-8">
        {/* Zone 1: Single-line wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('extension');
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-700 rounded"
        >
          MeetList
        </a>

        {/* Zone 2: Concise single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-4.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-emerald-700 ${
                  isActive
                    ? 'text-slate-900 font-semibold'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-700 rounded-full"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary auth action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-700"
              title={user.email || 'Signed in with Google'}
            >
              <span className="max-w-[140px] truncate hidden sm:inline">
                {user.displayName || user.email}
              </span>
              <LogOut className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Sign out</span>
            </button>
          ) : (
            <GoogleSignInButton
              onClick={onSignIn}
              disabled={isAuthenticating}
              label={isAuthenticating ? 'Connecting…' : 'Sign in with Google'}
            />
          )}
        </div>
      </header>

      {/* Mobile navigation strip */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden border-t border-slate-100 px-3 flex items-center justify-between gap-2 overflow-x-auto"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative py-2.5 px-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                isActive ? 'text-emerald-700 font-semibold' : 'text-slate-600'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-700"
                />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
