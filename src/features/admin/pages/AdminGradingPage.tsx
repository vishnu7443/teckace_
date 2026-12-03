import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Layers,
  Trash2,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { TransientToast } from '@/components/feedback/TransientToast';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import { getActivityStatusMeta, SecureAttachmentList } from '@/features/activity-engine';
import { useAdminGradingQueue, useDocumentTitle, useTransientNotice } from '@/hooks';
import {
  adminDeleteSubmissionEntry,
  adminEvaluateActivitySubmission,
  adminGradeChallengeSubmission,
  adminPruneOldSubmissions,
} from '@/services/activity';
import type { AdminGradingQueueTeamTile } from '@/types/activityEngine';

export function AdminGradingPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useAdminGradingQueue(eventId);
  useDocumentTitle('Grading & Evaluation Queue');

  const selectedTeamId = searchParams.get('teamId');

  const [scoresMap, setScoresMap] = useState<Record<string, string>>({});
  const [statusMap, setStatusMap] = useState<Record<string, string>>({});
  const [commentsMap, setCommentsMap] = useState<Record<string, string>>({});
  const [releaseMap, setReleaseMap] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pruning, setPruning] = useState(false);
  const [hideOldVersions, setHideOldVersions] = useState(false);
  const [savedRowSignatures, setSavedRowSignatures] = useState<Record<string, string>>({});
  const [notice, setNotice] = useTransientNotice<string>();

  const teamTiles = useMemo<Array<AdminGradingQueueTeamTile>>(() => {
    if (!data) {
      return [];
    }

    const tileMap = new Map<string, AdminGradingQueueTeamTile>();
    for (const tile of data.teams) {
      tileMap.set(tile.teamId, tile);
    }

    // Fallback synthesis for datasets/mocks that supply only flat submissions without `teams`
    if (tileMap.size === 0) {
      for (const sub of data.activitySubmissions) {
        const existing = tileMap.get(sub.teamId) ?? {
          teamId: sub.teamId,
          teamName: sub.teamName,
          teamStatus: 'active',
          effectiveScore: 0,
          pendingActivityCount: 0,
          pendingChallengeCount: 0,
          activitySubmissionCount: 0,
          challengeSubmissionCount: 0,
          oldEntriesCount: 0,
          lastSubmittedAt: null,
        };
        const isPending =
          sub.status === 'submitted' ||
          sub.status === 'under_review' ||
          sub.status === 'revision_requested';
        existing.activitySubmissionCount += 1;
        if (isPending) {
          existing.pendingActivityCount += 1;
        }
        if (!sub.isLatest) {
          existing.oldEntriesCount += 1;
        }
        if (
          sub.submittedAt &&
          (!existing.lastSubmittedAt || sub.submittedAt > existing.lastSubmittedAt)
        ) {
          existing.lastSubmittedAt = sub.submittedAt;
        }
        tileMap.set(sub.teamId, existing);
      }

      for (const chg of data.challengeSubmissions) {
        const existing = tileMap.get(chg.teamId) ?? {
          teamId: chg.teamId,
          teamName: chg.teamName,
          teamStatus: 'active',
          effectiveScore: 0,
          pendingActivityCount: 0,
          pendingChallengeCount: 0,
          activitySubmissionCount: 0,
          challengeSubmissionCount: 0,
          oldEntriesCount: 0,
          lastSubmittedAt: null,
        };
        existing.challengeSubmissionCount += 1;
        if (chg.evaluationStatus === 'pending_manual') {
          existing.pendingChallengeCount += 1;
        }
        if (chg.isLatest === false) {
          existing.oldEntriesCount += 1;
        }
        if (!existing.lastSubmittedAt || chg.submittedAt > existing.lastSubmittedAt) {
          existing.lastSubmittedAt = chg.submittedAt;
        }
        tileMap.set(chg.teamId, existing);
      }
    }

    return Array.from(tileMap.values()).sort((a, b) => {
      const pendA = a.pendingActivityCount + a.pendingChallengeCount;
      const pendB = b.pendingActivityCount + b.pendingChallengeCount;
      if (pendA !== pendB) {
        return pendB - pendA;
      }
      const totA = a.activitySubmissionCount + a.challengeSubmissionCount;
      const totB = b.activitySubmissionCount + b.challengeSubmissionCount;
      if (totA !== totB) {
        return totB - totA;
      }
      return a.teamName.localeCompare(b.teamName);
    });
  }, [data]);

  if (isLoading) {
    return (
      <LoadingState
        label="Loading evaluation queue..."
        detail="Verifying grader permissions and fetching team submission tiles."
      />
    );
  }

  if (isError || !data || !eventId) {
    return (
      <ErrorState
        title="Evaluation Queue Restricted or Unavailable"
        message={error instanceof Error ? error.message : 'Unable to load grading queue.'}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  const refreshQueue = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ['admin-grading-queue'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-scoring-ledger'] });
    await refetch();
  };

  const selectTeam = (teamId: string | null): void => {
    setConfirmDeleteId(null);
    setNotice(null);
    const next = new URLSearchParams(searchParams);
    if (teamId) {
      next.set('teamId', teamId);
    } else {
      next.delete('teamId');
    }
    setSearchParams(next);
  };

  const handleEvaluateActivity = async (submissionId: string): Promise<void> => {
    setNotice(null);
    setSavingId(submissionId);
    const item = data.activitySubmissions.find((s) => s.submissionId === submissionId);
    const manualScoreRaw = scoresMap[submissionId] ?? String(item?.manualScore ?? 0);
    const nextStatus = (statusMap[submissionId] ?? 'accepted') as
      'under_review' | 'evaluated' | 'accepted' | 'rejected' | 'revision_requested';
    const comments = commentsMap[submissionId] ?? item?.reviewerComments ?? '';
    const releaseResult = releaseMap[submissionId] ?? true;

    try {
      await adminEvaluateActivitySubmission({
        eventId,
        submissionId,
        manualScore: Number(manualScoreRaw),
        status: nextStatus,
        rubricScores: {},
        comments,
        releaseResult,
      });
      setSavedRowSignatures((prev) => ({
        ...prev,
        [submissionId]: `${manualScoreRaw}|${nextStatus}|${comments}|${String(releaseResult)}`,
      }));
      setNotice(`Evaluated submission ${submissionId.slice(0, 8)} (${nextStatus}).`);
      await refreshQueue();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Grading failed.');
    } finally {
      setSavingId(null);
    }
  };

  const handleGradeChallenge = async (submissionId: string): Promise<void> => {
    setNotice(null);
    setSavingId(submissionId);
    const item = data.challengeSubmissions.find((s) => s.submissionId === submissionId);
    const scoreRaw = scoresMap[submissionId] ?? String(item?.rawScore ?? 0);
    const evalStatus = (statusMap[submissionId] ?? 'correct') as
      'correct' | 'partial' | 'incorrect';
    const feedback = commentsMap[submissionId] ?? item?.feedback ?? '';

    try {
      await adminGradeChallengeSubmission({
        eventId,
        submissionId,
        awardedScore: Number(scoreRaw),
        evaluationStatus: evalStatus,
        feedback,
      });
      setSavedRowSignatures((prev) => ({
        ...prev,
        [submissionId]: `${scoreRaw}|${evalStatus}|${feedback}`,
      }));
      setNotice(`Graded challenge submission ${submissionId.slice(0, 8)}.`);
      await refreshQueue();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Challenge grading failed.');
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteEntry = async (
    entryKind: 'activity' | 'challenge',
    submissionId: string,
  ): Promise<void> => {
    if (confirmDeleteId !== submissionId) {
      setConfirmDeleteId(submissionId);
      return;
    }
    setNotice(null);
    setSavingId(submissionId);
    setConfirmDeleteId(null);
    try {
      const res = await adminDeleteSubmissionEntry({
        eventId,
        entryKind,
        submissionId,
      });
      const deltaNote =
        res.ledgerDelta !== 0 ? ` · Ledger reconciled (${String(res.ledgerDelta)} pts)` : '';
      setNotice(`Deleted ${entryKind} submission entry ${submissionId.slice(0, 8)}${deltaNote}.`);
      await refreshQueue();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to delete submission entry.');
    } finally {
      setSavingId(null);
    }
  };

  const handlePruneOldEntries = async (teamId?: string): Promise<void> => {
    setNotice(null);
    setPruning(true);
    try {
      const res = await adminPruneOldSubmissions({ eventId, teamId });
      const totalDeleted = res.deletedActivityEntries + res.deletedChallengeEntries;
      setNotice(
        totalDeleted === 0
          ? 'No superseded old entries found to delete.'
          : `Deleted ${String(totalDeleted)} old superseded entry/entries cleanly.`,
      );
      await refreshQueue();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to prune old entries.');
    } finally {
      setPruning(false);
    }
  };

  const selectedTeam = selectedTeamId
    ? (teamTiles.find((t) => t.teamId === selectedTeamId) ?? null)
    : null;

  const teamActivitySubs = selectedTeam
    ? data.activitySubmissions
        .filter((s) => s.teamId === selectedTeam.teamId)
        .filter((s) => (!hideOldVersions ? true : s.isLatest))
    : [];

  const teamChallengeSubs = selectedTeam
    ? data.challengeSubmissions
        .filter((s) => s.teamId === selectedTeam.teamId)
        .filter((s) => (!hideOldVersions ? true : s.isLatest !== false))
    : [];

  const totalPendingAll = teamTiles.reduce(
    (sum, t) => sum + t.pendingActivityCount + t.pendingChallengeCount,
    0,
  );
  const totalSubmissionsAll = data.activitySubmissions.length + data.challengeSubmissions.length;
  const totalOldEntriesAll = teamTiles.reduce((sum, t) => sum + t.oldEntriesCount, 0);

  return (
    <section aria-labelledby="grading-queue-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <StatusBadge tone="info">Grader & Admin Console</StatusBadge>
          <h1
            id="grading-queue-heading"
            className="text-3xl font-normal tracking-tight text-ink-50"
          >
            {selectedTeam ? `Grading · ${selectedTeam.teamName}` : 'Submission Evaluation Queue'}
          </h1>
          <p className="text-xs text-ink-400">
            {selectedTeam
              ? 'Review submissions, release feedback, or remove obsolete entries for this team.'
              : 'Select an individual team tile below to open that team’s dedicated grading section.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedTeam ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                selectTeam(null);
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              All Team Tiles
            </Button>
          ) : null}
          <Link
            to={`/admin/events/${eventId}/scores`}
            className="inline-flex h-9 items-center rounded border border-surface-700 bg-surface-900 px-3 text-xs font-medium text-ink-50 hover:bg-surface-850"
          >
            Score Ledger
          </Link>
          <Link
            to={APP_ROUTES.adminRoot}
            className="inline-flex h-9 items-center gap-1 rounded border border-surface-700 bg-surface-900 px-3 text-xs font-medium text-ink-50 hover:bg-surface-850"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Admin Home
          </Link>
        </div>
      </div>

      {notice ? (
        <TransientToast
          message={notice}
          onDismiss={() => {
            setNotice(null);
          }}
        />
      ) : null}

      {!selectedTeam ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-4">
            <Card className="p-4">
              <p className="text-[11px] uppercase tracking-wide text-ink-400">Event Teams</p>
              <p className="mt-1 font-mono text-2xl font-medium text-ink-50">{teamTiles.length}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] uppercase tracking-wide text-ink-400">Pending Review</p>
              <p className="mt-1 font-mono text-2xl font-medium text-brand-500">
                {totalPendingAll}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] uppercase tracking-wide text-ink-400">Total Entries</p>
              <p className="mt-1 font-mono text-2xl font-medium text-ink-50">
                {totalSubmissionsAll}
              </p>
            </Card>
            <Card className="flex items-center justify-between gap-2 p-4">
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-400">Old Versions</p>
                <p className="mt-1 font-mono text-2xl font-medium text-ink-200">
                  {totalOldEntriesAll}
                </p>
              </div>
              {totalOldEntriesAll > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={pruning}
                  onClick={() => {
                    void handlePruneOldEntries();
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {pruning ? 'Clearing...' : 'Delete Old'}
                </Button>
              ) : null}
            </Card>
          </div>

          {teamTiles.length === 0 ? (
            <Card className="p-8 text-center">
              <Users className="mx-auto h-8 w-8 text-ink-400" aria-hidden="true" />
              <h2 className="mt-3 text-base font-medium text-ink-50">No Teams Registered Yet</h2>
              <p className="mt-1 text-xs text-ink-400">
                Team tiles will appear here as soon as teams register or submit work.
              </p>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {teamTiles.map((tile) => {
                const pendingCount = tile.pendingActivityCount + tile.pendingChallengeCount;
                const totalEntries = tile.activitySubmissionCount + tile.challengeSubmissionCount;
                return (
                  <button
                    key={tile.teamId}
                    type="button"
                    onClick={() => {
                      selectTeam(tile.teamId);
                    }}
                    className="group flex cursor-pointer flex-col justify-between gap-4 rounded-xl border border-surface-800 bg-surface-900 p-5 text-left transition-all hover:border-brand-500/60 hover:bg-surface-850/70 focus-visible:outline-2 focus-visible:outline-brand-500"
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <StatusBadge tone={pendingCount > 0 ? 'warning' : 'success'}>
                          {pendingCount > 0
                            ? `${String(pendingCount)} Need Review`
                            : totalEntries > 0
                              ? 'All Reviewed'
                              : 'No Submissions'}
                        </StatusBadge>
                        <StatusBadge tone="neutral">{tile.teamStatus.toUpperCase()}</StatusBadge>
                      </div>

                      <div>
                        <h2 className="text-lg font-medium text-ink-50 group-hover:text-brand-500">
                          {tile.teamName}
                        </h2>
                        <p className="mt-0.5 font-mono text-xs text-ink-400">
                          Score: {tile.effectiveScore.toFixed(2)} pts
                        </p>
                      </div>

                      <dl className="grid grid-cols-3 gap-2 rounded-lg border border-surface-800 bg-surface-950/60 p-2.5 text-center text-[11px]">
                        <div>
                          <dt className="text-ink-400">Activities</dt>
                          <dd className="font-mono text-sm font-medium text-ink-50">
                            {tile.activitySubmissionCount}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-ink-400">Challenges</dt>
                          <dd className="font-mono text-sm font-medium text-ink-50">
                            {tile.challengeSubmissionCount}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-ink-400">Old</dt>
                          <dd className="font-mono text-sm font-medium text-ink-200">
                            {tile.oldEntriesCount}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="flex items-center justify-between border-t border-surface-800 pt-3 text-xs">
                      <span className="inline-flex items-center gap-1 text-[11px] text-ink-400">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {tile.lastSubmittedAt
                          ? new Date(tile.lastSubmittedAt).toLocaleString()
                          : 'Awaiting first submit'}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-brand-500">
                        Grade Team
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-medium text-ink-50">{selectedTeam.teamName}</span>
                <StatusBadge tone="neutral">{selectedTeam.teamStatus.toUpperCase()}</StatusBadge>
                <StatusBadge tone="info">{selectedTeam.effectiveScore.toFixed(2)} pts</StatusBadge>
              </div>
              <p className="font-mono text-xs text-ink-400">
                {selectedTeam.activitySubmissionCount} activity entry(s) ·{' '}
                {selectedTeam.challengeSubmissionCount} challenge entry(s) ·{' '}
                {selectedTeam.oldEntriesCount} old superseded entry(s)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-surface-700 bg-surface-950/60 px-2.5 py-1.5 text-xs text-ink-200">
                <input
                  type="checkbox"
                  checked={hideOldVersions}
                  onChange={(e) => {
                    setHideOldVersions(e.target.checked);
                  }}
                />
                Latest versions only
              </label>

              {selectedTeam.oldEntriesCount > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={pruning}
                  onClick={() => {
                    void handlePruneOldEntries(selectedTeam.teamId);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {pruning
                    ? 'Deleting...'
                    : `Delete Old Entries (${String(selectedTeam.oldEntriesCount)})`}
                </Button>
              ) : null}
            </div>
          </Card>

          <Card className="space-y-4 p-6">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-brand-500" aria-hidden="true" />
              <h2 className="text-lg font-medium text-ink-50">
                Universal Activity Submissions ({teamActivitySubs.length})
              </h2>
            </div>

            {teamActivitySubs.length === 0 ? (
              <p className="text-xs text-ink-400">
                No finalized activity submissions for this team.
              </p>
            ) : (
              <div className="space-y-4">
                {teamActivitySubs.map((sub) => {
                  const sMeta = getActivityStatusMeta(sub.status);
                  const isConfirming = confirmDeleteId === sub.submissionId;
                  return (
                    <div
                      key={sub.submissionId}
                      className="space-y-3 rounded-lg border border-surface-800 bg-surface-950/60 p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-ink-50">{sub.activityTitle}</span>
                          <StatusBadge tone={sMeta.tone}>{sMeta.label}</StatusBadge>
                          <span className="font-mono text-ink-400">
                            v{sub.versionNumber}
                            {sub.isLatest ? ' (Latest)' : ' (Old Version)'} · Max {sub.maxScore} pts
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {sub.isResultReleased ? (
                            <StatusBadge tone="success">
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              Released ({sub.awardedScore} pts)
                            </StatusBadge>
                          ) : (
                            <StatusBadge tone="neutral">Hidden from team</StatusBadge>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={savingId === sub.submissionId}
                            onClick={() => {
                              void handleDeleteEntry('activity', sub.submissionId);
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-status-danger" aria-hidden="true" />
                            {isConfirming ? 'Confirm Delete' : 'Delete Entry'}
                          </Button>
                        </div>
                      </div>

                      {Object.keys(sub.responseData).length > 0 ? (
                        <pre className="max-h-48 overflow-auto rounded border border-surface-800 bg-surface-900 p-2.5 font-mono text-[11px] text-ink-200">
                          {JSON.stringify(sub.responseData, null, 2)}
                        </pre>
                      ) : null}

                      {sub.externalLinks.length > 0 ? (
                        <ul className="flex flex-wrap gap-2">
                          {sub.externalLinks.map((lnk) => (
                            <li key={`${lnk.url}-${lnk.label}`}>
                              <a
                                href={lnk.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded border border-surface-700 bg-surface-900 px-2.5 py-1 text-[11px] text-brand-500 hover:underline"
                              >
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                {lnk.label || lnk.url}
                              </a>
                            </li>
                          ))}
                        </ul>
                      ) : null}

                      {sub.files.length > 0 ? <SecureAttachmentList files={sub.files} /> : null}

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-ink-400">
                          Judge Quick Score:
                        </span>
                        {[
                          { label: '100% Full', pct: 1 },
                          { label: '75%', pct: 0.75 },
                          { label: '50%', pct: 0.5 },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              const pts = Math.round(sub.maxScore * preset.pct * 100) / 100;
                              setScoresMap({ ...scoresMap, [sub.submissionId]: String(pts) });
                              setStatusMap({ ...statusMap, [sub.submissionId]: 'accepted' });
                            }}
                            className="cursor-pointer rounded border border-surface-700 bg-surface-900 px-2 py-0.5 font-mono text-[11px] text-ink-200 hover:border-brand-500 hover:text-ink-50"
                          >
                            {preset.label} ({Math.round(sub.maxScore * preset.pct)})
                          </button>
                        ))}
                      </div>

                      <div className="grid gap-2 sm:grid-cols-12">
                        <input
                          aria-label={`Score for ${sub.teamName} ${sub.activityTitle}`}
                          type="number"
                          min={0}
                          max={sub.maxScore}
                          value={scoresMap[sub.submissionId] ?? String(sub.manualScore ?? 0)}
                          onChange={(e) => {
                            setScoresMap({ ...scoresMap, [sub.submissionId]: e.target.value });
                          }}
                          className="rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-ink-50 sm:col-span-2"
                        />
                        <select
                          aria-label={`Verdict for ${sub.teamName}`}
                          value={
                            statusMap[sub.submissionId] ??
                            (sub.status === 'submitted' ? 'accepted' : sub.status)
                          }
                          onChange={(e) => {
                            setStatusMap({ ...statusMap, [sub.submissionId]: e.target.value });
                          }}
                          className="rounded border border-surface-700 bg-surface-900 px-2 py-1.5 text-ink-50 sm:col-span-3"
                        >
                          <option value="under_review">Under review</option>
                          <option value="accepted">Accepted</option>
                          <option value="evaluated">Evaluated</option>
                          <option value="revision_requested">Revision requested</option>
                          <option value="rejected">Rejected</option>
                        </select>
                        <input
                          type="text"
                          placeholder="Evaluator comments"
                          value={commentsMap[sub.submissionId] ?? sub.reviewerComments ?? ''}
                          onChange={(e) => {
                            setCommentsMap({ ...commentsMap, [sub.submissionId]: e.target.value });
                          }}
                          className="rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-ink-50 sm:col-span-4"
                        />
                        <label className="flex items-center gap-1.5 text-[11px] text-ink-200 sm:col-span-2">
                          <input
                            type="checkbox"
                            checked={releaseMap[sub.submissionId] ?? true}
                            onChange={(e) => {
                              setReleaseMap({
                                ...releaseMap,
                                [sub.submissionId]: e.target.checked,
                              });
                            }}
                          />
                          Release result
                        </label>
                        <Button
                          type="button"
                          size="sm"
                          variant={
                            savedRowSignatures[sub.submissionId] ===
                            `${scoresMap[sub.submissionId] ?? String(sub.manualScore ?? 0)}|${
                              statusMap[sub.submissionId] ??
                              (sub.status === 'submitted' ? 'accepted' : sub.status)
                            }|${commentsMap[sub.submissionId] ?? sub.reviewerComments ?? ''}|${String(
                              releaseMap[sub.submissionId] ?? true,
                            )}`
                              ? 'secondary'
                              : 'primary'
                          }
                          disabled={
                            savingId === sub.submissionId ||
                            savedRowSignatures[sub.submissionId] ===
                              `${scoresMap[sub.submissionId] ?? String(sub.manualScore ?? 0)}|${
                                statusMap[sub.submissionId] ??
                                (sub.status === 'submitted' ? 'accepted' : sub.status)
                              }|${commentsMap[sub.submissionId] ?? sub.reviewerComments ?? ''}|${String(
                                releaseMap[sub.submissionId] ?? true,
                              )}`
                          }
                          onClick={() => {
                            void handleEvaluateActivity(sub.submissionId);
                          }}
                          className="sm:col-span-1"
                        >
                          {savingId === sub.submissionId
                            ? '...'
                            : savedRowSignatures[sub.submissionId] ===
                                `${scoresMap[sub.submissionId] ?? String(sub.manualScore ?? 0)}|${
                                  statusMap[sub.submissionId] ??
                                  (sub.status === 'submitted' ? 'accepted' : sub.status)
                                }|${commentsMap[sub.submissionId] ?? sub.reviewerComments ?? ''}|${String(
                                  releaseMap[sub.submissionId] ?? true,
                                )}`
                              ? 'Saved'
                              : 'Save'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card className="space-y-4 p-6">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-brand-500" aria-hidden="true" />
              <h2 className="text-lg font-medium text-ink-50">
                Challenge Submissions ({teamChallengeSubs.length})
              </h2>
            </div>

            {teamChallengeSubs.length === 0 ? (
              <p className="text-xs text-ink-400">
                No challenge submissions recorded for this team.
              </p>
            ) : (
              <div className="space-y-3">
                {teamChallengeSubs.map((sub) => {
                  const isConfirming = confirmDeleteId === sub.submissionId;
                  return (
                    <div
                      key={sub.submissionId}
                      className="space-y-2.5 rounded-lg border border-surface-800 bg-surface-950/60 p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-ink-50">{sub.challengeTitle}</span>
                          <span className="font-mono text-ink-400">
                            (#{sub.attemptNumber}
                            {sub.isLatest === false ? ' · Old Attempt' : ''})
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge
                            tone={
                              sub.evaluationStatus === 'correct'
                                ? 'success'
                                : sub.evaluationStatus === 'pending_manual'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          >
                            {sub.evaluationStatus} · {sub.rawScore}/{sub.maxPoints} pts
                          </StatusBadge>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={savingId === sub.submissionId}
                            onClick={() => {
                              void handleDeleteEntry('challenge', sub.submissionId);
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-status-danger" aria-hidden="true" />
                            {isConfirming ? 'Confirm Delete' : 'Delete Entry'}
                          </Button>
                        </div>
                      </div>

                      <pre className="max-h-36 overflow-auto rounded border border-surface-800 bg-surface-900 p-2 font-mono text-[11px] text-ink-200">
                        {JSON.stringify(sub.payload, null, 2)}
                      </pre>

                      <div className="grid gap-2 sm:grid-cols-12">
                        <input
                          aria-label={`Challenge score for ${sub.submissionId}`}
                          type="number"
                          min={0}
                          max={sub.maxPoints}
                          value={scoresMap[sub.submissionId] ?? String(sub.rawScore)}
                          onChange={(e) => {
                            setScoresMap({ ...scoresMap, [sub.submissionId]: e.target.value });
                          }}
                          className="rounded border border-surface-700 bg-surface-900 px-2 py-1.5 font-mono text-ink-50 sm:col-span-2"
                        />
                        <select
                          aria-label={`Challenge verdict for ${sub.submissionId}`}
                          value={
                            statusMap[sub.submissionId] ??
                            (sub.evaluationStatus === 'pending_manual'
                              ? 'correct'
                              : sub.evaluationStatus)
                          }
                          onChange={(e) => {
                            setStatusMap({ ...statusMap, [sub.submissionId]: e.target.value });
                          }}
                          className="rounded border border-surface-700 bg-surface-900 px-2 py-1.5 text-ink-50 sm:col-span-3"
                        >
                          <option value="correct">Correct</option>
                          <option value="partial">Partial</option>
                          <option value="incorrect">Incorrect</option>
                        </select>
                        <input
                          type="text"
                          placeholder="Grader feedback"
                          value={commentsMap[sub.submissionId] ?? sub.feedback ?? ''}
                          onChange={(e) => {
                            setCommentsMap({ ...commentsMap, [sub.submissionId]: e.target.value });
                          }}
                          className="rounded border border-surface-700 bg-surface-900 px-2 py-1.5 text-ink-50 sm:col-span-5"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant={
                            savedRowSignatures[sub.submissionId] ===
                            `${scoresMap[sub.submissionId] ?? String(sub.rawScore)}|${
                              statusMap[sub.submissionId] ??
                              (sub.evaluationStatus === 'pending_manual'
                                ? 'correct'
                                : sub.evaluationStatus)
                            }|${commentsMap[sub.submissionId] ?? sub.feedback ?? ''}`
                              ? 'secondary'
                              : 'primary'
                          }
                          disabled={
                            savingId === sub.submissionId ||
                            savedRowSignatures[sub.submissionId] ===
                              `${scoresMap[sub.submissionId] ?? String(sub.rawScore)}|${
                                statusMap[sub.submissionId] ??
                                (sub.evaluationStatus === 'pending_manual'
                                  ? 'correct'
                                  : sub.evaluationStatus)
                              }|${commentsMap[sub.submissionId] ?? sub.feedback ?? ''}`
                          }
                          onClick={() => {
                            void handleGradeChallenge(sub.submissionId);
                          }}
                          className="sm:col-span-2"
                        >
                          {savingId === sub.submissionId
                            ? 'Saving...'
                            : savedRowSignatures[sub.submissionId] ===
                                `${scoresMap[sub.submissionId] ?? String(sub.rawScore)}|${
                                  statusMap[sub.submissionId] ??
                                  (sub.evaluationStatus === 'pending_manual'
                                    ? 'correct'
                                    : sub.evaluationStatus)
                                }|${commentsMap[sub.submissionId] ?? sub.feedback ?? ''}`
                              ? 'Saved'
                              : 'Apply Grade'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}
    </section>
  );
}
