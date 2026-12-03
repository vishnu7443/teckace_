import {
  Award,
  Bell,
  Check,
  Clock,
  Copy,
  Layers,
  LogOut,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Trophy,
  UserCheck,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { type BadgeTone, StatusBadge } from '@/components/feedback/StatusBadge';
import { TransientToast } from '@/components/feedback/TransientToast';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { getEventFormatDefinition } from '@/config/eventFormatCatalog';
import { APP_ROUTES } from '@/config/routes';
import { useAuth } from '@/features/auth';
import { ChallengeAnswerReviewPanel } from '@/features/team/components/ChallengeAnswerReviewPanel';
import { TeamEnrollmentPanel } from '@/features/team/components/TeamEnrollmentPanel';
import {
  setSelectedStudentEventId,
  useSelectedStudentEventId,
} from '@/features/team/selectedEventStore';
import {
  useAdminManageableEvents,
  useCountdownClock,
  useDocumentTitle,
  usePublicEvents,
  useTeamInviteInfo,
  useTeamPortalContext,
  useTeamSubmissionsOverview,
  useTransientNotice,
} from '@/hooks';
import type {
  AnnouncementSeverity,
  EventCompletionNoticePayload,
  EventStatus,
  TeamStatus,
} from '@/types';
import { formatDurationRemaining } from '@/utils';

function extractCompletionNotice(state: unknown): EventCompletionNoticePayload | undefined {
  if (typeof state !== 'object' || state === null || !('eventCompletionNotice' in state)) {
    return undefined;
  }
  const candidate = (state as { eventCompletionNotice?: unknown }).eventCompletionNotice;
  if (typeof candidate !== 'object' || candidate === null) {
    return undefined;
  }
  const rec = candidate as Record<string, unknown>;
  if (
    (rec.kind === 'auto_released' || rec.kind === 'pending_admin') &&
    typeof rec.eventTitle === 'string' &&
    typeof rec.teamName === 'string'
  ) {
    return {
      kind: rec.kind,
      eventTitle: rec.eventTitle,
      teamName: rec.teamName,
      score: typeof rec.score === 'number' ? rec.score : null,
      sourceLabel: typeof rec.sourceLabel === 'string' ? rec.sourceLabel : undefined,
    };
  }
  return undefined;
}

const EVENT_STATUS_TONE: Record<EventStatus, BadgeTone> = {
  draft: 'neutral',
  published: 'info',
  live: 'success',
  paused: 'warning',
  closed: 'neutral',
  archived: 'neutral',
};

const TEAM_STATUS_TONE: Record<TeamStatus, BadgeTone> = {
  registered: 'info',
  active: 'success',
  disqualified: 'danger',
  withdrawn: 'warning',
};

const ANNOUNCEMENT_TONE: Record<AnnouncementSeverity, BadgeTone> = {
  info: 'info',
  warning: 'warning',
  urgent: 'danger',
};

export function TeamDashboardPage() {
  useDocumentTitle('Team Dashboard');

  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { signOut, user } = useAuth();
  const storedEventId = useSelectedStudentEventId(user?.id);
  const urlEventId = searchParams.get('eventId') ?? undefined;
  const effectiveEventId = urlEventId ?? storedEventId;

  const [signingOut, setSigningOut] = useState(false);
  const [dismissedCompletionNotice, setDismissedCompletionNotice] = useState(false);
  const [showOnboardingLeader, setShowOnboardingLeader] = useState(false);
  const [showNextEventEnroll, setShowNextEventEnroll] = useState(false);
  const [nextEventSuccessNotice, setNextEventSuccessNotice] = useTransientNotice<string>();
  const [copiedShareCode, setCopiedShareCode] = useState(false);

  const { data, dataUpdatedAt, isLoading, isError, error, refetch } =
    useTeamPortalContext(effectiveEventId);
  const isNoMembership = data?.resolutionStatus === 'no_team_membership';
  const adminAccessQuery = useAdminManageableEvents(isNoMembership);
  const publicEventsQuery = usePublicEvents(
    (isNoMembership && showOnboardingLeader) || showNextEventEnroll,
  );

  const active = data?.activeContext ?? null;
  const inviteInfoQuery = useTeamInviteInfo(active?.event.id);
  const completedSubmissionsQuery = useTeamSubmissionsOverview(
    active?.event.id,
    Boolean(active?.event.id && active.metrics.progressPct === 100),
  );
  const isTimerFrozen = active ? active.event.status !== 'live' : true;
  const remainingDisplayMs = useCountdownClock(
    active?.metrics.remainingMs ?? null,
    dataUpdatedAt,
    isTimerFrozen,
  );

  const handleSelectEventId = (eventId: string | undefined): void => {
    setSelectedStudentEventId(eventId, user?.id);
    if (eventId) {
      setSearchParams({ eventId }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  const handleCopyShareCode = async (code: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedShareCode(true);
      window.setTimeout(() => {
        setCopiedShareCode(false);
      }, 2000);
    } catch {
      // Clipboard API unavailable in restricted contexts.
    }
  };

  const handleSignOut = async (): Promise<void> => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
      void navigate(APP_ROUTES.home, { replace: true, state: { signedOut: true } });
    }
  };

  if (isLoading) {
    return (
      <LoadingState
        label="Resolving team identity..."
        detail="Loading verified team registration and event status from database."
      />
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="Unable to resolve team dashboard"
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
        title="Team context unavailable"
        message="No response received from identity verification service."
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  if (data.resolutionStatus === 'no_team_membership') {
    if (adminAccessQuery.isLoading) {
      return (
        <LoadingState
          label="Checking organizer workspace..."
          detail="Account has no active student team; verifying Admin Studio access."
        />
      );
    }

    if (adminAccessQuery.data?.authorized) {
      return <Navigate to={APP_ROUTES.adminRoot} replace />;
    }

    return (
      <section aria-labelledby="no-membership-heading" className="mx-auto max-w-2xl space-y-4">
        <Card className="space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StatusBadge tone="info">Student Team Onboarding</StatusBadge>
            <Button
              variant="secondary"
              size="sm"
              disabled={signingOut}
              onClick={() => {
                void handleSignOut();
              }}
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </Button>
          </div>

          <TeamEnrollmentPanel
            headingLevel={1}
            headingId="no-membership-heading"
            title="Enter Team Join Code"
            subtitle={`Signed in as ${data.profile.displayName} (${user?.email ?? 'student account'}). Enter the Team Code shared by your Team Leader to join your team — only the Team Leader creates a new team.`}
            openEvents={publicEventsQuery.data ?? []}
            openEventsLoading={publicEventsQuery.isLoading}
            onLeaderToggleOpen={() => {
              setShowOnboardingLeader(true);
            }}
            onJoined={async (result) => {
              handleSelectEventId(result.eventId);
              await refetch();
            }}
            onCreated={async (result) => {
              handleSelectEventId(result.eventId);
              await refetch();
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-400">
            <span>All memberships, join codes, and scores are stored persistently.</span>
            <Link to={APP_ROUTES.eventsDirectory} className="text-brand-500 hover:text-brand-400">
              Browse Events →
            </Link>
          </div>
        </Card>
      </section>
    );
  }

  if (
    data.resolutionStatus === 'team_disabled' ||
    data.resolutionStatus === 'event_unavailable' ||
    data.resolutionStatus === 'unauthorized_event' ||
    !active
  ) {
    const title =
      data.resolutionStatus === 'team_disabled'
        ? 'Team Account Disabled or Disqualified'
        : data.resolutionStatus === 'unauthorized_event'
          ? 'Unauthorized Event Access'
          : 'Event Currently Unavailable';

    return (
      <section aria-labelledby="restricted-portal-heading" className="mx-auto max-w-2xl space-y-4">
        <Card className="space-y-4 border-status-danger/40 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <StatusBadge tone="danger">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              {data.resolutionStatus.replace('_', ' ').toUpperCase()}
            </StatusBadge>
            <Button
              variant="secondary"
              size="sm"
              disabled={signingOut}
              onClick={() => {
                void handleSignOut();
              }}
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </Button>
          </div>
          <h1 id="restricted-portal-heading" className="text-xl font-bold text-ink-50">
            {title}
          </h1>
          <p className="text-sm text-ink-200">
            {data.statusDetail?.reason ??
              'Access to this event workspace is restricted by server policy.'}
          </p>
          {data.statusDetail?.teamName ? (
            <p className="text-xs text-ink-400">
              Team: <span className="font-semibold text-ink-200">{data.statusDetail.teamName}</span>
            </p>
          ) : null}
          {effectiveEventId ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                handleSelectEventId(undefined);
              }}
            >
              Return to Authorized Default Event
            </Button>
          ) : null}
        </Card>
      </section>
    );
  }

  const timerLabel =
    active.event.status === 'published'
      ? 'Awaiting Event Start'
      : active.event.status === 'paused' && remainingDisplayMs !== null
        ? `${formatDurationRemaining(remainingDisplayMs)} (Paused)`
        : active.event.status === 'closed'
          ? '00:00 (Closed)'
          : remainingDisplayMs !== null
            ? formatDurationRemaining(remainingDisplayMs)
            : 'Untimed';

  const nextActionTip =
    active.metrics.progressPct === 100
      ? 'All event levels are complete! Cast your teammate Peer Votes to finalize individual scores.'
      : active.event.status === 'published'
        ? 'Your event is scheduled and ready. Stay on this page — rooms unlock as soon as organizers start the clock.'
        : active.event.status === 'live'
          ? 'Competition is live! Open Challenge Levels to begin solving prompts with your teammates.'
          : active.event.status === 'paused'
            ? 'Competition is paused by organizers. Your timer is frozen and any saved drafts are preserved.'
            : 'This event has ended. You can still review past submission attempts below.';

  const routeCompletionNotice = extractCompletionNotice(location.state);

  const hasPendingManualSubs = (completedSubmissionsQuery.data?.submissions ?? []).some(
    (s) => s.evaluationStatus === 'pending_manual',
  );

  const activeCompletionNotice: EventCompletionNoticePayload | null = dismissedCompletionNotice
    ? null
    : (routeCompletionNotice ??
      (active.metrics.progressPct === 100
        ? {
            kind: hasPendingManualSubs ? 'pending_admin' : 'auto_released',
            eventTitle: active.event.title,
            teamName: active.team.name,
            score: active.metrics.totalEarnedPoints,
          }
        : null));

  return (
    <section aria-labelledby="team-dashboard-heading" className="space-y-6">
      {activeCompletionNotice ? (
        <Card
          role="status"
          aria-live="polite"
          className={`space-y-4 p-5 shadow-xs ${
            activeCompletionNotice.kind === 'auto_released'
              ? 'border-status-success/45 bg-status-success/10'
              : 'border-brand-500/40 bg-brand-500/10'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" aria-hidden="true" />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-ink-50">
                    {activeCompletionNotice.eventTitle} — Marks Summary
                  </h2>
                  <StatusBadge
                    tone={activeCompletionNotice.kind === 'auto_released' ? 'success' : 'info'}
                  >
                    {activeCompletionNotice.kind === 'auto_released'
                      ? 'Marks Released'
                      : 'Pending Admin Evaluation'}
                  </StatusBadge>
                </div>
                <p className="text-xs text-ink-200">
                  {activeCompletionNotice.kind === 'auto_released'
                    ? 'Automatic evaluation is complete and your team marks are posted below. Complete Peer Voting so every teammate receives their individual score.'
                    : 'Your submissions are stored safely and awaiting Admin grading and marks release. You can cast teammate Peer Votes right now.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={APP_ROUTES.teamVoting}
                className="inline-flex h-8.5 items-center gap-1.5 rounded bg-brand-500 px-3.5 text-xs font-medium text-surface-900 hover:bg-brand-400"
              >
                <Vote className="h-3.5 w-3.5" aria-hidden="true" />
                Open Peer Voting
              </Link>
              <Link
                to={APP_ROUTES.teamSubmissions}
                className="inline-flex h-8.5 items-center gap-1.5 rounded border border-surface-700 bg-surface-900 px-3.5 text-xs font-medium text-ink-50 hover:bg-surface-850"
              >
                Review Answers
              </Link>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setNextEventSuccessNotice(null);
                  setShowNextEventEnroll(true);
                }}
              >
                <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Join Next Event Team
              </Button>
              <button
                type="button"
                aria-label="Dismiss completion notice"
                onClick={() => {
                  setDismissedCompletionNotice(true);
                }}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded border border-surface-700 bg-surface-900 text-ink-300 hover:bg-surface-850"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-brand-500/35 bg-surface-900/90 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-ink-400">Team Marks</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-brand-500 tabular-nums">
                {activeCompletionNotice.kind === 'auto_released'
                  ? `${(activeCompletionNotice.score ?? active.metrics.totalEarnedPoints).toFixed(2)} pts`
                  : 'Pending Admin'}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-400">
                {activeCompletionNotice.kind === 'auto_released'
                  ? 'Automatic Evaluation Complete'
                  : 'Will be released by Admin'}
              </p>
            </div>

            <div className="rounded-lg border border-surface-800 bg-surface-900/90 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-ink-400">Levels Cleared</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-ink-50 tabular-nums">
                {active.metrics.completedLevelsCount} / {active.metrics.availableLevelsCount}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-400">
                {active.metrics.progressPct}% Complete
              </p>
            </div>

            <div className="rounded-lg border border-surface-800 bg-surface-900/90 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-ink-400">Team Standing</p>
              <p className="mt-1 truncate text-base font-semibold text-ink-50">
                {activeCompletionNotice.teamName}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-400">
                Peer voting computes individual scores
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {nextEventSuccessNotice ? (
        <TransientToast
          message={nextEventSuccessNotice}
          tone="success"
          dismissLabel="Dismiss next event notice"
          onDismiss={() => {
            setNextEventSuccessNotice(null);
          }}
          className="rounded-xl px-4 py-3"
        />
      ) : null}

      {showNextEventEnroll ? (
        <Card className="border-brand-500/40 p-6">
          <TeamEnrollmentPanel
            headingLevel={2}
            title="Join or Create Team for Next Event"
            subtitle="Enter your new Team Leader's join code to join their team, or create a brand new team if you are leading this week's squad."
            openEvents={publicEventsQuery.data ?? []}
            openEventsLoading={publicEventsQuery.isLoading}
            onClose={() => {
              setShowNextEventEnroll(false);
            }}
            onJoined={async (result) => {
              setShowNextEventEnroll(false);
              setDismissedCompletionNotice(false);
              setNextEventSuccessNotice(
                `Joined team ${result.teamName} for ${result.eventTitle ?? 'next event'}! Your workspace has switched to this team.`,
              );
              handleSelectEventId(result.eventId);
              await refetch();
            }}
            onCreated={async (result) => {
              setShowNextEventEnroll(false);
              setDismissedCompletionNotice(false);
              setNextEventSuccessNotice(
                `Created team ${result.teamName} (Share Code: ${result.joinCode})! Your workspace has switched cleanly.`,
              );
              handleSelectEventId(result.eventId);
              await refetch();
            }}
          />
        </Card>
      ) : null}

      {/* Header Bar with Soft Botanical Accent */}
      <div className="studio-hero-wash rounded-xl border border-surface-800 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={TEAM_STATUS_TONE[active.team.status]}>
                <UserCheck className="h-3 w-3" aria-hidden="true" />
                Team: {active.team.status.toUpperCase()}
              </StatusBadge>
              <StatusBadge tone={EVENT_STATUS_TONE[active.event.status]}>
                Event: {active.event.status.toUpperCase()}
              </StatusBadge>
              <StatusBadge tone="info">
                {getEventFormatDefinition(active.event.eventType).shortTag}
              </StatusBadge>
              <StatusBadge tone="neutral">Role: {active.team.memberRole}</StatusBadge>
            </div>
            <h1
              id="team-dashboard-heading"
              className="text-3xl font-normal tracking-[-0.025em] text-ink-50"
            >
              {active.team.name}
            </h1>
            <p className="text-sm text-ink-200">
              {active.event.title} ·{' '}
              <span className="text-ink-400">{active.event.organizationName}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {data.registrations.length > 1 ? (
              <label className="flex items-center gap-2 text-xs text-ink-400">
                <span>Event:</span>
                <select
                  aria-label="Switch authorized event"
                  value={active.event.id}
                  onChange={(e) => {
                    setDismissedCompletionNotice(false);
                    handleSelectEventId(e.target.value);
                  }}
                  className="rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50"
                >
                  {data.registrations.map((reg) => (
                    <option key={reg.eventId} value={reg.eventId}>
                      {reg.eventTitle} ({reg.teamName})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setNextEventSuccessNotice(null);
                setShowNextEventEnroll((prev) => !prev);
              }}
            >
              <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
              {showNextEventEnroll ? 'Close Next Team' : 'Next Event Team'}
            </Button>

            <Link
              to={APP_ROUTES.teamLevels}
              className={`inline-flex h-9 items-center rounded px-4 text-xs font-medium transition-colors ${
                active.metrics.availableLevelsCount > 0
                  ? 'bg-brand-500 text-surface-900 hover:bg-brand-400'
                  : 'border border-surface-700 bg-surface-900 text-ink-50 hover:bg-surface-850'
              }`}
            >
              Challenge Levels
            </Link>

            <Link
              to={APP_ROUTES.teamActivities}
              className={`inline-flex h-9 items-center rounded px-3.5 text-xs font-medium transition-colors ${
                active.metrics.availableLevelsCount === 0
                  ? 'bg-brand-500 text-surface-900 hover:bg-brand-400'
                  : 'border border-surface-700 bg-surface-900 text-ink-50 hover:bg-surface-850'
              }`}
            >
              Open Activities
            </Link>

            <Link
              to={APP_ROUTES.leaderboard.replace(':eventSlug', active.event.slug)}
              className="inline-flex h-9 items-center gap-1.5 rounded border border-surface-700 bg-surface-900 px-3.5 text-xs font-medium text-ink-50 hover:bg-surface-850"
            >
              <Trophy className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
              Live Leaderboard
            </Link>

            <Button
              variant="secondary"
              size="sm"
              disabled={signingOut}
              onClick={() => {
                void handleSignOut();
              }}
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              {signingOut ? 'Signing out...' : 'Sign Out'}
            </Button>
          </div>
        </div>

        <p className="mt-4 rounded border border-surface-800/80 bg-surface-900/80 px-3.5 py-2.5 text-xs text-ink-200">
          <strong className="font-medium text-ink-50">Next Step: </strong>
          {nextActionTip}
        </p>
      </div>

      {/* Dynamic Telemetry Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-400">
            <span>Available Levels</span>
            <Layers className="h-4 w-4 text-brand-500" aria-hidden="true" />
          </div>
          <p className="text-3xl font-normal tabular-nums tracking-tight text-ink-50">
            {active.metrics.availableLevelsCount}
          </p>
          <p className="text-xs text-ink-400">Completed: {active.metrics.completedLevelsCount}</p>
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-400">
            <span>Current Progress</span>
            <TrendingUp className="h-4 w-4 text-accent-400" aria-hidden="true" />
          </div>
          <p className="text-3xl font-normal tabular-nums tracking-tight text-ink-50">
            {active.metrics.progressPct}%
          </p>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-850">
            <div
              className="h-full rounded-full bg-brand-500 transition-all"
              style={{
                width: `${String(Math.min(100, Math.max(0, active.metrics.progressPct)))}%`,
              }}
            />
          </div>
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-400">
            <span>Total Earned Points</span>
            <Award className="h-4 w-4 text-status-success" aria-hidden="true" />
          </div>
          <p className="text-3xl font-normal tabular-nums tracking-tight text-ink-50">
            {active.metrics.totalEarnedPoints.toFixed(2)}
          </p>
          <p className="text-xs text-ink-400">Official verified total</p>
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between text-xs text-ink-400">
            <span>Remaining Event Time</span>
            <Clock className="h-4 w-4 text-status-warning" aria-hidden="true" />
          </div>
          <p className="font-mono text-2xl font-medium tabular-nums text-ink-50">{timerLabel}</p>
          <p className="text-xs text-ink-400">Mode: {active.event.timerMode}</p>
        </Card>
      </div>

      {active.metrics.progressPct === 100 || active.event.status === 'closed' ? (
        <ChallengeAnswerReviewPanel eventId={active.event.id} />
      ) : null}

      {/* Persistent Team Squad Roster & Leader-Only Shareable Join Code */}
      {inviteInfoQuery.data?.authorized ? (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-brand-500" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-ink-50">
                Team Roster (
                {String(inviteInfoQuery.data.memberCount ?? inviteInfoQuery.data.members.length)}/
                {String(inviteInfoQuery.data.maxTeamSize ?? 5)} members)
              </h2>
            </div>
            <StatusBadge tone={inviteInfoQuery.data.isCaptain ? 'success' : 'neutral'}>
              {inviteInfoQuery.data.isCaptain
                ? 'Team Leader · Share Code Active'
                : 'Joined via Team Code'}
            </StatusBadge>
          </div>

          {inviteInfoQuery.data.isCaptain && inviteInfoQuery.data.shareJoinCode ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand-500/35 bg-brand-500/8 p-3.5">
              <div className="space-y-1">
                <p className="text-xs font-medium text-ink-50">
                  Team Leader Share Code (Saved Persistently)
                </p>
                <p className="text-xs text-ink-300">
                  Only the Team Leader sees this code. Share it with teammates so they can join
                  right after login:
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded border border-brand-500/40 bg-surface-950 px-3.5 py-1.5 font-mono text-lg font-semibold tracking-widest text-brand-500">
                  {inviteInfoQuery.data.shareJoinCode}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void handleCopyShareCode(inviteInfoQuery.data.shareJoinCode ?? '');
                  }}
                >
                  {copiedShareCode ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-status-success" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy Code
                    </>
                  )}
                </Button>
              </div>
            </div>
          ) : null}

          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {inviteInfoQuery.data.members.map((member) => (
              <li
                key={member.userId}
                className="flex items-center justify-between gap-2 rounded-lg border border-surface-800 bg-surface-950/60 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink-100">{member.displayName}</p>
                  {member.email ? (
                    <p className="truncate font-mono text-[11px] text-ink-400">{member.email}</p>
                  ) : null}
                </div>
                <StatusBadge tone={member.memberRole === 'captain' ? 'success' : 'neutral'}>
                  {member.memberRole === 'captain' ? 'Leader' : 'Member'}
                </StatusBadge>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {/* Announcements + Active Competition Modules */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="space-y-4 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-brand-500" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-ink-50">Authorized Event Announcements</h2>
            </div>
            <StatusBadge tone="neutral">{active.announcements.length}</StatusBadge>
          </div>

          {active.announcements.length === 0 ? (
            <p className="rounded-lg border border-surface-800 bg-surface-850 p-4 text-xs text-ink-400">
              No announcements have been published for your team yet.
            </p>
          ) : (
            <ul className="space-y-3">
              {active.announcements.map((item) => (
                <li
                  key={item.id}
                  className="rounded-lg border border-surface-800 bg-surface-950/60 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink-50">{item.title}</span>
                    <div className="flex items-center gap-1.5">
                      {item.isPinned ? <StatusBadge tone="info">Pinned</StatusBadge> : null}
                      <StatusBadge tone={ANNOUNCEMENT_TONE[item.severity]}>
                        {item.severity}
                      </StatusBadge>
                    </div>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-ink-200">
                    {item.bodyMarkdown}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-accent-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink-50">Competition Modules</h2>
          </div>
          <div className="space-y-3 text-xs text-ink-400">
            <div className="rounded-lg border border-brand-500/25 bg-brand-500/6 p-3">
              <p className="font-semibold text-ink-50">Dynamic Challenge Workspace</p>
              <p className="mt-1 text-ink-200">
                Active in Phase 4. Access database-driven levels, prompts, hints, and response
                validation.
              </p>
              <Link
                to={APP_ROUTES.teamLevels}
                className="mt-2.5 inline-flex items-center font-semibold text-brand-500 hover:text-brand-400"
              >
                Enter Levels Workspace →
              </Link>
            </div>
            <div className="rounded-lg border border-surface-800 bg-surface-850 p-3">
              <p className="font-medium text-ink-50">Peer Voting &amp; Dual Leaderboard</p>
              <p className="mt-1 text-ink-300">
                Inspect live teamwise + individual standings, cast end-of-event peer votes, and
                review your personal profile history across all events.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-3">
                <Link
                  to={`/events/${active.event.slug}/leaderboard`}
                  className="inline-flex items-center font-semibold text-brand-500 hover:text-brand-400"
                >
                  Open Dual Leaderboard →
                </Link>
                <Link
                  to={APP_ROUTES.teamVoting}
                  className="inline-flex items-center font-semibold text-ink-100 hover:text-brand-500"
                >
                  Open Peer Voting →
                </Link>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </section>
  );
}
