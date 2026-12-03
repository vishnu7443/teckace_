import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Search, ShieldCheck, Trash2, Trophy, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useAdminCleanupDirectory } from '@/hooks';
import { adminCleanupLeaderboard, adminCleanupUsers } from '@/services/admin';
import type { ManageableEventSummary } from '@/types/challengeEngine';

interface AdminCleanupPanelProps {
  events: Array<ManageableEventSummary>;
  onNotice: (message: string) => void;
  onRefreshEvents: () => Promise<void>;
}

export function AdminCleanupPanel({ events, onNotice, onRefreshEvents }: AdminCleanupPanelProps) {
  const queryClient = useQueryClient();
  const { data, isLoading, refetch } = useAdminCleanupDirectory(true);

  const [selectedEventId, setSelectedEventId] = useState<string>('ALL');
  const [confirmAction, setConfirmAction] = useState<
    null | 'leaderboard' | 'selected' | 'unenrolled' | 'all_participants'
  >(null);
  const [busy, setBusy] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState<Array<string>>([]);

  const users = useMemo(() => data?.users ?? [], [data?.users]);
  const summary = data?.summary;

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) {
      return users;
    }
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        (u.email ?? '').toLowerCase().includes(q) ||
        (u.rollNumber ?? '').toLowerCase().includes(q),
    );
  }, [users, userSearch]);

  const invalidateEverything = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-cleanup-directory'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-event-overview'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-scoring-ledger'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-grading-queue'] }),
      queryClient.invalidateQueries({ queryKey: ['event-leaderboard'] }),
      queryClient.invalidateQueries({ queryKey: ['team-portal-context'] }),
    ]);
    await Promise.all([refetch(), onRefreshEvents()]);
  };

  const handleCleanLeaderboard = async (): Promise<void> => {
    setBusy(true);
    setConfirmAction(null);
    try {
      const targetId = selectedEventId === 'ALL' ? null : selectedEventId;
      const res = await adminCleanupLeaderboard(targetId);
      const targetLabel =
        targetId === null
          ? `${String(res.clearedEventsCount)} event(s)`
          : (events.find((e) => e.id === targetId)?.title ?? 'selected event');
      onNotice(
        `Cleaned leaderboard for ${targetLabel}: removed ${String(res.clearedScoreEventsCount)} score event(s) and ${String(res.clearedSubmissionsCount)} submission(s).`,
      );
      await invalidateEverything();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to clean leaderboard.');
    } finally {
      setBusy(false);
    }
  };

  const handleCleanUsers = async (
    mode: 'selected' | 'unenrolled' | 'all_participants',
  ): Promise<void> => {
    setBusy(true);
    setConfirmAction(null);
    try {
      const res = await adminCleanupUsers({
        mode,
        userIds: mode === 'selected' ? selectedUserIds : undefined,
      });
      if (mode === 'selected') {
        setSelectedUserIds([]);
      }
      onNotice(
        `Cleaned up ${String(res.deletedUsersCount)} participant user account(s) and ${String(res.deletedTeamsCount)} empty team(s).`,
      );
      await invalidateEverything();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to clean up users.');
    } finally {
      setBusy(false);
    }
  };

  const toggleUserSelection = (userId: string): void => {
    setSelectedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const allFilteredSelected =
    filteredUsers.length > 0 && filteredUsers.every((u) => selectedUserIds.includes(u.userId));

  return (
    <section aria-labelledby="admin-cleanup-heading" className="grid gap-4 lg:grid-cols-2">
      {/* Leaderboard & Score Reset Card */}
      <Card className="space-y-4 border-surface-800 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-accent-500" aria-hidden="true" />
            <h2 id="admin-cleanup-heading" className="text-base font-semibold text-ink-50">
              Clean Leaderboard &amp; Scores
            </h2>
          </div>
          {summary ? (
            <StatusBadge tone="neutral">
              {String(summary.totalScoreEvents)} score log(s)
            </StatusBadge>
          ) : null}
        </div>

        <p className="text-xs leading-relaxed text-ink-300">
          Reset team rankings, individual leaderboard standings, peer votes, submissions, and score
          ledgers cleanly while keeping your event challenges, templates, and question setups
          intact.
        </p>

        {summary ? (
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-lg border border-surface-800 bg-surface-950/60 p-2.5">
              <p className="text-[10px] uppercase text-ink-400">Active Teams</p>
              <p className="mt-0.5 font-mono text-base font-semibold text-ink-50">
                {String(summary.totalTeams)}
              </p>
            </div>
            <div className="rounded-lg border border-surface-800 bg-surface-950/60 p-2.5">
              <p className="text-[10px] uppercase text-ink-400">Score Events</p>
              <p className="mt-0.5 font-mono text-base font-semibold text-ink-50">
                {String(summary.totalScoreEvents)}
              </p>
            </div>
            <div className="rounded-lg border border-surface-800 bg-surface-950/60 p-2.5">
              <p className="text-[10px] uppercase text-ink-400">Submissions</p>
              <p className="mt-0.5 font-mono text-base font-semibold text-ink-50">
                {String(summary.totalSubmissions)}
              </p>
            </div>
          </div>
        ) : null}

        <label className="block space-y-1 text-xs">
          <span className="font-medium text-ink-200">Target Leaderboard Scope</span>
          <select
            aria-label="Target leaderboard scope"
            value={selectedEventId}
            disabled={busy}
            onChange={(e) => {
              setSelectedEventId(e.target.value);
              setConfirmAction(null);
            }}
            className="w-full rounded border border-surface-700 bg-surface-900 px-3 py-2 text-xs text-ink-50"
          >
            <option value="ALL">All Managed Events ({String(events.length)})</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title} ({ev.slug})
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {confirmAction === 'leaderboard' ? (
            <>
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => {
                  void handleCleanLeaderboard();
                }}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                {busy ? 'Cleaning...' : 'Confirm Clean Leaderboard?'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setConfirmAction(null);
                }}
              >
                Cancel
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={busy}
              onClick={() => {
                setConfirmAction('leaderboard');
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Clean Leaderboard
            </Button>
          )}
        </div>
      </Card>

      {/* Participant User Directory Cleanup Card */}
      <Card className="space-y-4 border-surface-800 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-brand-500" aria-hidden="true" />
            <h2 className="text-base font-semibold text-ink-50">Clean Student User Accounts</h2>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-sage-100 px-2.5 py-0.5 text-[11px] font-medium text-ink-50">
            <ShieldCheck className="h-3 w-3 text-status-success" aria-hidden="true" />
            Admins Protected
          </span>
        </div>

        <p className="text-xs leading-relaxed text-ink-300">
          Remove test or inactive student accounts and auto-prune orphaned empty teams. Organizer,
          Event Admin, and Staff accounts are never modified or deleted.
        </p>

        {isLoading ? (
          <LoadingState label="Loading participant directory..." />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Search student users"
                  placeholder="Search name, roll, or email..."
                  value={userSearch}
                  onChange={(e) => {
                    setUserSearch(e.target.value);
                  }}
                  className="w-full rounded border border-surface-700 bg-surface-900 py-1.5 pr-3 pl-8 text-xs text-ink-50"
                />
              </div>
              {filteredUsers.length > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (allFilteredSelected) {
                      setSelectedUserIds([]);
                    } else {
                      setSelectedUserIds(filteredUsers.map((u) => u.userId));
                    }
                  }}
                >
                  {allFilteredSelected ? 'Clear Selection' : 'Select All Visible'}
                </Button>
              ) : null}
            </div>

            {filteredUsers.length === 0 ? (
              <div className="rounded-lg border border-surface-800 bg-surface-950/60 p-4 text-center text-xs text-ink-400">
                No removable student participant accounts found.
              </div>
            ) : (
              <ul className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                {filteredUsers.map((u) => {
                  const checked = selectedUserIds.includes(u.userId);
                  return (
                    <li
                      key={u.userId}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition ${
                        checked
                          ? 'border-brand-500 bg-sage-100/70'
                          : 'border-surface-800 bg-surface-950/50'
                      }`}
                    >
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            toggleUserSelection(u.userId);
                          }}
                        />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-ink-50">{u.displayName}</p>
                          <p className="truncate font-mono text-[11px] text-ink-400">
                            {u.email ?? u.rollNumber ?? u.userId}
                          </p>
                        </div>
                      </label>
                      <div className="flex shrink-0 items-center gap-2 text-[11px]">
                        <StatusBadge tone={u.activeTeamCount > 0 ? 'info' : 'neutral'}>
                          {String(u.activeTeamCount)} team(s)
                        </StatusBadge>
                        <span className="font-mono text-ink-300">
                          {u.careerIndividualScore.toFixed(1)} pts
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-surface-800 pt-3">
              {confirmAction === 'selected' ||
              confirmAction === 'unenrolled' ||
              confirmAction === 'all_participants' ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    disabled={busy}
                    onClick={() => {
                      void handleCleanUsers(confirmAction);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {busy
                      ? 'Removing...'
                      : confirmAction === 'selected'
                        ? `Confirm Remove Selected (${String(selectedUserIds.length)})?`
                        : confirmAction === 'unenrolled'
                          ? `Confirm Clean Unenrolled (${String(summary?.unenrolledCount ?? 0)})?`
                          : `Confirm Clean All Students (${String(summary?.participantCount ?? users.length)})?`}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      setConfirmAction(null);
                    }}
                  >
                    Cancel
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    disabled={busy || selectedUserIds.length === 0}
                    onClick={() => {
                      setConfirmAction('selected');
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove Selected ({String(selectedUserIds.length)})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy || (summary?.unenrolledCount ?? 0) === 0}
                    onClick={() => {
                      setConfirmAction('unenrolled');
                    }}
                  >
                    Clean Unenrolled ({String(summary?.unenrolledCount ?? 0)})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    disabled={busy || users.length === 0}
                    onClick={() => {
                      setConfirmAction('all_participants');
                    }}
                  >
                    Clean All Students ({String(users.length)})
                  </Button>
                </>
              )}
            </div>
          </>
        )}
      </Card>
    </section>
  );
}
