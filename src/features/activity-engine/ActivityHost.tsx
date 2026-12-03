import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Save,
  Send,
  ShieldAlert,
  Trophy,
  Vote,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { parseVisualPuzzleConfig, resolveVisualAssetSrc } from '@/config/eventFormatCatalog';
import { APP_ROUTES } from '@/config/routes';
import { VisualPuzzleCard } from '@/features/challenge-engine/components/VisualPuzzleCard';
import { EventCompletionSuccessView } from '@/features/team/components/EventCompletionSuccessView';
import { useCompleteTeamEventMutation, useSaveOrSubmitActivityMutation } from '@/hooks';
import type { EventCompletionNoticePayload } from '@/types';
import type {
  ActivityExternalLink,
  StoredFileMeta,
  TeamActivityDetailResponse,
} from '@/types/activityEngine';
import type { ActivityType } from '@/types/domain';
import { ExternalLinksEditor } from './components/ExternalLinksEditor';
import { FileUploadZone } from './components/FileUploadZone';
import { MemeAndAdStudio } from './components/MemeAndAdStudio';
import { SecureAttachmentList } from './components/SecureAttachmentList';
import { ACTIVITY_RENDERER_REGISTRY, renderRegisteredActivitySurface } from './registry';
import { getActivityStatusMeta } from './statusMeta';

