import { ArrowRight, Calendar, ShieldCheck, Trophy, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { Card } from '@/components/ui/Card';
import { getEventFormatDefinition } from '@/config/eventFormatCatalog';
import { APP_ROUTES } from '@/config/routes';
import { useAuth } from '@/features/auth';
import { useDocumentTitle, usePublicEvents } from '@/hooks';

export function EventsDirectoryPage() {
  useDocumentTitle('Events Directory');
  const { status } = useAuth();
  const { data: events, isLoading, isError, error, refetch } = usePublicEvents();

  return (
    <section aria-labelledby="events-directory-heading" className="space-y-6">
      <div className="studio-hero-wash flex flex-wrap items-center justify-between gap-4 rounded-xl border border-surface-800 p-6">
        <div className="space-y-1.5">
          <StatusBadge tone="info">SRIT CBE Campus Competitions</StatusBadge>
          <h1
            id="events-directory-heading"
            className="text-3xl font-normal tracking-tight text-ink-50"
          >
            Events Directory
          </h1>
          <p className="text-sm text-ink-300">
            Browse live and scheduled campus events, form 4–5 student teams each week, and view
            teamwise &amp; individual leaderboards.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {status === 'authenticated' ? (
            <>
              <Link
                to={APP_ROUTES.teamProfile}
                className="inline-flex h-9 items-center rounded border border-surface-700 bg-surface-900 px-3.5 text-xs font-medium text-ink-50 hover:bg-surface-850"
              >
                My Profile &amp; Past Teams
              </Link>
              <Link
                to={APP_ROUTES.teamDashboard}
                className="inline-flex h-9 items-center rounded bg-brand-500 px-4 text-xs font-medium text-surface-900 hover:bg-brand-400"
              >
                Team Dashboard
              </Link>
            </>
          ) : (
            <Link
              to={APP_ROUTES.teamLogin}
              className="inline-flex h-9 items-center rounded bg-brand-500 px-4 text-xs font-medium text-surface-900 hover:bg-brand-400"
            >
              Student Login (@sritcbe.ac.in)
            </Link>
          )}
        </div>
      </div>

      {isLoading ? (
        <LoadingState
          label="Loading events directory..."
          detail="Fetching active competitions from PostgreSQL."
        />
      ) : isError ? (
        <ErrorState
          title="Unable to load events"
          message={error instanceof Error ? error.message : 'Unable to fetch events catalog.'}
          onRetry={() => {
            void refetch();
          }}
        />
      ) : !events || events.length === 0 ? (
        <Card className="p-8 text-center text-sm text-ink-400">
          No published competitions are currently active. Sign in as Organizer to publish an event.
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {events.map((evt) => (
            <Card key={evt.id} className="flex flex-col justify-between gap-4 p-5">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge tone={evt.status === 'live' ? 'success' : 'info'}>
                      {evt.status.toUpperCase()}
                    </StatusBadge>
                    <StatusBadge tone="neutral">
                      {getEventFormatDefinition(evt.eventType).shortTag}
                    </StatusBadge>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-[11px] text-ink-400">
                    <Users className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
                    <span>
                      {evt.minTeamSize}–{evt.maxTeamSize} students / team
                    </span>
                  </div>
                </div>

                <div>
                  <h2 className="text-xl font-medium text-ink-50">{evt.title}</h2>
                  <p className="mt-1 text-xs text-ink-400">{evt.organizationName}</p>
                </div>

                {evt.description ? (
                  <p className="text-xs leading-relaxed text-ink-300">{evt.description}</p>
                ) : null}

                <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-ink-400">
                  <span>Teams: {evt.teamCount}</span>
                  {evt.scheduledEndAt ? (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" aria-hidden="true" />
                      Ends {new Date(evt.scheduledEndAt).toLocaleDateString()}
                    </span>
                  ) : null}
                  {evt.myTeamName ? (
                    <span className="inline-flex items-center gap-1 text-brand-500">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      Enrolled: {evt.myTeamName}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-800 pt-3">
                <div className="flex flex-wrap gap-2">
                  <Link
                    to={`/events/${evt.slug}/leaderboard`}
                    className="inline-flex h-8 items-center gap-1 rounded border border-surface-700 bg-surface-900 px-3 text-xs font-medium text-ink-50 hover:bg-surface-850"
                  >
                    <Trophy className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
                    Dual Leaderboard
                  </Link>
                  <Link
                    to={`/events/${evt.slug}`}
                    className="inline-flex h-8 items-center rounded border border-surface-700 bg-surface-900 px-3 text-xs font-medium text-ink-200 hover:text-ink-50"
                  >
                    Overview
                  </Link>
                </div>

                <Link
                  to={
                    evt.myTeamId
                      ? `${APP_ROUTES.teamDashboard}?eventId=${evt.id}`
                      : evt.status === 'published' || evt.status === 'live'
                        ? `/events/${evt.slug}/join`
                        : `/events/${evt.slug}`
                  }
                  className="inline-flex h-8 items-center gap-1 rounded bg-brand-500 px-3.5 text-xs font-medium text-surface-900 hover:bg-brand-400"
                >
                  <span>
                    {evt.myTeamId
                      ? 'Enter Workspace'
                      : evt.status === 'published' || evt.status === 'live'
                        ? 'Create / Join Team'
                        : 'View Results'}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
