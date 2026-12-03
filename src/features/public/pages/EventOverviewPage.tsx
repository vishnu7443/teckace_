import { ArrowLeft, ArrowRight, Trophy, Users } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { Card } from '@/components/ui/Card';
import { getEventFormatDefinition } from '@/config/eventFormatCatalog';
import { APP_ROUTES } from '@/config/routes';
import { useDocumentTitle, usePublicEvents } from '@/hooks';

export function EventOverviewPage() {
  const { eventSlug } = useParams<{ eventSlug: string }>();
  const { data: events, isLoading } = usePublicEvents();
  const evt = events?.find((e) => e.slug === eventSlug) ?? null;

  useDocumentTitle(evt ? `${evt.title} · Event Overview` : 'Event Overview');

  return (
    <section aria-labelledby="event-overview-heading" className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="info">Competition Specification</StatusBadge>
            {eventSlug ? (
              <span className="font-mono text-xs text-ink-400">eventSlug={eventSlug}</span>
            ) : null}
          </div>
          <h1
            id="event-overview-heading"
            className="text-3xl font-normal tracking-tight text-ink-50"
          >
            Event Overview
          </h1>
        </div>

        <Link
          to={APP_ROUTES.eventsDirectory}
          className="inline-flex h-9 items-center gap-1 rounded border border-surface-700 bg-surface-900 px-3 text-xs font-medium text-ink-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Events Directory
        </Link>
      </div>

      {isLoading ? (
        <LoadingState label="Loading event details..." />
      ) : evt ? (
        <Card className="space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-2xl font-medium text-ink-50">{evt.title}</h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge tone="neutral">
                {getEventFormatDefinition(evt.eventType).shortTag}
              </StatusBadge>
              <StatusBadge tone={evt.status === 'live' ? 'success' : 'info'}>
                {evt.status.toUpperCase()}
              </StatusBadge>
            </div>
          </div>
          <p className="text-sm leading-relaxed text-ink-200">{evt.description}</p>
          <dl className="grid gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-lg border border-surface-800 bg-surface-950 p-3">
              <dt className="text-ink-400">Team Size Rule</dt>
              <dd className="mt-1 font-mono text-base font-medium text-ink-50">
                {evt.minTeamSize}–{evt.maxTeamSize} members
              </dd>
            </div>
            <div className="rounded-lg border border-surface-800 bg-surface-950 p-3">
              <dt className="text-ink-400">Registered Teams</dt>
              <dd className="mt-1 font-mono text-base font-medium text-ink-50">{evt.teamCount}</dd>
            </div>
            <div className="rounded-lg border border-surface-800 bg-surface-950 p-3">
              <dt className="text-ink-400">Peer Contribution Voting</dt>
              <dd className="mt-1 font-mono text-base font-medium text-brand-500">
                {evt.peerVotingOpen ? 'Open for Teams' : 'Unlocks on Submit / Close'}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-3 border-t border-surface-800 pt-4">
            <Link
              to={
                evt.myTeamId
                  ? `${APP_ROUTES.teamDashboard}?eventId=${evt.id}`
                  : `/events/${evt.slug}/join`
              }
              className="inline-flex h-9 items-center gap-1.5 rounded bg-brand-500 px-4 text-xs font-medium text-surface-900 hover:bg-brand-400"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              {evt.myTeamId ? `My Team (${evt.myTeamName ?? 'Joined'})` : 'Create or Join Team'}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <Link
              to={`/events/${evt.slug}/leaderboard`}
              className="inline-flex h-9 items-center gap-1.5 rounded border border-surface-700 bg-surface-900 px-4 text-xs font-medium text-ink-50 hover:bg-surface-850"
            >
              <Trophy className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
              Teamwise &amp; Individual Leaderboard
            </Link>
          </div>
        </Card>
      ) : (
        <Card className="p-6 text-sm text-ink-400">
          Select a published competition from the Events Directory to view schedule and team join
          controls.
        </Card>
      )}
    </section>
  );
}
