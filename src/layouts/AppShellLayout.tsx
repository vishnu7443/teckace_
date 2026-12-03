import { Lock, LogOut, ShieldCheck } from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { APP_ROUTES } from '@/config/routes';
import { isAdminUserRecord, useAuth } from '@/features/auth';
import { inspectSupabaseBoundary } from '@/services/supabase';
import { cn, formatEnvironmentLabel } from '@/utils';

export function AppShellLayout() {
  const boundary = inspectSupabaseBoundary();
  const { status, user, signOut } = useAuth();
  const navigate = useNavigate();
  const isAuthenticated = status === 'authenticated';
  const isAdminSession = isAdminUserRecord(user);

  const navItems = [
    { to: APP_ROUTES.home, label: 'Overview', end: true },
    { to: APP_ROUTES.eventsDirectory, label: 'Events', end: false },
    ...(isAuthenticated && !isAdminSession
      ? [
          { to: APP_ROUTES.teamDashboard, label: 'Dashboard', end: false },
          { to: APP_ROUTES.teamActivities, label: 'Activities', end: false },
          { to: APP_ROUTES.teamLevels, label: 'Levels', end: false },
          { to: APP_ROUTES.teamVoting, label: 'Peer Voting', end: false },
          { to: APP_ROUTES.teamProfile, label: 'Profile', end: false },
          { to: APP_ROUTES.teamSubmissions, label: 'Submissions', end: false },
        ]
      : []),
  ];

  return (
    <div className="flex min-h-screen flex-col bg-surface-950 text-ink-50">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded focus:bg-brand-500 focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-surface-900"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-surface-800/80 bg-[linear-gradient(90deg,rgba(246,244,239,0.92)_0%,rgba(231,243,223,0.88)_65%,rgba(205,230,188,0.86)_100%)] backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <Link to={APP_ROUTES.home} className="flex shrink-0 items-center text-ink-50">
            <BrandLogo size="sm" />
          </Link>

          <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-0.5">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-medium transition-colors sm:text-[13px]',
                    isActive
                      ? 'bg-surface-900/90 text-ink-50 shadow-2xs'
                      : 'text-ink-200 hover:bg-surface-900/50 hover:text-ink-50',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <StatusBadge
              tone={boundary.configured ? 'success' : 'warning'}
              className="hidden 2xl:inline-flex"
            >
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              {boundary.configured
                ? `Env: ${formatEnvironmentLabel(boundary.appEnv)}`
                : 'Env Setup Pending'}
            </StatusBadge>
            {isAuthenticated ? (
              <div className="flex items-center gap-2">
                {isAdminSession ? (
                  <Link
                    to={APP_ROUTES.adminRoot}
                    className="inline-flex h-8.5 items-center gap-1 whitespace-nowrap rounded border border-surface-700 bg-surface-900 px-2.5 text-xs font-medium text-ink-200 hover:bg-surface-850"
                  >
                    <Lock className="h-3 w-3 text-accent-400" aria-hidden="true" />
                    Admin Console
                  </Link>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    void signOut().finally(() => {
                      void navigate(APP_ROUTES.home, {
                        replace: true,
                        state: { signedOut: true },
                      });
                    });
                  }}
                  className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded border border-surface-700 bg-surface-900 px-3 text-xs font-medium text-ink-50 hover:bg-surface-850"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign Out
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  to={APP_ROUTES.teamLogin}
                  className="inline-flex h-8.5 items-center whitespace-nowrap rounded bg-brand-500 px-3.5 text-xs font-medium text-surface-900 hover:bg-brand-400"
                >
                  Team Sign In
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <Outlet />
      </main>

      <footer className="border-t border-surface-800 bg-surface-900 py-5 text-xs text-ink-400">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <p>TEKACE Association · Event Engine for student technical competitions</p>
          </div>
          <p>Server-verified progression · Zero client-side answer exposure</p>
        </div>
      </footer>
    </div>
  );
}
