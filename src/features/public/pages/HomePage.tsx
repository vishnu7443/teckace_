import {
  ArrowRight,
  Check,
  CheckCircle2,
  Database,
  Route as RouteIcon,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { TransientToast } from '@/components/feedback/TransientToast';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES, ROUTE_DESCRIPTORS } from '@/config/routes';
import { useAuth } from '@/features/auth';
import { useAutoDismiss, useDocumentTitle } from '@/hooks';
import { inspectSupabaseBoundary } from '@/services/supabase';

const PLACEHOLDER_ROUTE_PATHS: Record<string, string> = {
  '/events/:eventSlug': '/events/placeholder-event',
  '/events/:eventSlug/leaderboard': '/events/placeholder-event/leaderboard',
  '/events/:eventSlug/join': '/events/placeholder-event/join',
  '/events/:eventSlug/play': '/team/levels',
  '/events/:eventSlug/play/levels/:levelId': '/team/level/placeholder-level',
  '/events/:eventSlug/play/challenges/:challengeId': '/team/level/placeholder-level',
  '/team/level/:id': '/team/level/placeholder-level',
  '/events/:eventSlug/play/submissions': '/team/submissions',
  '/admin/events/:eventId': '/admin/events/placeholder-event',
  '/admin/events/:eventId/builder': '/admin/events/placeholder-event/builder',
  '/admin/events/:eventId/teams': '/admin/events/placeholder-event/teams',
  '/admin/events/:eventId/grading': '/admin/events/placeholder-event/grading',
  '/admin/events/:eventId/scores': '/admin/events/placeholder-event/scores',
  '/admin/events/:eventId/audit': '/admin/events/placeholder-event/audit',
};

function toInspectablePath(routePattern: string): string {
  return PLACEHOLDER_ROUTE_PATHS[routePattern] ?? routePattern;
}

function hasSignedOutState(state: unknown): boolean {
  if (typeof state !== 'object' || state === null || !('signedOut' in state)) {
    return false;
  }
  return (state as { signedOut?: unknown }).signedOut === true;
}

