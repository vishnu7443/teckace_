import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Eye,
  Layers,
  Trophy,
  Users,
  Vote,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { getEventFormatDefinition } from '@/config/eventFormatCatalog';
import { APP_ROUTES } from '@/config/routes';
import { ChallengeAnswerReviewPanel } from '@/features/team/components/ChallengeAnswerReviewPanel';
import type { RawPublicChallengeRecord, TeamLevelSummary } from '@/types/challengeEngine';
import type { EventType } from '@/types/domain';

export interface EventCompletionSuccessViewProps {
  eventId?: string;
  eventTitle: string;
  eventSlug: string;
  eventType?: EventType;
  teamName: string;
  memberRole: string;
  completionKind: 'auto_released' | 'pending_admin';
  teamScore: number;
  timerText: string;
  levels?: Array<TeamLevelSummary>;
  challenges?: Array<RawPublicChallengeRecord>;
  sourceLabel?: string;
  busy?: boolean;
  onBackToDashboard: () => void;
  onProceedToPeerVoting: () => void;
  onReviewWork?: () => void;
}

/**
 * Full celebratory event completion screen shown when a team finishes the last
 * challenge or standalone event task. Keeps students in control with score breakdown,
 * challenge recap, leaderboard access, Peer Voting, and an explicit Back to Dashboard CTA.
 */
