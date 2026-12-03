import {
  ArrowRight,
  CheckCircle2,
  Clock,
  HelpCircle,
  Lock,
  Send,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { type SyntheticEvent, useEffect, useMemo, useState } from 'react';
import { type BadgeTone, StatusBadge } from '@/components/feedback/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { parseVisualPuzzleConfig } from '@/config/eventFormatCatalog';
import { parseSimulationConfig } from '@/config/simulationSpecs';
import { InteractiveSimulationStage } from '@/features/challenge-engine/components/InteractiveSimulationStage';
import { VisualPuzzleCard } from '@/features/challenge-engine/components/VisualPuzzleCard';
import { parseChallengeDefinition, validateChallengeDraft } from '@/schemas/challengeEngine';
import type {
  RawPublicChallengeRecord,
  UnlockHintResult,
  ValidateChallengeResponseResult,
} from '@/types/challengeEngine';
import type { JsonValue } from '@/types/database';
import type { ChallengeDifficulty, EventStatus, TeamChallengeStatus } from '@/types/domain';
import { UnsupportedChallengeRenderer } from './renderers/UnsupportedChallengeRenderer';
import { getRegisteredChallengeRenderer } from './registry';

const STATUS_BADGE_TONE: Record<TeamChallengeStatus, BadgeTone> = {
  unattempted: 'neutral',
  in_progress: 'warning',
  pending_manual_review: 'info',
  solved: 'success',
  exhausted: 'danger',
};

const DIFFICULTY_LABEL: Record<ChallengeDifficulty, string> = {
  introductory: 'Introductory',
  standard: 'Standard',
  challenging: 'Challenging',
  expert: 'Expert',
};

function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `00000000-0000-4000-8000-${String(Date.now()).padStart(12, '0').slice(-12)}`;
}

function readStoredLongFormDraft(teamId: string, challengeId: string): string | null {
  try {
    return sessionStorage.getItem(`tekace:draft:${teamId}:${challengeId}`);
  } catch {
    return null;
  }
}

