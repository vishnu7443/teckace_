import { Award, History, Mail, TrendingUp, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import { useDocumentTitle, useStudentProfile } from '@/hooks';

export function TeamProfilePage() {
  useDocumentTitle('Student Profile & History');
  const { data, isLoading, isError, error, refetch } = useStudentProfile();

  if (isLoading) {
    return (
      <LoadingState
        label="Loading student profile..."
        detail="Aggregating individual scores and past event team history."
      />
    );
  }

  if (isError || !data) {
    return (
      <ErrorState
        title="Profile Unavailable"
        message={error instanceof Error ? error.message : 'Unable to load student profile.'}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  const { profile, teamHistory } = data;

  return (
    <section aria-labelledby="student-profile-heading" className="space-y-6">
      <div className="studio-hero-wash flex flex-wrap items-center justify-between gap-4 rounded-xl border border-surface-800 p-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="success">Campus Individual Profile</StatusBadge>
            {profile.rollNumber ? (
              <StatusBadge tone="neutral">ID: {profile.rollNumber}</StatusBadge>
            ) : null}
          </div>
          <h1
            id="student-profile-heading"
            className="text-3xl font-normal tracking-tight text-ink-50"
          >
            {profile.displayName}
          </h1>
          <p className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-300">
            <Mail className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
            {profile.email ?? 'Authenticated Participant'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to={APP_ROUTES.teamVoting}
            className="inline-flex h-9 items-center rounded bg-brand-500 px-3.5 text-xs font-medium text-surface-900 hover:bg-brand-400"
          >
            Peer Voting Console
          </Link>
          <Link
            to={APP_ROUTES.eventsDirectory}
            className="inline-flex h-9 items-center rounded border border-surface-700 bg-surface-900 px-3.5 text-xs font-medium text-ink-50 hover:bg-surface-850"
          >
            Join Next Event
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs text-ink-400">
            <span>Career Individual Score</span>
            <Award className="h-4 w-4 text-brand-500" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-3xl font-medium text-brand-500">
            {profile.careerIndividualScore.toFixed(2)} pts
          </p>
          <p className="mt-1 text-[11px] text-ink-400">
            Earned dynamically across all events via peer voting
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs text-ink-400">
            <span>Events Participated</span>
            <History className="h-4 w-4 text-accent-500" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-3xl font-medium text-ink-50">
            {profile.eventsParticipatedCount}
          </p>
          <p className="mt-1 text-[11px] text-ink-400">
            Distinct competitions with saved team history
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs text-ink-400">
            <span>Avg Peer Multiplier</span>
            <TrendingUp className="h-4 w-4 text-status-success" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-3xl font-medium text-ink-50">
            ×{profile.averagePeerMultiplier.toFixed(2)}
          </p>
          <p className="mt-1 text-[11px] text-ink-400">
            1.00 = equal team share; &gt;1.00 = standout contribution
          </p>
        </Card>
      </div>

      <Card className="space-y-4 p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-brand-500" aria-hidden="true" />
            <h2 className="text-lg font-medium text-ink-50">
              Past & Current Event Teams ({teamHistory.length})
            </h2>
          </div>
        </div>

        {teamHistory.length === 0 ? (
          <p className="text-xs text-ink-400">
            No event team registrations yet. Visit Events Directory to create or join a 4–5 student
            team for an upcoming event.
          </p>
        ) : (
          <div className="space-y-3">
            {teamHistory.map((item) => (
              <div
                key={`${item.eventId}-${item.teamId}`}
                className="space-y-3 rounded-lg border border-surface-800 bg-surface-950/60 p-4 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-medium text-ink-50">{item.eventTitle}</span>
                      <StatusBadge tone={item.eventStatus === 'live' ? 'success' : 'neutral'}>
                        {item.eventStatus.toUpperCase()}
                      </StatusBadge>
                    </div>
                    <p className="mt-0.5 text-ink-300">
                      Team: <strong className="text-ink-50">{item.teamName}</strong> · Role:{' '}
                      <span className="font-mono">{item.memberRole}</span> · {item.memberCount}{' '}
                      member(s)
                    </p>
                  </div>

                  <div className="text-right font-mono">
                    <p className="text-sm font-medium text-brand-500">
                      Individual: {item.individualScore.toFixed(2)} pts
                    </p>
                    <p className="text-[11px] text-ink-400">
                      Team Score {item.teamScore.toFixed(2)} · Peer {item.peerRatingAvg.toFixed(2)}★
                      (×{item.peerMultiplier.toFixed(2)})
                    </p>
                  </div>
                </div>

                {item.teammates.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-surface-800 pt-2.5">
                    <span className="text-[11px] text-ink-400">Roster:</span>
                    {item.teammates.map((tm) => (
                      <span
                        key={`${item.teamId}-${tm.email ?? tm.displayName}`}
                        className="rounded border border-surface-800 bg-surface-900 px-2 py-0.5 font-mono text-[11px] text-ink-200"
                      >
                        {tm.displayName} ({tm.memberRole})
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-3">
                  <Link
                    to={`/events/${item.eventSlug}/leaderboard`}
                    className="font-medium text-brand-500 hover:underline"
                  >
                    View Dual Leaderboard →
                  </Link>
                  <Link
                    to={APP_ROUTES.teamVoting}
                    className="font-medium text-ink-200 hover:text-brand-500"
                  >
                    Open Peer Voting →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}
