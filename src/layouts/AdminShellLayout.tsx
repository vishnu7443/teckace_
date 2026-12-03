import { LogOut, ShieldCheck } from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { APP_ROUTES } from '@/config/routes';
import { useAuth } from '@/features/auth';
import { cn } from '@/utils';

/**
 * Dedicated, isolated shell for Admin & Grader console routes.
 * Renders only organizer navigation so admins are never routed into student pages.
 */
export function AdminShellLayout() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="flex min-h-screen flex-col bg-surface-950 text-ink-50">
      <a
        href="#admin-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded focus:bg-brand-500 focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-surface-900"
      >
        Skip to admin workspace
      </a>

      <header className="sticky top-0 z-30 border-b border-surface-800/80 bg-[linear-gradient(90deg,rgba(246,244,239,0.94)_0%,rgba(231,243,223,0.9)_65%,rgba(205,230,188,0.86)_100%)] backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link to={APP_ROUTES.adminRoot} className="flex shrink-0 items-center text-ink-50">
              <BrandLogo size="sm" badge="Admin" />
            </Link>

            <nav aria-label="Admin navigation" className="flex items-center gap-1">
              <NavLink
                to={APP_ROUTES.adminRoot}
                end
                className={({ isActive }) =>
                  cn(
                    'whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-medium transition-colors sm:text-[13px]',
                    isActive
                      ? 'bg-surface-900/90 text-ink-50 shadow-2xs'
                      : 'text-ink-200 hover:bg-surface-900/50 hover:text-ink-50',
                  )
                }
              >
                Admin Console
              </NavLink>
              <NavLink
                to={APP_ROUTES.eventsDirectory}
                className={({ isActive }) =>
                  cn(
                    'whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-medium transition-colors sm:text-[13px]',
                    isActive
                      ? 'bg-surface-900/90 text-ink-50 shadow-2xs'
                      : 'text-ink-200 hover:bg-surface-900/50 hover:text-ink-50',
                  )
                }
              >
                Public Events
              </NavLink>
              <Link
                to={APP_ROUTES.teamLogin}
                className="whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-medium text-ink-200 transition-colors hover:bg-surface-900/50 hover:text-ink-50 sm:text-[13px]"
              >
                Student Portal
              </Link>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <StatusBadge tone="success" className="hidden md:inline-flex">
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              {user?.email ?? 'Admin Session'}
            </StatusBadge>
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
              Sign Out Admin
            </button>
          </div>
        </div>
      </header>

      <main id="admin-main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <div className="space-y-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
