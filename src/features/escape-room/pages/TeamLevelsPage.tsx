import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Layers,
  Lock,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { type BadgeTone, StatusBadge } from '@/components/feedback/StatusBadge';
import { Card } from '@/components/ui/Card';
import { getEventFormatDefinition } from '@/config/eventFormatCatalog';
import { APP_ROUTES } from '@/config/routes';
import { useAuth } from '@/features/auth';
import { useSelectedStudentEventId } from '@/features/team/selectedEventStore';
import { useCountdownClock, useDocumentTitle, useTeamLevels } from '@/hooks';
import type { EventStatus, TeamLevelStatus } from '@/types';
import { formatDurationRemaining } from '@/utils';

const LEVEL_STATUS_TONE: Record<TeamLevelStatus, BadgeTone> = {
  locked: 'neutral',
  unlocked: 'info',
  completed: 'success',
};

const EVENT_STATUS_TONE: Record<EventStatus, BadgeTone> = {
  draft: 'neutral',
  published: 'info',
  live: 'success',
  paused: 'warning',
  closed: 'neutral',
  archived: 'neutral',
};

export function TeamLevelsPage() {
  useDocumentTitle('Challenge Levels');
  const { user } = useAuth();
  const selectedEventId = useSelectedStudentEventId(user?.id);

  const { data, dataUpdatedAt, isLoading, isError, error, refetch } =
    useTeamLevels(selectedEventId);

  const event = data?.event;
  const isTimerFrozen = event ? event.status !== 'live' : true;
  const remainingDisplayMs = useCountdownClock(
    event?.remainingMs ?? null,
    dataUpdatedAt,
    isTimerFrozen,
  );

  if (isLoading) {
    return (
      <LoadingState
        label="Loading competition levels..."
        detail="Verifying team authorization and level progression from server."
      />
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="Unable to load challenge levels"
        message={error instanceof Error ? error.message : 'Unexpected backend error.'}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  if (!data) {
    return (
      <ErrorState
        title="Level data unavailable"
        message="No response received from progression server."
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  if (!data.authorized || !data.event || !data.team) {
    return (
      <section aria-labelledby="levels-restricted-heading" className="mx-auto max-w-2xl space-y-4">
        <Card className="space-y-4 border-status-danger/30 p-6">
          <div className="flex items-center justify-between">
            <StatusBadge tone="danger">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              {data.errorCode ?? 'ACCESS RESTRICTED'}
            </StatusBadge>
            <Link
              to={APP_ROUTES.teamDashboard}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-500 hover:text-brand-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Team Dashboard
            </Link>
          </div>
          <h1 id="levels-restricted-heading" className="text-xl font-bold text-ink-50">
            Challenge Workspace Unavailable
          </h1>
          <p className="text-sm text-ink-200">
            {data.reason ?? 'You do not currently have access to published competition levels.'}
          </p>
        </Card>
      </section>
    );
  }

  const completedCount = data.levels.filter((lvl) => lvl.lockStatus === 'completed').length;
  const unlockedCount = data.levels.filter((lvl) => lvl.lockStatus !== 'locked').length;
  const timerText =
    data.event.status === 'published'
      ? 'Awaiting Start'
      : data.event.status === 'paused' && remainingDisplayMs !== null
        ? `${formatDurationRemaining(remainingDisplayMs)} (Paused)`
        : data.event.status === 'closed'
          ? '00:00 (Closed)'
          : remainingDisplayMs !== null
            ? formatDurationRemaining(remainingDisplayMs)
            : 'Untimed';

  return (
    <section aria-labelledby="team-levels-heading" className="space-y-6">
      {/* Workspace Header */}
      <div className="studio-hero-wash flex flex-col gap-4 rounded-xl border border-surface-800 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={EVENT_STATUS_TONE[data.event.status]}>
              Event: {data.event.status.toUpperCase()}
            </StatusBadge>
            <StatusBadge tone="neutral">
              Format: {getEventFormatDefinition(data.event.eventType).shortTag}
            </StatusBadge>
            <StatusBadge tone="neutral">Progression: {data.event.progressionMode}</StatusBadge>
            <StatusBadge tone="info">{data.team.name}</StatusBadge>
          </div>
          <h1
            id="team-levels-heading"
            className="text-3xl font-normal tracking-[-0.025em] text-ink-50"
          >
            {data.event.title} — Levels
          </h1>
          <p className="text-xs text-ink-200">
            {unlockedCount} of {data.levels.length} level(s) accessible · {completedCount} completed
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded border border-surface-800 bg-surface-900/90 px-3.5 py-2 text-right">
            <p className="text-[11px] font-medium uppercase tracking-wide text-ink-400">
              Event Timer
            </p>
            <p className="font-mono text-sm font-medium tabular-nums text-ink-50">{timerText}</p>
          </div>

          <Link
            to={APP_ROUTES.teamDashboard}
            className="inline-flex h-9 items-center gap-1.5 rounded border border-surface-700 bg-surface-900 px-3.5 text-xs font-medium text-ink-50 hover:bg-surface-850"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Dashboard
          </Link>
        </div>
      </div>

      {data.event.status === 'paused' ? (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-status-warning/35 bg-status-warning/10 px-4 py-3 text-xs font-medium text-status-warning"
        >
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Competition paused by administrators. Timer is frozen and submissions will reopen once
            resumed.
          </span>
        </div>
      ) : null}

      {data.levels.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 p-10 text-center">
          <Layers className="h-6 w-6 text-ink-500" aria-hidden="true" />
          <h2 className="text-base font-semibold text-ink-50">No Published Levels Yet</h2>
          <p className="max-w-md text-xs text-ink-400">
            Published competition rooms will appear here dynamically once organizers start the event
            or release levels.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.levels.map((level) => {
            const isLocked = level.lockStatus === 'locked';
            const isCompleted = level.lockStatus === 'completed';

            return (
              <Card
                key={level.id}
                className={
                  isLocked
                    ? 'flex flex-col justify-between gap-4 border-surface-800 bg-surface-850/60'
                    : 'flex flex-col justify-between gap-4 border-surface-800 bg-surface-900 transition-colors hover:border-brand-500/40'
                }
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-ink-400">
                      LEVEL {level.sortOrder} · {level.code}
                    </span>
                    <StatusBadge tone={LEVEL_STATUS_TONE[level.lockStatus]}>
                      {isCompleted ? (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      ) : isLocked ? (
                        <Lock className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Unlock className="h-3 w-3" aria-hidden="true" />
                      )}
                      {level.lockStatus.toUpperCase()}
                    </StatusBadge>
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-xl font-medium tracking-tight text-ink-50">
                      {level.title}
                    </h2>
                    {level.description ? (
                      <p className="text-xs leading-relaxed text-ink-400">{level.description}</p>
                    ) : null}
                  </div>

                  {!isLocked && level.challengeCount > 0 ? (
                    <div className="space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-850">
                        <div
                          className="h-full rounded-full bg-brand-500 transition-all"
                          style={{
                            width: `${String(Math.round((level.solvedCount / level.challengeCount) * 100))}%`,
                          }}
                        />
                      </div>
                    </div>
                  ) : null}

                  {isLocked ? (
                    <div className="rounded border border-surface-800 bg-surface-900/90 px-3.5 py-2.5 text-xs text-ink-200">
                      <span className="font-medium text-ink-50">How to unlock: </span>
                      {level.unlockExplanation}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-surface-800 pt-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs text-ink-400">
                    <span className="font-mono tabular-nums">
                      Solved: {level.solvedCount}/{level.challengeCount}
                    </span>
                    <span className="font-mono tabular-nums">
                      {level.totalPointsAvailable.toFixed(0)} max pts
                    </span>
                    {level.timeLimitSeconds !== null ? (
                      <span className="font-mono tabular-nums">
                        Cap: {Math.ceil(level.timeLimitSeconds / 60)}m
                      </span>
                    ) : null}
                  </div>

                  {isLocked ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-500">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      Locked
                    </span>
                  ) : (
                    <Link
                      to={`/team/level/${level.id}`}
                      className="inline-flex items-center gap-1.5 rounded bg-brand-500 px-4 py-2 text-xs font-medium text-surface-900 hover:bg-brand-400"
                    >
                      {isCompleted ? 'Review Level' : 'Open Level'}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