export function EventCompletionSuccessView({
  eventId,
  eventTitle,
  eventSlug,
  eventType,
  teamName,
  memberRole,
  completionKind,
  teamScore,
  timerText,
  levels = [],
  challenges = [],
  sourceLabel,
  busy = false,
  onBackToDashboard,
  onProceedToPeerVoting,
  onReviewWork,
}: EventCompletionSuccessViewProps) {
  const formatSpec = getEventFormatDefinition(eventType);
  const completedLevelsCount =
    levels.length > 0 ? levels.filter((lvl) => lvl.lockStatus === 'completed').length : 1;
  const totalLevelsCount = Math.max(1, levels.length);
  const totalSolvedInRoom = challenges.filter((c) => c.teamState.status === 'solved').length;
  const totalChallengesCount = challenges.length;
  const totalPossibleFromLevels = levels.reduce((acc, lvl) => acc + lvl.totalPointsAvailable, 0);

  return (
    <section
      aria-labelledby="event-completion-success-heading"
      role="status"
      aria-live="polite"
      className="mx-auto max-w-4xl space-y-6 py-2"
    >
      {/* Hero Celebration Card */}
      <Card className="studio-hero-wash space-y-6 border-status-success/45 p-6 shadow-sm sm:p-8">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-status-success/35 bg-status-success/15 text-status-success shadow-2xs">
            <Trophy className="h-7 w-7" aria-hidden="true" />
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <StatusBadge tone="success">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              All Event Levels Completed!
            </StatusBadge>
            <StatusBadge tone="neutral">{formatSpec.shortTag}</StatusBadge>
            <StatusBadge tone={completionKind === 'auto_released' ? 'success' : 'info'}>
              {completionKind === 'auto_released'
                ? 'Marks Released Automatically'
                : 'Awaiting Admin Evaluation'}
            </StatusBadge>
          </div>

          <div className="space-y-2">
            <h1
              id="event-completion-success-heading"
              className="text-3xl font-normal tracking-[-0.025em] text-ink-50 sm:text-4xl"
            >
              {eventTitle} — Completed!
            </h1>
            <p className="mx-auto max-w-2xl text-sm leading-relaxed text-ink-200">
              {completionKind === 'auto_released'
                ? `Great work, ${teamName}! Every challenge has been verified on the server and your official team marks are ready below. Rate your teammates in Peer Voting or return to your Team Dashboard whenever you are ready.`
                : `Great work, ${teamName}! Your final responses are securely recorded and awaiting organizer grading. You can rate teammates in Peer Voting now or head back to your Team Dashboard.`}
            </p>
          </div>
        </div>

        {/* Highlighted KPI Telemetry Tiles */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-brand-500/40 bg-surface-900/95 p-4 shadow-2xs">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-ink-400">
              <span>Team Marks</span>
              <Award className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
            </div>
            <p className="mt-1.5 font-mono text-2xl font-semibold text-brand-500 tabular-nums">
              {completionKind === 'auto_released' ? `${teamScore.toFixed(2)} pts` : 'Pending Admin'}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-400">
              {completionKind === 'auto_released'
                ? totalPossibleFromLevels > 0
                  ? `Out of ${totalPossibleFromLevels.toFixed(0)} max pts`
                  : 'Verified Server Score'
                : 'Auto-updates once graded'}
            </p>
          </div>

          <div className="rounded-xl border border-surface-800 bg-surface-900/95 p-4">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-ink-400">
              <span>Team Squad</span>
              <Users className="h-3.5 w-3.5 text-ink-400" aria-hidden="true" />
            </div>
            <p className="mt-1.5 truncate text-lg font-semibold text-ink-50">{teamName}</p>
            <p className="mt-0.5 text-[11px] text-ink-400">Role: {memberRole}</p>
          </div>

          <div className="rounded-xl border border-surface-800 bg-surface-900/95 p-4">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-ink-400">
              <span>Progress</span>
              <Layers className="h-3.5 w-3.5 text-status-success" aria-hidden="true" />
            </div>
            <p className="mt-1.5 font-mono text-2xl font-semibold text-ink-50 tabular-nums">
              {completedLevelsCount} / {totalLevelsCount}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-ink-400">
              {totalChallengesCount > 0
                ? `${String(totalSolvedInRoom)}/${String(totalChallengesCount)} solved in final stage`
                : (sourceLabel ?? 'Event Stage Completed')}
            </p>
          </div>

          <div className="rounded-xl border border-surface-800 bg-surface-900/95 p-4">
            <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-ink-400">
              <span>Remaining Clock</span>
              <Clock className="h-3.5 w-3.5 text-accent-400" aria-hidden="true" />
            </div>
            <p className="mt-1.5 font-mono text-2xl font-semibold text-ink-50 tabular-nums">
              {timerText}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-400">Next: Peer Voting</p>
          </div>
        </div>

        {/* Primary & Secondary Action Strip */}
        <div className="flex flex-wrap items-center justify-center gap-3 border-t border-surface-800/80 pt-5">
          <Button type="button" disabled={busy} onClick={onBackToDashboard}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {busy ? 'Saving Completion...' : 'Back to Team Dashboard'}
          </Button>

          <Button type="button" variant="secondary" disabled={busy} onClick={onProceedToPeerVoting}>
            <Vote className="h-4 w-4 text-brand-500" aria-hidden="true" />
            Proceed to Peer Voting
          </Button>

          <Link
            to={APP_ROUTES.leaderboard.replace(':eventSlug', eventSlug)}
            className="inline-flex h-9 items-center gap-1.5 rounded border border-surface-700 bg-surface-900 px-3.5 text-xs font-medium text-ink-50 transition-colors hover:bg-surface-850"
          >
            <Trophy className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
            View Live Leaderboard
          </Link>

          {onReviewWork ? (
            <Button type="button" variant="ghost" size="sm" onClick={onReviewWork}>
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              Review Challenges &amp; Answers
            </Button>
          ) : null}
        </div>
      </Card>

      {/* Level & Challenge Breakdown Details */}
      {levels.length > 0 || challenges.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {levels.length > 0 ? (
            <Card className="space-y-3 p-5">
              <div className="flex items-center justify-between border-b border-surface-800 pb-2.5">
                <h2 className="text-sm font-semibold text-ink-50">Level Breakdown</h2>
                <span className="font-mono text-xs text-ink-400">
                  {completedLevelsCount} / {levels.length} cleared
                </span>
              </div>
              <ul className="space-y-2">
                {levels.map((lvl) => (
                  <li
                    key={lvl.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-surface-800 bg-surface-950/60 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink-50">
                        L{lvl.sortOrder} · {lvl.title}
                      </p>
                      <p className="font-mono text-[11px] text-ink-400">
                        {lvl.solvedCount}/{lvl.challengeCount} solved ·{' '}
                        {lvl.totalPointsAvailable.toFixed(0)} max pts
                      </p>
                    </div>
                    <StatusBadge tone={lvl.lockStatus === 'completed' ? 'success' : 'neutral'}>
                      {lvl.lockStatus === 'completed' ? 'Cleared' : lvl.lockStatus.toUpperCase()}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {challenges.length > 0 ? (
            <Card className="space-y-3 p-5">
              <div className="flex items-center justify-between border-b border-surface-800 pb-2.5">
                <h2 className="text-sm font-semibold text-ink-50">Final Stage Challenge Recap</h2>
                <span className="font-mono text-xs text-ink-400">
                  {totalSolvedInRoom}/{challenges.length} correct
                </span>
              </div>
              <ul className="space-y-2">
                {challenges.map((chg) => (
                  <li
                    key={chg.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-surface-800 bg-surface-950/60 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink-50">
                        #{chg.sortOrder} · {chg.title}
                      </p>
                      <p className="font-mono text-[11px] text-ink-400">
                        {chg.maxPoints.toFixed(0)} pts max · {chg.teamState.attemptsUsed} attempt(s)
                      </p>
                    </div>
                    <StatusBadge
                      tone={
                        chg.teamState.status === 'solved'
                          ? 'success'
                          : chg.teamState.status === 'pending_manual_review'
                            ? 'info'
                            : 'danger'
                      }
                    >
                      {chg.teamState.status === 'solved'
                        ? 'Correct'
                        : chg.teamState.status === 'pending_manual_review'
                          ? 'Pending Review'
                          : chg.teamState.attemptsUsed > 0
                            ? 'Incorrect'
                            : 'Not Attempted'}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            </Card>
          ) : (
            <Card className="flex flex-col justify-between space-y-3 p-5">
              <div className="space-y-1.5">
                <h2 className="text-sm font-semibold text-ink-50">What Happens Next?</h2>
                <p className="text-xs leading-relaxed text-ink-300">
                  1. Every team member rates teammate contributions on <strong>Peer Voting</strong>{' '}
                  so individual profile scores update accurately.
                </p>
                <p className="text-xs leading-relaxed text-ink-300">
                  2. Return to <strong>Team Dashboard</strong> to check event announcements, review
                  submissions, or join your next competition team.
                </p>
              </div>
              <div>
                <Link
                  to={APP_ROUTES.teamVoting}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-500 hover:underline"
                >
                  Open Peer Voting
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </Card>
          )}
        </div>
      ) : null}

      {/* Full Answer Review Section showing Correct, Incorrect & Expected Answers */}
      <ChallengeAnswerReviewPanel eventId={eventId} />
    </section>
  );
}