function writeStoredLongFormDraft(teamId: string, challengeId: string, value: string): void {
  try {
    sessionStorage.setItem(`tekace:draft:${teamId}:${challengeId}`, value);
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export interface ChallengeHostProps {
  challenge: RawPublicChallengeRecord;
  eventStatus: EventStatus;
  teamId: string;
  previewMode?: boolean;
  reviewMode?: boolean;
  hasNextChallenge?: boolean;
  onNextChallenge?: () => void;
  onSubmitResponse?: (
    challengeId: string,
    idempotencyKey: string,
    payload: Record<string, JsonValue>,
  ) => Promise<ValidateChallengeResponseResult>;
  onUnlockHint?: (hintId: string, idempotencyKey: string) => Promise<UnlockHintResult>;
}

/**
 * Modular Challenge Execution Host:
 * Strictly separates config parsing -> renderer dispatch -> response collection ->
 * usability validation -> authoritative backend submission & hint unlocking.
 * Mount with `key={challenge.id}` so drafts initialize cleanly per challenge.
 */
export function ChallengeHost({
  challenge,
  eventStatus,
  teamId,
  previewMode = false,
  reviewMode = false,
  hasNextChallenge = false,
  onNextChallenge,
  onSubmitResponse,
  onUnlockHint,
}: ChallengeHostProps) {
  const parseOutcome = useMemo(() => parseChallengeDefinition(challenge), [challenge]);
  const registryEntry = parseOutcome.ok
    ? getRegisteredChallengeRenderer(parseOutcome.spec.kind)
    : null;

  const initialDraft = useMemo(() => {
    if (!parseOutcome.ok || !registryEntry) {
      return '';
    }
    if (parseOutcome.spec.kind === 'long_form' && !previewMode) {
      const saved = readStoredLongFormDraft(teamId, challenge.id);
      if (saved !== null) {
        return saved;
      }
    }
    return registryEntry.createInitialDraft(parseOutcome.spec);
  }, [parseOutcome, registryEntry, previewMode, teamId, challenge.id]);

  const [draft, setDraft] = useState<unknown>(initialDraft);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateClientUuid());
  const [clientError, setClientError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<ValidateChallengeResponseResult | null>(null);
  const [unlockingHintId, setUnlockingHintId] = useState<string | null>(null);
  const [hintError, setHintError] = useState<string | null>(null);
  const [previewNote, setPreviewNote] = useState<string | null>(null);
  const [roundClock, setRoundClock] = useState<{
    challengeId: string;
    remaining: number | null;
  }>({
    challengeId: challenge.id,
    remaining: challenge.timeLimitSeconds,
  });

  const roundSecondsLeft =
    roundClock.challengeId === challenge.id ? roundClock.remaining : challenge.timeLimitSeconds;

  const visualPuzzle = useMemo(
    () => parseVisualPuzzleConfig(challenge.challengeConfig),
    [challenge.challengeConfig],
  );

  const simulationSpec = useMemo(
    () => parseSimulationConfig(challenge.challengeConfig),
    [challenge.challengeConfig],
  );

  useEffect(() => {
    if (
      previewMode ||
      eventStatus !== 'live' ||
      challenge.teamState.status === 'solved' ||
      challenge.timeLimitSeconds === null ||
      challenge.timeLimitSeconds <= 0
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setRoundClock((prev) => {
        const current =
          prev.challengeId === challenge.id ? prev.remaining : challenge.timeLimitSeconds;
        return {
          challengeId: challenge.id,
          remaining: current !== null && current > 0 ? current - 1 : current,
        };
      });
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [
    previewMode,
    eventStatus,
    challenge.id,
    challenge.teamState.status,
    challenge.timeLimitSeconds,
  ]);

  if (!parseOutcome.ok || !registryEntry) {
    return (
      <Card>
        <UnsupportedChallengeRenderer
          rawTitle={challenge.title}
          rawType={challenge.questionType}
          reason={
            !parseOutcome.ok
              ? parseOutcome.reason
              : `No UI renderer registered for "${challenge.questionType}".`
          }
        />
      </Card>
    );
  }

  const { spec } = parseOutcome;
  const { teamState } = challenge;
  const isEventLive = eventStatus === 'live';
  const hasRecordedSubmission = Boolean(
    lastOutcome ?? (teamState.attemptsUsed > 0 && teamState.status !== 'unattempted'),
  );
  const isSolvedLocked = teamState.status === 'solved' && !challenge.allowResubmitAfterSolve;
  const isPendingManual = teamState.status === 'pending_manual_review';
  const isExhausted = teamState.status === 'exhausted';
  const isBlindLockedAfterSubmit =
    !previewMode && !reviewMode && hasRecordedSubmission && !challenge.allowResubmitAfterSolve;
  const inputsDisabled =
    !previewMode &&
    (!isEventLive ||
      isBlindLockedAfterSubmit ||
      isSolvedLocked ||
      isPendingManual ||
      isExhausted ||
      submitting);

  const handleDraftChange = (nextDraft: unknown): void => {
    setDraft(nextDraft);
    setClientError(null);
    setServerError(null);
    setPreviewNote(null);
    if (spec.kind === 'long_form' && typeof nextDraft === 'string' && !previewMode) {
      writeStoredLongFormDraft(teamId, challenge.id, nextDraft);
    }
  };

  const handleSubmit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setClientError(null);
    setServerError(null);
    setPreviewNote(null);

    const validated = validateChallengeDraft(spec, draft);
    if (!validated.ok) {
      setClientError(validated.message);
      return;
    }

    if (previewMode || !onSubmitResponse) {
      setPreviewNote(
        `Preview check passed (${registryEntry.label}). Payload ready for server verification without recording an attempt.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      const outcome = await onSubmitResponse(challenge.id, idempotencyKey, validated.payload);
      setLastOutcome(outcome);
      // Generate fresh idempotency key for the *next* distinct attempt only after server ack
      setIdempotencyKey(generateClientUuid());
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Unable to submit response to server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlockHint = async (hintId: string): Promise<void> => {
    if (previewMode || !onUnlockHint) {
      return;
    }
    setHintError(null);
    setUnlockingHintId(hintId);
    try {
      await onUnlockHint(hintId, generateClientUuid());
    } catch (err) {
      setHintError(err instanceof Error ? err.message : 'Could not unlock hint.');
    } finally {
      setUnlockingHintId(null);
    }
  };

  const latestFeedback = lastOutcome?.feedback ?? teamState.latestSubmission?.feedback ?? null;
  const latestStatus =
    lastOutcome?.evaluationStatus ?? teamState.latestSubmission?.evaluationStatus ?? null;

  return (
    <Card className="space-y-6 p-6">
      {/* Header Metadata */}
      <div className="space-y-3 border-b border-surface-800 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="info">{registryEntry.shortTag}</StatusBadge>
            <StatusBadge tone="neutral">{DIFFICULTY_LABEL[challenge.difficulty]}</StatusBadge>
            <StatusBadge
              tone={
                reviewMode || previewMode
                  ? STATUS_BADGE_TONE[teamState.status]
                  : hasRecordedSubmission
                    ? 'info'
                    : 'neutral'
              }
            >
              {reviewMode || previewMode
                ? teamState.status.replace(/_/g, ' ').toUpperCase()
                : hasRecordedSubmission
                  ? 'RECORDED'
                  : 'UNATTEMPTED'}
            </StatusBadge>
            {previewMode ? <StatusBadge tone="warning">ADMIN PREVIEW MODE</StatusBadge> : null}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-ink-400">
            <span className="font-mono font-semibold text-ink-50 tabular-nums">
              Max {challenge.maxPoints.toFixed(0)} pts
            </span>
            {challenge.attemptLimit !== null ? (
              <span className="font-mono tabular-nums">
                Attempts: {teamState.attemptsUsed}/{challenge.attemptLimit}
              </span>
            ) : (
              <span className="font-mono tabular-nums">
                Attempts: {teamState.attemptsUsed} (Unlimited)
              </span>
            )}
            {challenge.timeLimitSeconds !== null ? (
              <span
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono tabular-nums ${
                  roundSecondsLeft !== null && roundSecondsLeft <= 15
                    ? 'bg-status-warning/15 text-status-warning'
                    : 'bg-surface-900 text-ink-200'
                }`}
              >
                <Clock className="h-3 w-3" aria-hidden="true" />
                {roundSecondsLeft !== null
                  ? `${String(roundSecondsLeft)}s round`
                  : `${String(challenge.timeLimitSeconds)}s cap`}
              </span>
            ) : null}
          </div>
        </div>

        <h2 className="text-2xl font-normal tracking-[-0.02em] text-ink-50">
          #{challenge.sortOrder} · {challenge.title}
        </h2>

        {challenge.instructions.trim().length > 0 ? (
          <div className="rounded border border-sage-200 bg-sage-100/70 px-4 py-3 text-xs leading-relaxed text-ink-200">
            <span className="font-medium text-ink-50">How to Answer: </span>
            {challenge.instructions}
          </div>
        ) : null}

        <div className="whitespace-pre-wrap text-sm leading-relaxed text-ink-200">
          {challenge.promptMarkdown}
        </div>

        {visualPuzzle ? (
          <VisualPuzzleCard visual={visualPuzzle} portal={previewMode ? 'admin' : 'team'} />
        ) : null}

        {simulationSpec ? (
          <InteractiveSimulationStage
            spec={simulationSpec}
            currentDraft={draft}
            onSyncDraft={(val) => {
              handleDraftChange(val);
            }}
            disabled={inputsDisabled}
            roundSecondsLeft={roundSecondsLeft}
          />
        ) : null}
      </div>

      {/* Modular Challenge Renderer + Submission Form */}
      <form
        onSubmit={(e) => {
          void handleSubmit(e);
        }}
        noValidate
        className="space-y-5"
      >
        {registryEntry.render({
          spec,
          draft,
          onDraftChange: handleDraftChange,
          disabled: inputsDisabled,
          validationError: clientError,
        })}

        {!previewMode && eventStatus === 'paused' ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-status-warning/35 bg-status-warning/10 px-3.5 py-2.5 text-xs font-medium text-status-warning"
          >
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Competition is paused by organizers. Response submission is temporarily locked.
            </span>
          </div>
        ) : null}

        {!previewMode && eventStatus === 'closed' ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-surface-700 bg-surface-850 px-3.5 py-2.5 text-xs font-medium text-ink-200"
          >
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>This event is closed. View-only inspection remains available.</span>
          </div>
        ) : null}

        {serverError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-status-danger/35 bg-status-danger/8 p-3 text-xs text-status-danger"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{serverError}</span>
          </div>
        ) : null}

        {previewNote ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-status-success/35 bg-status-success/8 p-3 text-xs text-status-success"
          >
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{previewNote}</span>
          </div>
        ) : null}

        {!previewMode && !reviewMode && hasRecordedSubmission ? (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sage-300 bg-sage-100/75 p-3.5 text-xs"
          >
            <div className="flex items-start gap-2.5">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-accent-500" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-semibold text-ink-50">
                  Response Recorded · Calculated Abstractly for Score
                </p>
                <p className="text-ink-200">
                  Attempt #
                  {String(
                    lastOutcome?.attemptNumber ??
                      teamState.latestSubmission?.attemptNumber ??
                      teamState.attemptsUsed,
                  )}{' '}
                  submitted for backend scoring. Correct and incorrect answers unlock in the Review
                  section once the event finishes.
                </p>
              </div>
            </div>

            {hasNextChallenge && onNextChallenge ? (
              <Button type="button" size="sm" onClick={onNextChallenge}>
                Continue to Next Challenge
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        ) : null}

        {reviewMode && latestFeedback ? (
          <div
            role="status"
            aria-live="polite"
            className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3.5 text-xs ${
              latestStatus === 'correct'
                ? 'border-status-success/40 bg-status-success/10'
                : latestStatus === 'incorrect'
                  ? 'border-status-danger/40 bg-status-danger/8'
                  : latestStatus === 'partial'
                    ? 'border-brand-500/40 bg-brand-500/10'
                    : 'border-surface-800 bg-surface-850'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {latestStatus === 'correct' ? (
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-status-success"
                  aria-hidden="true"
                />
              ) : latestStatus === 'incorrect' ? (
                <XCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-status-danger"
                  aria-hidden="true"
                />
              ) : latestStatus === 'partial' ? (
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" aria-hidden="true" />
              ) : (
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-status-info" aria-hidden="true" />
              )}
              <div className="space-y-0.5">
                <p className="font-semibold text-ink-50">
                  {latestStatus === 'correct'
                    ? 'Correct Answer'
                    : latestStatus === 'incorrect'
                      ? 'Incorrect Answer'
                      : latestStatus === 'partial'
                        ? 'Partial Credit Recorded'
                        : latestStatus === 'pending_manual'
                          ? 'Submitted for Organizer Review'
                          : `Review (${latestStatus ?? 'recorded'})`}
                </p>
                <p className="text-ink-200">{latestFeedback}</p>
              </div>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-[11px] text-ink-400">
            {teamState.attemptsRemaining !== null
              ? `${String(teamState.attemptsRemaining)} attempt(s) remaining`
              : 'Validated server-side · No client answer checks'}
          </div>
          <Button type="submit" disabled={inputsDisabled}>
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            {previewMode
              ? 'Validate Input (Preview)'
              : submitting
                ? 'Recording...'
                : !reviewMode && hasRecordedSubmission && !challenge.allowResubmitAfterSolve
                  ? 'Response Recorded'
                  : isSolvedLocked
                    ? 'Challenge Solved'
                    : isPendingManual
                      ? 'Awaiting Manual Review'
                      : isExhausted
                        ? 'Attempt Limit Reached'
                        : 'Submit Response'}
          </Button>
        </div>
      </form>

      {/* Hint Drawer */}
      {challenge.hints.length > 0 ? (
        <div className="space-y-3 border-t border-surface-800 pt-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-200">
              <HelpCircle className="h-3.5 w-3.5 text-accent-400" aria-hidden="true" />
              Available Hints ({challenge.hints.length})
            </h3>
            <span className="text-[11px] text-ink-400">
              Hint contents remain server-protected until unlocked
            </span>
          </div>

          {hintError ? (
            <p role="alert" className="text-xs font-medium text-status-danger">
              {hintError}
            </p>
          ) : null}

          <div className="space-y-2.5">
            {challenge.hints.map((hint) => (
              <div
                key={hint.id}
                className="rounded-lg border border-surface-800 bg-surface-950/60 p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <span className="font-semibold text-ink-50">
                      Hint {hint.sortOrder}: {hint.title}
                    </span>
                    <div className="flex flex-wrap gap-2 text-[11px] text-ink-400">
                      <span>Configured penalty: {hint.penaltyPoints} pts</span>
                      {hint.unlockAfterAttempts > 0 ? (
                        <span>· Unlocks after {hint.unlockAfterAttempts} attempt(s)</span>
                      ) : null}
                    </div>
                  </div>

                  {hint.unlocked ? (
                    <StatusBadge tone="success">Unlocked</StatusBadge>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={previewMode || !isEventLive || unlockingHintId === hint.id}
                      onClick={() => {
                        void handleUnlockHint(hint.id);
                      }}
                    >
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      {unlockingHintId === hint.id ? 'Unlocking...' : 'Unlock Hint'}
                    </Button>
                  )}
                </div>

                {hint.unlocked && hint.contentMarkdown ? (
                  <div className="mt-2.5 whitespace-pre-wrap rounded-md border border-surface-800 bg-surface-900 p-3 text-xs leading-relaxed text-ink-200">
                    {hint.contentMarkdown}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