export function ActivityHost({ detail }: { detail: TeamActivityDetailResponse }) {
  const activity = detail.activity;
  const event = detail.event;
  const navigate = useNavigate();
  const mutation = useSaveOrSubmitActivityMutation(activity?.id);
  const completeMutation = useCompleteTeamEventMutation();

  const latestSub = detail.submissions[0] ?? null;

  const [responseData, setResponseData] = useState<Record<string, unknown>>(
    latestSub?.responseData ?? {},
  );
  const [externalLinks, setExternalLinks] = useState<Array<ActivityExternalLink>>(
    latestSub?.externalLinks ?? [],
  );
  const [uploadedFiles, setUploadedFiles] = useState<Array<StoredFileMeta>>(latestSub?.files ?? []);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  const [pendingMode, setPendingMode] = useState<'draft' | 'submit' | null>(null);
  const [lastCommitted, setLastCommitted] = useState<{
    mode: 'draft' | 'submit';
    signature: string;
  } | null>(null);
  const [submittedOutcome, setSubmittedOutcome] = useState<{
    isResultReleased: boolean;
    awardedScore: number | null;
    effectiveTeamScore: number | null;
  } | null>(null);
  const [actionNotice, setActionNotice] = useState<{
    tone: 'success' | 'danger';
    text: string;
  } | null>(null);
  const [showFullCompletionPage, setShowFullCompletionPage] = useState(false);

  if (!activity || !event) {
    return null;
  }

  const registryEntry = Object.hasOwn(ACTIVITY_RENDERER_REGISTRY, activity.activityType)
    ? ACTIVITY_RENDERER_REGISTRY[activity.activityType as ActivityType]
    : null;
  const hasInlineQuestions =
    Array.isArray(activity.evaluationConfig.questions) &&
    activity.evaluationConfig.questions.length > 0;
  const supportsDirectWorkspace =
    (registryEntry ? registryEntry.supportsDirectWorkspace : false) || hasInlineQuestions;

  const currentStatus = detail.teamState?.currentStatus ?? 'not_started';
  const statusMeta = getActivityStatusMeta(currentStatus);

  const hasFinalSubmission = detail.submissions.some((s) => s.status !== 'in_progress');
  const resubmissionAllowed = activity.allowResubmission || currentStatus === 'revision_requested';
  const submissionBlockedByFinal = hasFinalSubmission && !resubmissionAllowed;
  const submissionLimitReached =
    activity.maxSubmissions !== null &&
    (detail.teamState?.submissionCount ?? 0) >= activity.maxSubmissions;

  const currentSignature = JSON.stringify({
    responseData,
    externalLinks,
    fileIds: uploadedFiles.map((f) => f.id),
  });
  const draftSavedUnchanged =
    lastCommitted?.mode === 'draft' && lastCommitted.signature === currentSignature;
  const submitDoneUnchanged =
    lastCommitted?.mode === 'submit' && lastCommitted.signature === currentSignature;

  const isClosedOrLocked = activity.availabilityStatus !== 'open' || event.status !== 'live';
  const inputsDisabled =
    mutation.isPending || isClosedOrLocked || submissionBlockedByFinal || submissionLimitReached;
  const activityVisualPuzzle = parseVisualPuzzleConfig(activity.submissionConfig);
  const inlineImageAssets = detail.taskAssets.filter(
    (f) =>
      f.verifiedMime === 'image/png' ||
      f.verifiedMime === 'image/jpeg' ||
      f.verifiedMime === 'image/webp',
  );

  const runAction = async (mode: 'draft' | 'submit'): Promise<void> => {
    setActionNotice(null);
    setPendingMode(mode);
    const keyToUse = idempotencyKey;
    try {
      const result = await mutation.mutateAsync({
        eventId: event.id,
        activityId: activity.id,
        idempotencyKey: keyToUse,
        mode,
        responseData,
        externalLinks,
        attachedFileIds: uploadedFiles.map((f) => f.id),
      });
      setLastCommitted({ mode, signature: currentSignature });
      setIdempotencyKey(crypto.randomUUID());
      if (mode === 'submit') {
        setSubmittedOutcome({
          isResultReleased: Boolean(result.isResultReleased),
          awardedScore: result.awardedScore ?? null,
          effectiveTeamScore: result.effectiveTeamScore ?? null,
        });
      }
      const spotMessage =
        result.isResultReleased && result.awardedScore !== undefined && result.awardedScore !== null
          ? ` — Auto-evaluated on the spot: ${String(result.awardedScore)}/${String(activity.maxScore)} pts released (Team Score: ${String(result.effectiveTeamScore ?? result.awardedScore)} pts)!`
          : mode === 'submit'
            ? ' — Official score will be released by the Admin after review.'
            : '';
      setActionNotice({
        tone: 'success',
        text:
          mode === 'draft'
            ? `Draft v${String(result.versionNumber)} saved securely.`
            : `Submission v${String(result.versionNumber)} received (${getActivityStatusMeta(result.status).label})${spotMessage}`,
      });
    } catch (err) {
      setActionNotice({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Unable to save activity submission.',
      });
    } finally {
      setPendingMode(null);
    }
  };

  const goToTargetWithNotice = (targetRoute: string): void => {
    const released =
      Boolean(submittedOutcome?.isResultReleased) || Boolean(latestSub?.isResultReleased);
    const completionPayload: EventCompletionNoticePayload = {
      kind: released ? 'auto_released' : 'pending_admin',
      eventTitle: event.title,
      teamName: detail.team?.name ?? 'Team',
      score:
        submittedOutcome?.effectiveTeamScore ??
        submittedOutcome?.awardedScore ??
        latestSub?.awardedScore ??
        null,
      sourceLabel: activity.title,
    };
    void completeMutation
      .mutateAsync(event.id)
      .catch(() => undefined)
      .finally(() => {
        void navigate(targetRoute, {
          state: { eventCompletionNotice: completionPayload },
        });
      });
  };

  if (showFullCompletionPage && (submittedOutcome || hasFinalSubmission)) {
    const released =
      Boolean(submittedOutcome?.isResultReleased) || Boolean(latestSub?.isResultReleased);
    const scoreVal =
      submittedOutcome?.effectiveTeamScore ??
      submittedOutcome?.awardedScore ??
      latestSub?.awardedScore ??
      0;
    return (
      <EventCompletionSuccessView
        eventId={event.id}
        eventTitle={event.title}
        eventSlug={event.slug}
        eventType={event.eventType}
        teamName={detail.team?.name ?? 'Team'}
        memberRole={detail.team?.memberRole ?? 'member'}
        completionKind={released ? 'auto_released' : 'pending_admin'}
        teamScore={scoreVal}
        timerText={event.remainingMs ? `${String(Math.ceil(event.remainingMs / 60000))}m` : 'Done'}
        sourceLabel={activity.title}
        busy={completeMutation.isPending}
        onBackToDashboard={() => {
          goToTargetWithNotice(APP_ROUTES.teamDashboard);
        }}
        onProceedToPeerVoting={() => {
          goToTargetWithNotice(APP_ROUTES.teamVoting);
        }}
        onReviewWork={() => {
          setShowFullCompletionPage(false);
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <Card className="space-y-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="neutral">
                {registryEntry?.shortTag ?? activity.activityType}
              </StatusBadge>
              <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
              <StatusBadge tone="info">Max {activity.maxScore} pts</StatusBadge>
              <StatusBadge tone="neutral">Eval: {activity.evaluationMode}</StatusBadge>
            </div>
            <h1 className="text-2xl font-normal tracking-tight text-ink-50">{activity.title}</h1>
            {activity.description ? (
              <p className="text-sm text-ink-300">{activity.description}</p>
            ) : null}
          </div>
          {activity.endsAt ? (
            <div className="flex items-center gap-1.5 rounded border border-surface-800 bg-surface-950 px-3 py-1.5 text-xs text-ink-300">
              <Clock className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
              <span>Due {new Date(activity.endsAt).toLocaleString()}</span>
            </div>
          ) : null}
        </div>

        {activity.instructionsMarkdown ? (
          <div className="rounded-lg border border-surface-800 bg-surface-950/60 p-4 text-xs leading-relaxed text-ink-200 whitespace-pre-wrap">
            {activity.instructionsMarkdown}
          </div>
        ) : null}

        {activity.rubricConfig.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs font-medium text-ink-200">Evaluation Rubric</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {activity.rubricConfig.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between rounded border border-surface-800 bg-surface-900 px-3 py-2 text-xs"
                >
                  <span className="text-ink-100">{r.criterion}</span>
                  <span className="font-mono text-brand-500">{r.maxPoints} pts</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {activityVisualPuzzle ? (
          <VisualPuzzleCard visual={activityVisualPuzzle} portal="team" />
        ) : null}

        {inlineImageAssets.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {inlineImageAssets.map((imgAsset) => {
              const src = resolveVisualAssetSrc({ assetFileId: imgAsset.id }, 'team');
              return src ? (
                <div
                  key={imgAsset.id}
                  className="space-y-1.5 rounded-lg border border-surface-800 bg-white p-2.5"
                >
                  <img
                    src={src}
                    alt={imgAsset.originalFilename}
                    className="mx-auto max-h-48 rounded object-contain"
                  />
                  <p className="text-center font-mono text-[11px] text-ink-400">
                    {imgAsset.originalFilename}
                  </p>
                </div>
              ) : null;
            })}
          </div>
        ) : null}

        <div className="space-y-2 border-t border-surface-800 pt-3">
          <p className="text-xs font-medium text-ink-200">Organizer Task Resources & Templates</p>
          <SecureAttachmentList
            files={detail.taskAssets}
            emptyLabel="No downloadable organizer files attached to this activity."
          />
        </div>
      </Card>

      <Card className="space-y-5 p-6">
        {isClosedOrLocked ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-status-warning/35 bg-status-warning/10 p-3 text-xs text-ink-100"
          >
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0 text-status-warning"
              aria-hidden="true"
            />
            <span>{activity.availabilityReason}</span>
          </div>
        ) : null}

        {submissionBlockedByFinal ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-brand-500/35 bg-brand-500/10 p-3 text-xs text-ink-100"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" aria-hidden="true" />
            <span>
              Final submission locked (resubmissions disabled unless organizers request a revision).
            </span>
          </div>
        ) : null}

        <MemeAndAdStudio
          eventId={event.id}
          activityId={activity.id}
          activityType={activity.activityType}
          customTypeKey={activity.customTypeKey}
          taskAssets={detail.taskAssets}
          responseData={responseData}
          onResponseDataChange={setResponseData}
          onAttachUploadedFile={(meta) => {
            setUploadedFiles((prev) => [...prev, meta]);
          }}
          disabled={inputsDisabled}
        />

        {renderRegisteredActivitySurface({
          activityType: activity.activityType,
          customTypeKey: activity.customTypeKey,
          linkedLevelId: activity.linkedLevelId,
          submissionConfig: activity.submissionConfig,
          evaluationConfig: activity.evaluationConfig,
          responseData,
          onResponseDataChange: setResponseData,
          disabled: inputsDisabled,
        })}

        {supportsDirectWorkspace && activity.submissionConfig.allowFileUpload !== false ? (
          <FileUploadZone
            bucketKind="team_submissions"
            eventId={event.id}
            activityId={activity.id}
            files={uploadedFiles}
            onFilesChange={setUploadedFiles}
            allowedExtensions={activity.submissionConfig.allowedFileExtensions}
            maxSizeMb={activity.submissionConfig.maxFileSizeMb ?? 25}
            disabled={inputsDisabled}
            label="Team Deliverables (Private Storage)"
          />
        ) : null}

        {supportsDirectWorkspace && activity.submissionConfig.allowExternalLinks ? (
          <ExternalLinksEditor
            links={externalLinks}
            onChange={setExternalLinks}
            disabled={inputsDisabled}
          />
        ) : null}

        {actionNotice ? (
          <div
            role={actionNotice.tone === 'danger' ? 'alert' : 'status'}
            className={`rounded-lg border px-3.5 py-2.5 text-xs ${
              actionNotice.tone === 'danger'
                ? 'border-status-danger/40 bg-status-danger/10 text-status-danger'
                : 'border-status-success/40 bg-status-success/10 text-ink-50'
            }`}
          >
            {actionNotice.text}
          </div>
        ) : null}

        {submittedOutcome || hasFinalSubmission ? (
          <div className="space-y-3 rounded-xl border border-brand-500/35 bg-brand-500/8 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-ink-50">
                  {Boolean(submittedOutcome?.isResultReleased) ||
                  Boolean(latestSub?.isResultReleased)
                    ? `Marks Released: ${(submittedOutcome?.effectiveTeamScore ?? latestSub?.awardedScore ?? 0).toFixed(2)} pts`
                    : 'Submission Saved — Awaiting Admin Marks Release'}
                </p>
                <p className="text-ink-200">
                  {Boolean(submittedOutcome?.isResultReleased) ||
                  Boolean(latestSub?.isResultReleased)
                    ? 'Automatic evaluation is complete. Open your Team Dashboard for the full score summary or rate teammates in Peer Voting.'
                    : 'Your responses are stored safely. Official team marks will be released by the Admin after review — Peer Voting is ready now.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={completeMutation.isPending}
                  onClick={() => {
                    goToTargetWithNotice(APP_ROUTES.teamDashboard);
                  }}
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Back to Team Dashboard
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setShowFullCompletionPage(true);
                  }}
                >
                  <Trophy className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
                  Full Score Summary
                </Button>
                <Link
                  to={APP_ROUTES.leaderboard.replace(':eventSlug', event.slug)}
                  className="inline-flex h-8 items-center gap-1.5 rounded border border-surface-700 bg-surface-900 px-3 font-medium text-ink-50 hover:bg-surface-850"
                >
                  <Trophy className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
                  Leaderboard
                </Link>
                <Link
                  to={APP_ROUTES.teamVoting}
                  className="inline-flex h-8 items-center gap-1.5 rounded bg-brand-500 px-3 font-medium text-surface-900 hover:bg-brand-400"
                >
                  <Vote className="h-3.5 w-3.5" aria-hidden="true" />
                  Peer Voting
                </Link>
              </div>
            </div>
          </div>
        ) : null}

        {supportsDirectWorkspace ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-surface-800 pt-4">
            <Button
              type="button"
              variant="secondary"
              disabled={inputsDisabled || draftSavedUnchanged}
              onClick={() => {
                void runAction('draft');
              }}
            >
              {pendingMode !== 'draft' && draftSavedUnchanged ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-status-success" aria-hidden="true" />
              ) : (
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {pendingMode === 'draft'
                ? 'Saving Draft...'
                : draftSavedUnchanged
                  ? 'Draft Saved'
                  : 'Save Draft'}
            </Button>
            <Button
              type="button"
              variant={
                submissionBlockedByFinal || submissionLimitReached || submitDoneUnchanged
                  ? 'secondary'
                  : 'primary'
              }
              disabled={inputsDisabled || submitDoneUnchanged}
              onClick={() => {
                void runAction('submit');
              }}
            >
              {pendingMode !== 'submit' &&
              (submissionBlockedByFinal || submissionLimitReached || submitDoneUnchanged) ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-status-success" aria-hidden="true" />
              ) : (
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {pendingMode === 'submit'
                ? 'Submitting Work...'
                : submissionLimitReached
                  ? 'Submission Limit Reached'
                  : submissionBlockedByFinal || submitDoneUnchanged
                    ? 'Submitted & Recorded'
                    : hasFinalSubmission
                      ? 'Submit New Version'
                      : 'Submit Final Work'}
            </Button>
          </div>
        ) : null}
      </Card>

      <Card className="space-y-4 p-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-medium text-ink-50">Submission History & Evaluation</h2>
          <span className="font-mono text-xs text-ink-400">
            {detail.submissions.length} version(s)
          </span>
        </div>

        {detail.submissions.length === 0 ? (
          <p className="text-xs text-ink-400">No drafts or submissions created yet.</p>
        ) : (
          <div className="space-y-3">
            {detail.submissions.map((sub) => {
              const sMeta = getActivityStatusMeta(sub.status);
              return (
                <div
                  key={sub.id}
                  className="space-y-2.5 rounded-lg border border-surface-800 bg-surface-950/60 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-medium text-ink-50">
                        v{sub.versionNumber}
                      </span>
                      <StatusBadge tone={sMeta.tone}>{sMeta.label}</StatusBadge>
                      {sub.isLatest ? <StatusBadge tone="neutral">Latest</StatusBadge> : null}
                    </div>
                    <span className="font-mono text-[11px] text-ink-400">
                      {sub.submittedAt
                        ? `Submitted ${new Date(sub.submittedAt).toLocaleString()}`
                        : `Draft saved ${new Date(sub.updatedAt).toLocaleString()}`}
                    </span>
                  </div>

                  {sub.files.length > 0 ? <SecureAttachmentList files={sub.files} /> : null}

                  {sub.externalLinks.length > 0 ? (
                    <ul className="flex flex-wrap gap-2">
                      {sub.externalLinks.map((lnk, idx) => (
                        <li key={`${lnk.url}-${String(idx)}`}>
                          <a
                            href={lnk.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center rounded border border-surface-700 bg-surface-900 px-2.5 py-1 text-[11px] text-brand-500 underline"
                          >
                            {lnk.label}
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {sub.isResultReleased ? (
                    <div className="rounded border border-status-success/35 bg-status-success/10 p-3 text-xs text-ink-100">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
                        <span>Evaluation Results Released</span>
                        <span className="font-mono text-brand-500">
                          {sub.awardedScore ?? 0} / {activity.maxScore} pts
                        </span>
                      </div>
                      {sub.reviewerComments ? (
                        <p className="mt-1.5 text-ink-200">{sub.reviewerComments}</p>
                      ) : null}
                    </div>
                  ) : sub.status !== 'in_progress' ? (
                    <p className="text-[11px] text-ink-400">
                      Evaluation feedback and scores remain hidden until organizers release results.
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
