import { ArrowLeft, ArrowRight, CheckCircle2, FileText, Lock, Layers } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import { useAuth } from '@/features/auth';
import { ACTIVITY_RENDERER_REGISTRY, getActivityStatusMeta } from '@/features/activity-engine';
import { useSelectedStudentEventId } from '@/features/team/selectedEventStore';
import { useDocumentTitle, useTeamActivities } from '@/hooks';
import type { ActivityType } from '@/types';

export function TeamActivitiesPage() {
  useDocumentTitle('Team Activities');
  const { user } = useAuth();
  const selectedEventId = useSelectedStudentEventId(user?.id);
  const { data, isLoading, isError, error, refetch } = useTeamActivities(selectedEventId);

  if (isLoading) {
    return (
      <LoadingState
        label="Loading event activities..."
        detail="Verifying team authorization and multi-format tasks."
      />
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="Unable to load activities"
        message={error instanceof Error ? error.message : 'Unexpected backend error.'}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  if (!data?.authorized) {
    return (
      <Card className="mx-auto max-w-2xl space-y-4 p-6">
        <StatusBadge tone="warning">Restricted</StatusBadge>
        <h1 className="text-xl font-bold text-ink-50">Activities Unavailable</h1>
        <p className="text-sm text-ink-400">
          {data?.reason ?? 'No active team registration was resolved for event activities.'}
        </p>
        <Link
          to={APP_ROUTES.teamDashboard}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-500 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Team Dashboard
        </Link>
      </Card>
    );
  }

  return (
    <section aria-labelledby="team-activities-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <StatusBadge tone="info">{data.team?.name ?? 'Team Workspace'}</StatusBadge>
          <h1
            id="team-activities-heading"
            className="text-3xl font-normal tracking-[-0.025em] text-ink-50"
          >
            Event Activities & Tasks
          </h1>
          <p className="text-sm text-ink-400">
            {data.event?.title ?? 'Active Event'} · Authoritative score:{' '}
            <span className="font-mono font-medium text-brand-500">
              {(data.scoreSnapshot?.effectiveScore ?? 0).toFixed(2)} pts
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to={APP_ROUTES.teamLevels}
            className="inline-flex h-9 items-center gap-1.5 rounded border border-surface-700 bg-surface-900 px-3.5 text-xs font-medium text-ink-50 hover:bg-surface-850"
          >
            <Layers className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
            Challenge Levels
          </Link>
          <Link
            to={APP_ROUTES.teamDashboard}
            className="inline-flex h-9 items-center gap-1.5 rounded border border-surface-700 bg-surface-900 px-3.5 text-xs font-medium text-ink-50 hover:bg-surface-850"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Dashboard
          </Link>
        </div>
      </div>

      {data.activities.length === 0 ? (
        <Card className="p-6 text-sm text-ink-400">
          No published activities configured for this event yet.
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.activities.map((act) => {
            const reg = Object.hasOwn(ACTIVITY_RENDERER_REGISTRY, act.activityType)
              ? ACTIVITY_RENDERER_REGISTRY[act.activityType as ActivityType]
              : null;
            const statusMeta = getActivityStatusMeta(act.teamState.currentStatus);
            const isLocked = act.availabilityStatus === 'locked';

            return (
              <Card key={act.id} className="flex flex-col justify-between gap-4 p-5">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone="neutral">{reg?.shortTag ?? act.activityType}</StatusBadge>
                      <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
                    </div>
                    <span className="font-mono text-xs text-ink-400">{act.maxScore} pts</span>
                  </div>

                  <h2 className="text-lg font-medium text-ink-50">{act.title}</h2>
                  {act.description ? (
                    <p className="text-xs leading-relaxed text-ink-400">{act.description}</p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-ink-400">
                    <span>Eval: {act.evaluationMode}</span>
                    {act.taskAssetCount > 0 ? (
                      <span className="inline-flex items-center gap-1">
                        <FileText className="h-3 w-3" aria-hidden="true" />
                        {act.taskAssetCount} file(s)
                      </span>
                    ) : null}
                    {act.teamState.isResultReleased &&
                    act.teamState.releasedAwardedScore !== null ? (
                      <span className="inline-flex items-center gap-1 text-status-success">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Awarded: {act.teamState.releasedAwardedScore} pts
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-surface-800 pt-3">
                  <span className="inline-flex items-center gap-1 text-[11px] text-ink-400">
                    {isLocked ? (
                      <Lock className="h-3 w-3 text-status-warning" aria-hidden="true" />
                    ) : null}
                    {act.availabilityReason}
                  </span>

                  <Link
                    to={`/team/activities/${act.id}`}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded bg-brand-500 px-3 text-xs font-medium text-surface-900 hover:bg-brand-400"
                  >
                    <span>Open</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