export function HomePage() {
  useDocumentTitle('Platform Overview');
  const boundary = inspectSupabaseBoundary();
  const { status, notice, clearAuthFeedback } = useAuth();
  const location = useLocation();
  const [dismissedSignOut, setDismissedSignOut] = useState(false);
  const isSignedIn = status === 'authenticated';
  const showSignedOutNotice =
    !dismissedSignOut &&
    (hasSignedOutState(location.state) || (!isSignedIn && notice === 'signed_out'));

  const dismissSignedOutNotice = useCallback(() => {
    setDismissedSignOut(true);
    clearAuthFeedback();
  }, [clearAuthFeedback]);

  useAutoDismiss(showSignedOutNotice, dismissSignedOutNotice);

  return (
    <div className="space-y-10">
      {showSignedOutNotice ? (
        <TransientToast
          message="You have been signed out securely."
          tone="success"
          dismissLabel="Dismiss sign out notice"
          onDismiss={dismissSignedOutNotice}
          className="rounded-xl px-4 py-3"
        />
      ) : null}
      {/* Studio Hero inspired by organic sage botanical canvas + halftone dot texture */}
      <section className="studio-hero-wash rounded-xl border border-surface-800 p-6 sm:p-10">
        <div
          aria-hidden="true"
          className="studio-halftone pointer-events-none absolute inset-y-0 right-0 hidden w-1/2 opacity-55 [mask-image:radial-gradient(ellipse_at_top_right,black_30%,transparent_75%)] md:block"
        />

        <div className="relative z-10 grid items-center gap-8 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-3">
              <BrandLogo size="md" />
              <StatusBadge tone="info">Student Competition Platform · Dynamic Engine</StatusBadge>
            </div>

            <div className="space-y-3">
              <h1 className="text-3xl font-normal tracking-[-0.025em] text-ink-50 sm:text-5xl sm:leading-[1.08]">
                TEKACE Event Engine
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-ink-200">
                Built for college tech associations and student teams. Navigate multi-level digital
                escape rooms, code debugging sprints, and cyber detective cases in one calm,
                distraction-free portal.
              </p>
            </div>

            <ul className="space-y-2.5 text-sm text-ink-200">
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-ink-50" aria-hidden="true" />
                <span>
                  Clear step-by-step challenge prompts with saved drafts so accidental refreshes
                  never lose your work.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-ink-50" aria-hidden="true" />
                <span>
                  Instant format validation before submitting attempts, paired with pause-aware
                  official event timers.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-ink-50" aria-hidden="true" />
                <span>
                  Dynamic database progression across levels, hints, and multi-format tasks with
                  zero answer leaks.
                </span>
              </li>
            </ul>

            <div className="flex flex-wrap items-center gap-4 text-xs text-ink-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-ink-200">
                <Users className="h-4 w-4 text-brand-500" aria-hidden="true" />
                Team-isolated workspaces
              </span>
              <span className="text-surface-700">|</span>
              <span className="font-medium text-ink-200">
                13 Competition &amp; Simulation Formats
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to={isSignedIn ? APP_ROUTES.teamLevels : APP_ROUTES.teamLogin}
                className="inline-flex h-10 items-center gap-2 rounded bg-brand-500 px-5 text-sm font-medium text-surface-900 transition-colors hover:bg-brand-400"
              >
                {isSignedIn ? 'Open Challenge Levels' : 'Team Sign In'}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to={APP_ROUTES.eventsDirectory}
                className="inline-flex h-10 items-center rounded border border-surface-700 bg-surface-900/80 px-5 text-sm font-medium text-ink-50 transition-colors hover:bg-surface-850"
              >
                Browse Events
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <Card className="space-y-4 border-surface-800/90 bg-surface-900/95 p-5 shadow-sm">
              <h2 className="text-sm font-medium text-ink-50">Student Quick-Start Guide</h2>
              <ol className="space-y-3 text-xs text-ink-200">
                <li className="flex gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sage-200 font-mono text-[11px] font-semibold text-ink-50">
                    1
                  </span>
                  <span>
                    <strong className="font-medium text-ink-50">Sign in as your team:</strong> Use
                    your registered account or organizer-issued team credentials.
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sage-200 font-mono text-[11px] font-semibold text-ink-50">
                    2
                  </span>
                  <span>
                    <strong className="font-medium text-ink-50">Open your level map:</strong> Track
                    unlocked rooms, countdown time remaining, and official announcements.
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sage-200 font-mono text-[11px] font-semibold text-ink-50">
                    3
                  </span>
                  <span>
                    <strong className="font-medium text-ink-50">Solve & advance:</strong> Submit
                    verified answers or request hints to unlock the next room automatically.
                  </span>
                </li>
              </ol>

              <div className="border-t border-surface-800 pt-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-ink-200">
                    <Database className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
                    Backend Connection
                  </span>
                  <StatusBadge tone={boundary.configured ? 'success' : 'warning'}>
                    {boundary.configured ? 'Configured' : 'Env Error'}
                  </StatusBadge>
                </div>

                {boundary.configured ? (
                  <p className="mt-2 flex items-center gap-1.5 font-mono text-[11px] text-ink-400">
                    <CheckCircle2 className="h-3.5 w-3.5 text-status-success" aria-hidden="true" />
                    Connected host: {boundary.supabaseHost}
                  </p>
                ) : (
                  <p className="mt-2 flex items-start gap-1.5 text-[11px] text-status-warning">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Invalid <code className="font-mono text-ink-50">VITE_API_BASE_URL</code> in{' '}
                      <code className="font-mono text-ink-50">.env.local</code>. Check{' '}
                      <code className="font-mono text-ink-50">.env.example</code> and restart{' '}
                      <code className="font-mono text-ink-50">npm run dev</code>.
                    </span>
                  </p>
                )}
              </div>
            </Card>
          </div>
        </div>
      </section>

      {/* Competition Highlights + Collapsible Technical Route Directory */}
      <section aria-labelledby="format-highlights-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="format-highlights-heading" className="text-lg font-medium text-ink-50">
              Built for Fast, Live College Competitions
            </h2>
            <p className="text-xs text-ink-400">
              Launch multi-stage tech simulations or rapid interactive CSE event rounds cleanly.
            </p>
          </div>
          <Link
            to={APP_ROUTES.eventsDirectory}
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-500 hover:underline"
          >
            Explore All Events
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Card className="space-y-1.5 p-4">
            <h3 className="text-sm font-medium text-ink-50">Interactive CSE Fun Rounds</h3>
            <p className="text-xs leading-relaxed text-ink-400">
              Connection Game, Dumb Charades, Minute to Win It (60s), Guess the Logo, Mystery Box,
              Meme Creation, Ad Making &amp; Treasure Hunt.
            </p>
          </Card>
          <Card className="space-y-1.5 p-4">
            <h3 className="text-sm font-medium text-ink-50">5 Flagship Tech Simulations</h3>
            <p className="text-xs leading-relaxed text-ink-400">
              The Ghost in the Machine, AI Apocalypse, The Impossible Computer, Zero Internet
              Challenge &amp; Code Red (60-min Survival).
            </p>
          </Card>
          <Card className="space-y-1.5 p-4">
            <h3 className="text-sm font-medium text-ink-50">Dual Standings &amp; Peer Voting</h3>
            <p className="text-xs leading-relaxed text-ink-400">
              Server-verified team totals plus end-of-event peer contribution ratings calculating
              individual career marks.
            </p>
          </Card>
        </div>

        <details className="rounded-xl border border-surface-800 bg-surface-900/60 p-4">
          <summary className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-ink-200 select-none">
            <span className="inline-flex items-center gap-2">
              <RouteIcon className="h-4 w-4 text-accent-400" aria-hidden="true" />
              Platform Route Reference ({ROUTE_DESCRIPTORS.length} Routes)
            </span>
            <StatusBadge tone="neutral">{ROUTE_DESCRIPTORS.length} Routes</StatusBadge>
          </summary>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ROUTE_DESCRIPTORS.map((route) => (
              <Link
                key={route.id}
                to={toInspectablePath(route.path)}
                className="group rounded-lg border border-surface-800 bg-surface-900 p-4 transition-colors hover:border-brand-500/45 hover:bg-surface-850/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-ink-50 group-hover:text-brand-400">
                    {route.title}
                  </span>
                  <StatusBadge tone="neutral">{route.accessTier}</StatusBadge>
                </div>
                <p className="mt-1.5 font-mono text-xs text-ink-400">{route.path}</p>
                <p className="mt-1.5 text-xs text-ink-400">{route.summary}</p>
              </Link>
            ))}
          </div>
        </details>
      </section>
    </div>
  );
}
