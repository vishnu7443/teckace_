import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Award,
  BarChart3,
  CheckCircle2,
  Plus,
  RefreshCw,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { type SyntheticEvent, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { TransientToast } from '@/components/feedback/TransientToast';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import {
  useAdminEventOverview,
  useAdminScoringLedger,
  useDocumentTitle,
  useEventLeaderboard,
  useTransientNotice,
} from '@/hooks';
import { adminAdjustTeamScore } from '@/services/activity';
import { adminCleanupLeaderboard } from '@/services/admin';

const SOURCE_LABELS: Record<string, string> = {
  challenge_solve: 'Challenge Solve',
  partial_upgrade: 'Partial Upgrade',
  hint_penalty: 'Hint Penalty',
  level_bonus: 'Level Bonus',
  manual_adjustment: 'Manual Adjustment',
  submission_regrade: 'Submission Regrade',
  penalty_reversal: 'Penalty Reversal',
  activity_solve: 'Activity Solve',
  activity_upgrade: 'Activity Upgrade',
  activity_regrade: 'Activity Regrade',
};

export function AdminScoresPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useAdminScoringLedger(eventId);
  const overviewQuery = useAdminEventOverview(eventId);
  const leaderboardQuery = useEventLeaderboard(overviewQuery.data?.event.slug);
  useDocumentTitle('Team Marks & Scoreboard');

  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmCleanBoard, setConfirmCleanBoard] = useState(false);
  const [cleaningBoard, setCleaningBoard] = useState(false);
  const [notice, setNotice] = useTransientNotice<string>();

  const sortedTeams = useMemo(() => {
    if (!data) {
      return [];
    }
    return [...data.teams].sort((a, b) => {
      if (b.effectiveScore !== a.effectiveScore) {
        return b.effectiveScore - a.effectiveScore;
      }
      return b.solvedCount - a.solvedCount;
    });
  }, [data]);

  const overviewByTeamId = useMemo(() => {
    const map = new Map<string, { memberCount: number; completedAt: string | null }>();
    for (const t of overviewQuery.data?.teams ?? []) {
      map.set(t.teamId, { memberCount: t.memberCount, completedAt: t.completedAt });
    }
    return map;
  }, [overviewQuery.data]);

  const membersByTeamId = useMemo(() => {
    const map = new Map<
      string,
      Array<{
        userId: string;
        displayName: string;
        peerRatingAvg: number;
        individualScore: number;
      }>
    >();
    const lb = leaderboardQuery.data;
    if (lb?.authorized) {
      for (const row of lb.individualStandings) {
        const list = map.get(row.teamId) ?? [];
        list.push({
          userId: row.userId,
          displayName: row.displayName,
          peerRatingAvg: row.peerRatingAvg,
          individualScore: row.individualScore,
        });
        map.set(row.teamId, list);
      }
    }
    return map;
  }, [leaderboardQuery.data]);

  if (isLoading) {
    return (
      <LoadingState
        label="Loading team marks scoreboard..."
        detail="Fetching team marks, member breakdown, and score activity."
      />
    );
  }

  if (isError || !data || !eventId) {
    return (
      <ErrorState
        title="Team Marks Unavailable"
        message={error instanceof Error ? error.message : 'Unable to load scoring ledger.'}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  const selectedTeam = sortedTeams.find((t) => t.teamId === selectedTeamId) ?? null;
  const selectedTeamEvents = selectedTeam
    ? data.scoreEvents.filter((se) => se.teamId === selectedTeam.teamId)
    : [];
  const topTeam = sortedTeams[0];
  const avgMarks =
    sortedTeams.length > 0
      ? sortedTeams.reduce((acc, t) => acc + t.effectiveScore, 0) / sortedTeams.length
      : 0;
  const completedCount = sortedTeams.filter(
    (t) => overviewByTeamId.get(t.teamId)?.completedAt,
  ).length;
  const eventTitle = overviewQuery.data?.event.title;
  const eventSlug = overviewQuery.data?.event.slug;

  const handleAdjust = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!selectedTeam) {
      return;
    }
    setNotice(null);
    setSaving(true);
    try {
      await adminAdjustTeamScore({
        eventId,
        teamId: selectedTeam.teamId,
        pointsDelta: Number(delta),
        reason,
        idempotencyKey: `adj:${crypto.randomUUID()}`,
      });
      setDelta('');
      setReason('');
      setNotice('Score adjustment saved and recorded in the audit ledger.');
      await queryClient.invalidateQueries({ queryKey: ['admin-scoring-ledger'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-event-overview'] });
      await queryClient.invalidateQueries({ queryKey: ['event-leaderboard'] });
      await refetch();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Adjustment failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleCleanEventLeaderboard = async (): Promise<void> => {
    if (!eventId) {
      return;
    }
    setCleaningBoard(true);
    setConfirmCleanBoard(false);
    try {
      const res = await adminCleanupLeaderboard(eventId);
      setNotice(
        `Cleaned leaderboard: reset ${String(res.clearedScoreEventsCount)} score event(s) and ${String(res.clearedSubmissionsCount)} submission(s).`,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-scoring-ledger'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-event-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['event-leaderboard'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-cleanup-directory'] }),
      ]);
      await refetch();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to clean leaderboard.');
    } finally {
      setCleaningBoard(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <StatusBadge tone="info">
            {eventTitle ? `${eventTitle} · Team Marks` : 'Event Marks & Audit Ledger'}
          </StatusBadge>
          <h1 className="mt-1 text-3xl font-normal tracking-tight text-ink-50">
            Team Scores & Audit Ledger
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {confirmCleanBoard ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="danger"
                disabled={cleaningBoard}
                onClick={() => {
                  void handleCleanEventLeaderboard();
                }}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                {cleaningBoard ? 'Cleaning...' : 'Confirm Clean Leaderboard?'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={cleaningBoard}
                onClick={() => {
                  setConfirmCleanBoard(false);
                }}
              >
                Cancel
              </Button>
            </>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={cleaningBoard}
              onClick={() => {
                setConfirmCleanBoard(true);
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Clean Leaderboard
            </Button>
          )}
          {eventSlug ? (
            <Link
              to={`/events/${eventSlug}/leaderboard`}
              className="inline-flex h-9 items-center rounded border border-surface-700 bg-surface-900 px-3 text-xs font-medium text-ink-50"
            >
              Dual Leaderboard
            </Link>
          ) : null}
          <Link
            to={`/admin/events/${eventId}/grading`}
            className="inline-flex h-9 items-center rounded border border-surface-700 bg-surface-900 px-3 text-xs font-medium text-ink-50"
          >
            Grading Queue
          </Link>
          <Link
            to={APP_ROUTES.adminRoot}
            className="inline-flex h-9 items-center gap-1 rounded border border-surface-700 bg-surface-900 px-3 text-xs font-medium text-ink-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Admin Home
          </Link>
        </div>
      </div>

      {notice && !selectedTeam ? (
        <TransientToast
          message={notice}
          onDismiss={() => {
            setNotice(null);
          }}
        />
      ) : null}

      {/* KPI Summary Tiles */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="space-y-1 p-4">
          <div className="flex items-center justify-between text-xs text-ink-400">
            <span>Participating Teams</span>
            <Users className="h-4 w-4 text-brand-500" aria-hidden="true" />
          </div>
          <p className="font-mono text-2xl font-semibold text-ink-50 tabular-nums">
            {sortedTeams.length}
          </p>
          <p className="text-[11px] text-ink-400">{completedCount} Completed Event</p>
        </Card>

        <Card className="space-y-1 p-4">
          <div className="flex items-center justify-between text-xs text-ink-400">
            <span>Top Performing Team</span>
            <Trophy className="h-4 w-4 text-brand-500" aria-hidden="true" />
          </div>
          <p className="truncate text-xl font-semibold text-brand-500">
            {topTeam ? topTeam.teamName : 'No teams yet'}
          </p>
          <p className="font-mono text-[11px] text-ink-400">
            {topTeam
              ? `Top marks: ${topTeam.effectiveScore.toFixed(1)} · ${String(topTeam.solvedCount)} solved`
              : 'Awaiting submissions'}
          </p>
        </Card>

        <Card className="space-y-1 p-4">
          <div className="flex items-center justify-between text-xs text-ink-400">
            <span>Average Team Marks</span>
            <BarChart3 className="h-4 w-4 text-accent-500" aria-hidden="true" />
          </div>
          <p className="font-mono text-2xl font-semibold text-ink-50 tabular-nums">
            {avgMarks.toFixed(1)} avg
          </p>
          <p className="text-[11px] text-ink-400">Across all participating squads</p>
        </Card>

        <Card className="space-y-1 p-4">
          <div className="flex items-center justify-between text-xs text-ink-400">
            <span>Verified Score Events</span>
            <CheckCircle2 className="h-4 w-4 text-status-success" aria-hidden="true" />
          </div>
          <p className="font-mono text-2xl font-semibold text-ink-50 tabular-nums">
            {data.scoreEvents.length}
          </p>
          <p className="text-[11px] text-ink-400">Immutable scoring log</p>
        </Card>
      </div>

      {/* Tiled Team Marks Grid */}
      <Card className="space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-brand-500" aria-hidden="true" />
            <h2 className="text-lg font-medium text-ink-50">Team Marks Directory</h2>
          </div>
          <span className="text-xs text-ink-400">
            Click a team tile to view score activity and apply manual mark adjustments
          </span>
        </div>

        {sortedTeams.length === 0 ? (
          <p className="text-xs text-ink-400">No teams have registered or scored yet.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {sortedTeams.map((t, idx) => {
              const meta = overviewByTeamId.get(t.teamId);
              const members = membersByTeamId.get(t.teamId) ?? [];
              const isSelected = t.teamId === selectedTeamId;

              return (
                <div
                  key={t.teamId}
                  onClick={() => {
                    setSelectedTeamId((prev) => (prev === t.teamId ? null : t.teamId));
                    setNotice(null);
                  }}
                  className={`flex cursor-pointer flex-col justify-between space-y-4 rounded-xl border p-5 shadow-xs transition-colors ${
                    isSelected
                      ? 'border-brand-500 bg-brand-500/10 ring-1 ring-brand-500/40'
                      : idx === 0
                        ? 'border-brand-500/35 bg-brand-500/5 hover:border-brand-500/60'
                        : 'border-surface-800 bg-surface-950/60 hover:border-surface-600'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-block rounded bg-surface-900 px-2 py-0.5 font-mono text-xs font-semibold text-brand-500">
                          Rank #{idx + 1}
                        </span>
                        {meta ? (
                          <span className="text-[11px] text-ink-400">
                            {meta.memberCount} member(s)
                          </span>
                        ) : null}
                      </div>
                      <h3 className="truncate text-lg font-semibold text-ink-50">{t.teamName}</h3>
                    </div>
                    <StatusBadge
                      tone={
                        meta?.completedAt
                          ? 'success'
                          : t.teamStatus === 'active'
                            ? 'info'
                            : 'warning'
                      }
                    >
                      {meta?.completedAt ? 'Completed' : t.teamStatus}
                    </StatusBadge>
                  </div>

                  <div className="rounded-lg border border-surface-800 bg-surface-900/90 px-4 py-3">
                    <p className="text-[11px] uppercase tracking-wider text-ink-400">
                      Total Team Marks
                    </p>
                    <p className="mt-0.5 font-mono text-2xl font-semibold text-brand-500 tabular-nums">
                      {t.effectiveScore.toFixed(2)} pts
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded border border-surface-800 bg-surface-900/60 p-2">
                      <p className="text-[10px] uppercase text-ink-400">Solved</p>
                      <p className="mt-0.5 font-mono font-medium text-ink-50">{t.solvedCount}</p>
                    </div>
                    <div className="rounded border border-surface-800 bg-surface-900/60 p-2">
                      <p className="text-[10px] uppercase text-ink-400">Levels</p>
                      <p className="mt-0.5 font-mono font-medium text-ink-50">
                        {t.levelsCompletedCount}
                      </p>
                    </div>
                    <div className="rounded border border-surface-800 bg-surface-900/60 p-2">
                      <p className="text-[10px] uppercase text-ink-400">Hints</p>
                      <p className="mt-0.5 font-mono font-medium text-ink-50">{t.hintsUsedCount}</p>
                    </div>
                  </div>

                  {members.length > 0 ? (
                    <div className="space-y-1.5 border-t border-surface-800 pt-3 text-xs">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-ink-400">
                        Member Individual Marks
                      </p>
                      <div className="space-y-1">
                        {members.map((m) => (
                          <div
                            key={m.userId}
                            className="flex items-center justify-between gap-2 rounded bg-surface-900/50 px-2.5 py-1.5"
                          >
                            <span className="truncate text-ink-200">{m.displayName}</span>
                            <span className="shrink-0 font-mono text-[11px] font-medium text-brand-500">
                              {m.individualScore.toFixed(2)} pts ({m.peerRatingAvg.toFixed(1)}★)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="flex justify-end border-t border-surface-800/70 pt-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedTeamId((prev) => (prev === t.teamId ? null : t.teamId));
                        setNotice(null);
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-surface-700 bg-surface-900 px-2.5 py-1 text-[11px] font-medium text-brand-500 hover:bg-surface-850"
                    >
                      {isSelected ? 'Hide Team Details' : 'View Details & Adjust Marks'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {selectedTeam ? (
        <div className="space-y-6">
          <Card className="p-6">
            <form
              onSubmit={(e) => {
                void handleAdjust(e);
              }}
              className="space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-medium text-ink-50">
                    Audited Manual Score Adjustment (Event Admin) · {selectedTeam.teamName}
                  </h2>
                  <p className="text-xs text-ink-400">
                    Add bonus points or apply penalties for {selectedTeam.teamName} with a mandatory
                    audit note. Changes update team marks immediately.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSelectedTeamId(null);
                    setNotice(null);
                  }}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Close Details
                </Button>
              </div>
              <div className="grid gap-2 sm:grid-cols-12">
                <div className="flex items-center rounded border border-surface-700 bg-surface-900 px-3 py-1.5 text-xs font-medium text-ink-50 sm:col-span-3">
                  {selectedTeam.teamName}
                </div>
                <input
                  type="number"
                  step="0.5"
                  required
                  placeholder="Delta (+ / -)"
                  value={delta}
                  onChange={(e) => {
                    setDelta(e.target.value);
                  }}
                  className="rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50 sm:col-span-2"
                />
                <input
                  type="text"
                  required
                  placeholder="Mandatory audit reason (min 3 chars)"
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                  }}
                  className="rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50 sm:col-span-5"
                />
                <Button type="submit" size="sm" disabled={saving} className="sm:col-span-2">
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {saving ? 'Applying...' : 'Apply'}
                </Button>
              </div>
              {notice ? (
                <TransientToast
                  message={notice}
                  onDismiss={() => {
                    setNotice(null);
                  }}
                />
              ) : null}
            </form>
          </Card>

          <Card className="space-y-3 p-6">
            <h2 className="text-base font-medium text-ink-50">
              {selectedTeam.teamName} · Score Activity Ledger ({selectedTeamEvents.length})
            </h2>
            {selectedTeamEvents.length === 0 ? (
              <p className="text-xs text-ink-400">
                No score events recorded for {selectedTeam.teamName} yet.
              </p>
            ) : (
              <div className="space-y-2">
                {selectedTeamEvents.map((se) => (
                  <div
                    key={se.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-surface-800 bg-surface-950/60 px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={se.pointsDelta >= 0 ? 'success' : 'warning'}>
                        {se.pointsDelta >= 0
                          ? `+${String(se.pointsDelta)}`
                          : String(se.pointsDelta)}{' '}
                        pts
                      </StatusBadge>
                      <span className="font-medium text-ink-50">{se.teamName}</span>
                      <span className="rounded bg-surface-900 px-1.5 py-0.5 text-[11px] text-ink-300">
                        {SOURCE_LABELS[se.sourceType] ?? se.sourceType}
                      </span>
                      <span className="text-ink-300">{se.reason}</span>
                    </div>
                    <span className="font-mono text-[11px] text-ink-400">
                      {new Date(se.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}
    </section>
  );
}
