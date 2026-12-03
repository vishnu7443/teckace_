import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Lock,
  ShieldAlert,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { type BadgeTone, StatusBadge } from '@/components/feedback/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import { ChallengeHost } from '@/features/challenge-engine';
import { EventCompletionSuccessView } from '@/features/team/components/EventCompletionSuccessView';
import {
  useAdvanceBlindLevelMutation,
  useCompleteTeamEventMutation,
  useCountdownClock,
  useDocumentTitle,
  useSubmitChallengeResponseMutation,
  useTeamActivities,
  useTeamLevelDetail,
  useTeamLevels,
  useTeamPortalContext,
  useTeamSubmissionsOverview,
  useUnlockHintMutation,
} from '@/hooks';
import type { EventCompletionNoticePayload, TeamChallengeStatus } from '@/types';
import { cn, formatDurationRemaining } from '@/utils';

const CHALLENGE_NAV_TONE: Record<TeamChallengeStatus, BadgeTone> = {
  unattempted: 'neutral',
  in_progress: 'warning',
  pending_manual_review: 'info',
  solved: 'success',
  exhausted: 'danger',
};

export function TeamLevelDetailPage() {
  const { id: routeId, levelId: routeLevelId } = useParams();
  const resolvedLevelId = routeId ?? routeLevelId;
  const navigate = useNavigate();

  const { data, dataUpdatedAt, isLoading, isError, error, refetch } =
    useTeamLevelDetail(resolvedLevelId);
  const isUnlockedWorkspace = Boolean(
    data?.authorized && data.levelStatus !== 'locked' && data.level?.lockStatus !== 'locked',
  );
  const eventIdForQueries = data?.event?.id;

  const levelsQuery = useTeamLevels(eventIdForQueries, isUnlockedWorkspace);
  const activitiesQuery = useTeamActivities(eventIdForQueries, isUnlockedWorkspace);
  const submissionsQuery = useTeamSubmissionsOverview(eventIdForQueries, isUnlockedWorkspace);
  const portalQuery = useTeamPortalContext(eventIdForQueries, isUnlockedWorkspace);

  const submitMutation = useSubmitChallengeResponseMutation(resolvedLevelId);
  const hintMutation = useUnlockHintMutation();
  const completeEventMutation = useCompleteTeamEventMutation();
  const advanceBlindLevelMutation = useAdvanceBlindLevelMutation();

  const [trackedLevelId, setTrackedLevelId] = useState<string | undefined>(resolvedLevelId);
  const [selectedChallengeId, setSelectedChallengeId] = useState<string | null>(null);
  const [newlyUnlockedLevelId, setNewlyUnlockedLevelId] = useState<string | null>(null);
  const [justFinishedEventNotice, setJustFinishedEventNotice] =
    useState<EventCompletionNoticePayload | null>(null);
  const [reviewingCompleted, setReviewingCompleted] = useState(false);

  if (trackedLevelId !== resolvedLevelId) {
    setTrackedLevelId(resolvedLevelId);
    setSelectedChallengeId(null);
    setNewlyUnlockedLevelId(null);
    setJustFinishedEventNotice(null);
    setReviewingCompleted(false);
  }

  useDocumentTitle(data?.level ? `${data.level.code}: ${data.level.title}` : 'Level Workspace');

  const isTimerFrozen = data?.event ? data.event.status !== 'live' : true;
  const remainingDisplayMs = useCountdownClock(
    data?.event?.remainingMs ?? null,
    dataUpdatedAt,
    isTimerFrozen,
  );

  if (isLoading) {
    return (
      <LoadingState
        label="Opening level workspace..."
        detail="Verifying level unlock authorization and loading published challenges."
      />
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="Unable to load level"
        message={error instanceof Error ? error.message : 'Unexpected backend error.'}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  if (!data || !data.authorized || !data.level || !data.event || !data.team) {
    return (
      <section aria-labelledby="level-unavailable-heading" className="mx-auto max-w-2xl space-y-4">
        <Card className="space-y-4 border-status-danger/30 p-6">
          <div className="flex items-center justify-between">
            <StatusBadge tone="danger">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              {data?.errorCode ?? 'UNAVAILABLE'}
            </StatusBadge>
            <Link
              to={APP_ROUTES.teamLevels}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-500 hover:text-brand-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Levels
            </Link>
          </div>
          <h1 id="level-unavailable-heading" className="text-xl font-bold text-ink-50">
            Level Not Accessible
          </h1>
          <p className="text-sm text-ink-200">
            {data?.reason ??
              'This level is unpublished, missing, or outside your team authorization.'}
          </p>
        </Card>
      </section>
    );
  }

  if (data.levelStatus === 'locked' || data.level.lockStatus === 'locked') {
    return (
      <section aria-labelledby="level-locked-heading" className="mx-auto max-w-2xl space-y-4">
        <Card className="space-y-4 p-6">
          <div className="flex items-center justify-between">
            <StatusBadge tone="warning">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              LEVEL LOCKED
            </StatusBadge>
            <span className="font-mono text-xs text-ink-400">
              LEVEL {data.level.sortOrder} · {data.level.code}
            </span>
          </div>
          <h1 id="level-locked-heading" className="text-xl font-bold text-ink-50">
            {data.level.title}
          </h1>
          <p className="text-sm text-ink-200">{data.level.unlockExplanation}</p>
          <p className="text-xs text-ink-400">
            Challenges remain hidden until backend progression requirements are met.
          </p>
          <div className="pt-2">
            <Link
              to={APP_ROUTES.teamLevels}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-4 py-2 text-xs font-semibold text-surface-900 hover:bg-brand-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Return to Levels Map
            </Link>
          </div>
        </Card>
      </section>
    );
  }

  const challenges = data.challenges ?? [];
  const activeChallenge =
    challenges.find((c) => c.id === selectedChallengeId) ?? challenges[0] ?? null;
  const activeIndex = activeChallenge
    ? challenges.findIndex((c) => c.id === activeChallenge.id)
    : -1;
  const prevChallenge = activeIndex > 0 ? challenges[activeIndex - 1] : undefined;
  const nextChallenge =
    activeIndex >= 0 && activeIndex < challenges.length - 1
      ? challenges[activeIndex + 1]
      : undefined;

  const timerText =
    data.event.status === 'paused' && remainingDisplayMs !== null
      ? `${formatDurationRemaining(remainingDisplayMs)} (Paused)`
      : data.event.status === 'closed'
        ? '00:00 (Closed)'
        : remainingDisplayMs !== null
          ? formatDurationRemaining(remainingDisplayMs)
          : 'Untimed';

  const allLevelsList = levelsQuery.data?.levels ?? [];
  const nextIncompleteLevel = allLevelsList.find(
    (lvl) => lvl.id !== resolvedLevelId && lvl.lockStatus !== 'completed',
  );
  const nextUnlockTargetId =
    newlyUnlockedLevelId && newlyUnlockedLevelId !== resolvedLevelId
      ? newlyUnlockedLevelId
      : nextIncompleteLevel?.lockStatus === 'unlocked'
        ? nextIncompleteLevel.id
        : null;

  const isCurrentLevelCompleted = data.level.lockStatus === 'completed';
  const areAllLevelsCompleted =
    allLevelsList.length > 0 && allLevelsList.every((lvl) => lvl.lockStatus === 'completed');

  const hasPendingManualReview =
    challenges.some(
      (c) => c.teamState.status === 'pending_manual_review' || c.evaluationMode === 'manual',
    ) ||
    (submissionsQuery.data?.submissions ?? []).some(
      (s) => s.evaluationStatus === 'pending_manual',
    ) ||
    (activitiesQuery.data?.activities ?? []).some(
      (a) =>
        !a.teamState.isResultReleased &&
        ['submitted', 'under_review', 'revision_requested'].includes(a.teamState.currentStatus),
    );

  const liveTeamScore =
    portalQuery.data?.activeContext?.metrics.totalEarnedPoints ??
    challenges.reduce((sum, c) => (c.teamState.status === 'solved' ? sum + c.maxPoints : sum), 0);

  const completionKind =
    justFinishedEventNotice?.kind ?? (hasPendingManualReview ? 'pending_admin' : 'auto_released');
  const displayTeamMarks = justFinishedEventNotice?.score ?? liveTeamScore;

  const buildCompletionNotice = (
    overrideScore?: number,
    overridePendingManual?: boolean,
  ): EventCompletionNoticePayload => ({
    kind: (overridePendingManual ?? hasPendingManualReview) ? 'pending_admin' : 'auto_released',
    eventTitle: data.event?.title ?? 'Event',
    teamName: data.team?.name ?? 'Team',
    score: overrideScore ?? liveTeamScore,
    sourceLabel: data.level?.title,
  });

  const handleFinishEventAndRedirect = async (targetRoute: string): Promise<void> => {
    const completionPayload = buildCompletionNotice();
    if (data.event?.id) {
      await completeEventMutation.mutateAsync(data.event.id).catch(() => undefined);
    }
    void navigate(targetRoute, { state: { eventCompletionNotice: completionPayload } });
  };

  const isEventFinished = Boolean(
    justFinishedEventNotice ?? (isCurrentLevelCompleted && areAllLevelsCompleted),
  );

  if (isEventFinished && !reviewingCompleted) {
    return (
      <EventCompletionSuccessView
        eventId={data.event.id}
        eventTitle={data.event.title}
        eventSlug={data.event.slug}
        eventType={data.event.eventType ?? portalQuery.data?.activeContext?.event.eventType}
        teamName={data.team.name}
        memberRole={data.team.memberRole}
        completionKind={completionKind}
        teamScore={displayTeamMarks}
        timerText={timerText}
        levels={allLevelsList}
        challenges={challenges}
        sourceLabel={data.level.title}
        busy={completeEventMutation.isPending}
        onBackToDashboard={() => {
          void handleFinishEventAndRedirect(APP_ROUTES.teamDashboard);
        }}
        onProceedToPeerVoting={() => {
          void handleFinishEventAndRedirect(APP_ROUTES.teamVoting);
        }}
        onReviewWork={() => {
          setReviewingCompleted(true);
        }}
      />
    );
  }

  return (
    <section aria-labelledby="level-detail-heading" className="space-y-6">
      {/* Level Header Card */}
      <Card className="space-y-4 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={APP_ROUTES.teamLevels}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-500 hover:text-brand-400"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                All Levels
              </Link>
              <span className="text-ink-500">/</span>
              <span className="font-mono text-xs text-ink-400">
                LEVEL {data.level.sortOrder} · {data.level.code}
              </span>
              <StatusBadge tone={data.level.lockStatus === 'completed' ? 'success' : 'info'}>
                {data.level.lockStatus === 'completed' ? (
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                ) : null}
                {data.level.lockStatus.toUpperCase()}
              </StatusBadge>
            </div>
            <h1
              id="level-detail-heading"
              className="text-3xl font-normal tracking-[-0.025em] text-ink-50"
            >
              {data.level.title}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded border border-surface-800 bg-surface-850 px-3 py-1.5 text-right">
              <p className="text-[11px] uppercase tracking-wide text-ink-400">Remaining</p>
              <p className="flex items-center gap-1 font-mono text-sm font-medium tabular-nums text-ink-50">
                <Clock className="h-3.5 w-3.5 text-accent-400" aria-hidden="true" />
                {timerText}
              </p>
            </div>
          </div>
        </div>

        {data.level.storyNarrative ? (
          <div className="rounded border-l-4 border-l-brand-500 border border-sage-200 bg-sage-100/70 px-4 py-3 text-xs leading-relaxed text-ink-200">
            {data.level.storyNarrative}
          </div>
        ) : null}

        {data.level.description ? (
          <p className="text-xs text-ink-400">{data.level.description}</p>
        ) : null}
      </Card>

      {isEventFinished && reviewingCompleted ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-success/40 bg-status-success/10 px-4 py-3 text-xs"
        >
          <div className="flex items-center gap-2 font-medium text-ink-50">
            <Trophy className="h-4 w-4 shrink-0 text-status-success" aria-hidden="true" />
            <span>
              Event completed ({displayTeamMarks.toFixed(2)} pts). Inspecting answers in read-only
              review mode.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                setReviewingCompleted(false);
              }}
            >
              View Completion Summary
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={completeEventMutation.isPending}
              onClick={() => {
                void handleFinishEventAndRedirect(APP_ROUTES.teamDashboard);
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Team Dashboard
            </Button>
          </div>
        </div>
      ) : nextUnlockTargetId ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sage-300 bg-sage-100 px-4 py-3 text-xs"
        >
          <div className="flex items-center gap-2 font-medium text-ink-50">
            <Sparkles className="h-4 w-4 shrink-0 text-status-success" aria-hidden="true" />
            <span>Level progress unlocked! A new competition room is now open for your team.</span>
          </div>
          <Link
            to={`/team/level/${nextUnlockTargetId}`}
            onClick={() => {
              setNewlyUnlockedLevelId(null);
            }}
            className="inline-flex items-center gap-1 rounded bg-brand-500 px-3.5 py-1.5 font-medium text-surface-900 hover:bg-brand-400"
          >
            Go to Unlocked Level
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      ) : null}

      {challenges.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-semibold text-ink-50">No Published Challenges in This Level</p>
          <p className="mt-1 text-xs text-ink-400">
            Organizers have not published challenges for this room yet.
          </p>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Challenge Navigator Sidebar */}
          <aside aria-label="Level challenge navigation" className="space-y-3 lg:col-span-4">
            <Card className="space-y-3 p-4">
              <div className="flex items-center justify-between border-b border-surface-800 pb-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                  Challenges ({challenges.length})
                </h2>
                <span className="font-mono text-[11px] text-ink-400">
                  {reviewingCompleted
                    ? `${String(challenges.filter((c) => c.teamState.status === 'solved').length)} solved`
                    : `${String(challenges.filter((c) => c.teamState.attemptsUsed > 0).length)}/${String(challenges.length)} answered`}
                </span>
              </div>

              <ul className="space-y-2">
                {challenges.map((chg) => {
                  const isCurrent = chg.id === activeChallenge?.id;
                  const isRecorded = chg.teamState.attemptsUsed > 0;
                  return (
                    <li key={chg.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedChallengeId(chg.id);
                        }}
                        aria-current={isCurrent ? 'step' : undefined}
                        className={cn(
                          'w-full rounded-lg border p-3 text-left transition-colors cursor-pointer',
                          isCurrent
                            ? 'border-brand-500 bg-brand-500/8'
                            : 'border-surface-800 bg-surface-950/40 hover:border-surface-700 hover:bg-surface-850/50',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-ink-400">
                            #{chg.sortOrder} · {chg.questionType.replace('_', ' ')}
                          </span>
                          <StatusBadge
                            tone={
                              reviewingCompleted
                                ? CHALLENGE_NAV_TONE[chg.teamState.status]
                                : isRecorded
                                  ? 'info'
                                  : 'neutral'
                            }
                          >
                            {reviewingCompleted
                              ? chg.teamState.status.replace(/_/g, ' ')
                              : isRecorded
                                ? 'recorded'
                                : 'unattempted'}
                          </StatusBadge>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-ink-50">{chg.title}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-ink-400">
                          {chg.maxPoints.toFixed(0)} pts
                          {chg.attemptLimit !== null
                            ? ` · ${String(chg.teamState.attemptsUsed)}/${String(chg.attemptLimit)} tries`
                            : ''}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </aside>

          {/* Active Challenge Workspace */}
          <div className="space-y-4 lg:col-span-8">
            {activeChallenge ? (
              <ChallengeHost
                key={activeChallenge.id}
                challenge={activeChallenge}
                eventStatus={data.event.status}
                teamId={data.team.id}
                reviewMode={reviewingCompleted}
                hasNextChallenge={Boolean(nextChallenge)}
                onNextChallenge={() => {
                  if (nextChallenge) {
                    setSelectedChallengeId(nextChallenge.id);
                  }
                }}
                onSubmitResponse={async (challengeId, idempotencyKey, payload) => {
                  const res = await submitMutation.mutateAsync({
                    eventId: data.event?.id ?? '',
                    challengeId,
                    idempotencyKey,
                    payload,
                  });
                  const firstNew = res.newlyUnlockedLevelIds.find((id) => id !== resolvedLevelId);
                  const remainingOtherLevels = allLevelsList.some(
                    (lvl) => lvl.id !== resolvedLevelId && lvl.lockStatus !== 'completed',
                  );
                  const allReqChallengesInLevelAttempted = challenges.every(
                    (c) =>
                      c.id === challengeId ||
                      !c.isRequired ||
                      c.teamState.attemptsUsed > 0 ||
                      c.teamState.status === 'solved' ||
                      c.teamState.status === 'pending_manual_review',
                  );

                  if (firstNew) {
                    setNewlyUnlockedLevelId(firstNew);
                  } else if (allReqChallengesInLevelAttempted && remainingOtherLevels) {
                    const adv = await advanceBlindLevelMutation
                      .mutateAsync({
                        eventId: data.event?.id ?? '',
                        levelId: resolvedLevelId ?? '',
                      })
                      .catch(() => null);
                    if (adv?.unlockedLevelIds[0]) {
                      setNewlyUnlockedLevelId(adv.unlockedLevelIds[0]);
                    } else if (adv?.allLevelsCompleted) {
                      const refreshedPortal = await portalQuery.refetch();
                      const updatedScore =
                        refreshedPortal.data?.activeContext?.metrics.totalEarnedPoints ??
                        liveTeamScore;
                      const isPendingManual =
                        res.challengeStatus === 'pending_manual_review' || hasPendingManualReview;
                      if (data.event?.id) {
                        await completeEventMutation
                          .mutateAsync(data.event.id)
                          .catch(() => undefined);
                      }
                      setJustFinishedEventNotice(
                        buildCompletionNotice(updatedScore, isPendingManual),
                      );
                    }
                  } else if (!remainingOtherLevels && allReqChallengesInLevelAttempted) {
                    const refreshedPortal = await portalQuery.refetch();
                    const updatedScore =
                      refreshedPortal.data?.activeContext?.metrics.totalEarnedPoints ??
                      liveTeamScore +
                        (res.challengeStatus === 'solved'
                          ? (challenges.find((c) => c.id === challengeId)?.maxPoints ?? 0)
                          : 0);
                    const isPendingManual =
                      res.challengeStatus === 'pending_manual_review' || hasPendingManualReview;
                    if (data.event?.id) {
                      await completeEventMutation.mutateAsync(data.event.id).catch(() => undefined);
                    }
                    setJustFinishedEventNotice(
                      buildCompletionNotice(updatedScore, isPendingManual),
                    );
                  }
                  return res;
                }}
                onUnlockHint={async (hintId, idempotencyKey) => {
                  return hintMutation.mutateAsync({
                    eventId: data.event?.id ?? '',
                    hintId,
                    idempotencyKey,
                  });
                }}
              />
            ) : null}

            <div className="flex items-center justify-between gap-3">
              <Button
                variant="secondary"
                size="sm"
                disabled={!prevChallenge}
                onClick={() => {
                  if (prevChallenge) {
                    setSelectedChallengeId(prevChallenge.id);
                  }
                }}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Previous Challenge
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!nextChallenge}
                onClick={() => {
                  if (nextChallenge) {
                    setSelectedChallengeId(nextChallenge.id);
                  }
                }}
              >
                Next Challenge
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
