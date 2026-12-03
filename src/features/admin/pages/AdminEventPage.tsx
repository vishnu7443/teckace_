import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, RefreshCw, Settings, Trash2, UserPlus, Users, Vote } from 'lucide-react';
import { type SyntheticEvent, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { TransientToast } from '@/components/feedback/TransientToast';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import {
  queueRouteToast,
  useAdminEventOverview,
  useDocumentTitle,
  useTransientNotice,
} from '@/hooks';
import { adminCleanupLeaderboard } from '@/services/admin';
import {
  adminCreateOrUpdateEvent,
  adminDeleteEvent,
  adminProvisionCampusStudents,
} from '@/services/campus';
import type { EventStatus } from '@/types';

export function AdminEventPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data, isLoading, isError, error, refetch } = useAdminEventOverview(eventId);
  useDocumentTitle(data ? `Command Center · ${data.event.title}` : 'Event Command Center');

  const [minTeamSize, setMinTeamSize] = useState<string>('');
  const [maxTeamSize, setMaxTeamSize] = useState<string>('');
  const [rosterInput, setRosterInput] = useState('');
  const [notice, setNotice] = useTransientNotice<string>();
  const [saving, setSaving] = useState(false);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [provisionedNotice, setProvisionedNotice] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmCleanBoard, setConfirmCleanBoard] = useState(false);

  if (isLoading) {
    return <LoadingState label="Loading Event Command Center..." />;
  }

  if (isError || !data || !eventId) {
    return (
      <ErrorState
        title="Command Center Unavailable"
        message={error instanceof Error ? error.message : 'Unable to load event overview.'}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  const evt = data.event;
  const effectiveMin = minTeamSize || String(evt.minTeamSize);
  const effectiveMax = maxTeamSize || String(evt.maxTeamSize);

  const refresh = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ['admin-event-overview'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-manageable-events'] });
    await refetch();
  };

  const handleUpdatePolicy = async (
    patch: Record<string, unknown>,
    label: string,
    actionKey?: string,
  ): Promise<void> => {
    setSaving(true);
    setPendingAction(actionKey ?? label);
    setConfirmClose(false);
    setNotice(null);
    try {
      await adminCreateOrUpdateEvent({ eventId, eventData: patch });
      setNotice(label);
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSaving(false);
      setPendingAction(null);
    }
  };

  const handleDeleteEvent = async (): Promise<void> => {
    setSaving(true);
    setPendingAction('delete-event');
    setNotice(null);
    try {
      await adminDeleteEvent(eventId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-manageable-events'] }),
        queryClient.invalidateQueries({ queryKey: ['public-events'] }),
      ]);
      queueRouteToast('admin-dashboard', `Deleted event "${evt.title}" cleanly.`);
      void navigate(APP_ROUTES.adminRoot, { replace: true });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to delete event.');
      setSaving(false);
      setPendingAction(null);
      setConfirmDelete(false);
    }
  };

  const handleSaveTeamSizes = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    await handleUpdatePolicy(
      {
        minTeamSize: Number(effectiveMin) || 4,
        maxTeamSize: Number(effectiveMax) || 5,
      },
      `Updated team size bounds to ${effectiveMin}–${effectiveMax} students.`,
      'limits',
    );
  };

  const handleProvisionRoster = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setSaving(true);
    setPendingAction('provision');
    setNotice(null);
    try {
      const list = rosterInput
        .split(/[\s,;]+/)
        .map((x) => x.trim())
        .filter(Boolean);
      const res = await adminProvisionCampusStudents(list);
      setRosterInput('');
      setProvisionedNotice(true);
      setNotice(
        `Roster processed: created ${String(res.createdCount)}, existing skipped ${String(res.skippedCount)}${
          res.invalidEmails.length > 0
            ? `, non-@sritcbe.ac.in ignored (${res.invalidEmails.join(', ')})`
            : ''
        }. Starter password: test@123 (bcrypt hashed).`,
      );
      await refresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Roster provisioning failed.');
    } finally {
      setSaving(false);
      setPendingAction(null);
    }
  };

  const nextTransitions: Array<EventStatus> =
    evt.status === 'draft'
      ? ['published', 'live']
      : evt.status === 'published'
        ? ['live', 'closed']
        : evt.status === 'live'
          ? ['paused', 'closed']
          : evt.status === 'paused'
            ? ['live', 'closed']
            : evt.status === 'closed'
              ? ['live', 'paused', 'published']
              : [];

  return (
    <section aria-labelledby="command-center-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={evt.status === 'live' ? 'success' : 'info'}>
              {evt.status.toUpperCase()}
            </StatusBadge>
            <StatusBadge tone={evt.peerVotingOpen ? 'success' : 'neutral'}>
              Peer Voting: {evt.peerVotingOpen ? 'OPEN' : 'AUTO ON SUBMIT / CLOSE'}
            </StatusBadge>
          </div>
          <h1
            id="command-center-heading"
            className="mt-1 text-3xl font-normal tracking-tight text-ink-50"
          >
            {evt.title} · Command Center
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to={`/events/${evt.slug}/leaderboard`}
            className="inline-flex h-9 items-center rounded border border-surface-700 bg-surface-900 px-3 text-xs font-medium text-ink-50"
          >
            Dual Leaderboard
          </Link>
          <Link
            to={`/admin/events/${eventId}/builder`}
            className="inline-flex h-9 items-center rounded bg-brand-500 px-3.5 text-xs font-medium text-surface-900"
          >
            Open Builder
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

      {notice ? (
        <TransientToast
          message={notice}
          onDismiss={() => {
            setNotice(null);
          }}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4 p-6">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-brand-500" aria-hidden="true" />
            <h2 className="text-lg font-medium text-ink-50">Event State &amp; Peer Voting</h2>
          </div>

          <div className="flex flex-wrap gap-2">
            {nextTransitions.map((nextSt) => {
              const isCloseBtn = nextSt === 'closed';
              return (
                <Button
                  key={nextSt}
                  type="button"
                  size="sm"
                  variant={
                    isCloseBtn && confirmClose
                      ? 'danger'
                      : nextSt === 'live'
                        ? 'primary'
                        : 'secondary'
                  }
                  disabled={saving}
                  onClick={() => {
                    if (isCloseBtn && !confirmClose) {
                      setConfirmClose(true);
                      return;
                    }
                    void handleUpdatePolicy(
                      { status: nextSt },
                      nextSt === 'live' && evt.status === 'closed'
                        ? 'Event reopened and is LIVE again! All prior teams, challenges, and scores are intact.'
                        : `Event status transitioned to ${nextSt.toUpperCase()}.`,
                      `status-${nextSt}`,
                    );
                  }}
                >
                  {pendingAction === `status-${nextSt}`
                    ? 'Updating...'
                    : isCloseBtn
                      ? confirmClose
                        ? 'Confirm Close Event?'
                        : 'Close Event'
                      : nextSt === 'live' && evt.status === 'closed'
                        ? 'Reopen & Go Live'
                        : nextSt === 'live'
                          ? 'Go Live Now'
                          : `Set Status: ${nextSt.toUpperCase()}`}
                </Button>
              );
            })}

            {confirmClose ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={saving}
                onClick={() => {
                  setConfirmClose(false);
                }}
              >
                Cancel Close
              </Button>
            ) : null}

            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={saving}
              onClick={() => {
                void handleUpdatePolicy(
                  { peerVotingOpen: !evt.peerVotingOpen },
                  evt.peerVotingOpen
                    ? 'Closed manual override for peer voting.'
                    : 'Opened end-of-event Peer Voting for all teams!',
                );
              }}
            >
              <Vote className="h-3.5 w-3.5" aria-hidden="true" />
              {evt.peerVotingOpen ? 'Close Early Peer Voting' : 'Open Peer Voting Now'}
            </Button>

            {confirmDelete ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  disabled={saving}
                  onClick={() => {
                    void handleDeleteEvent();
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {pendingAction === 'delete-event' ? 'Deleting...' : 'Confirm Delete Event?'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => {
                    setConfirmDelete(false);
                  }}
                >
                  Cancel Delete
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="danger"
                disabled={saving}
                onClick={() => {
                  setConfirmDelete(true);
                  setConfirmClose(false);
                  setConfirmCleanBoard(false);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete Event
              </Button>
            )}

            {confirmCleanBoard ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  disabled={saving}
                  onClick={() => {
                    void (async () => {
                      setSaving(true);
                      setPendingAction('clean-leaderboard');
                      setConfirmCleanBoard(false);
                      try {
                        const res = await adminCleanupLeaderboard(eventId);
                        setNotice(
                          `Cleaned leaderboard cleanly (${String(res.clearedScoreEventsCount)} score logs cleared).`,
                        );
                        await queryClient.invalidateQueries({ queryKey: ['event-leaderboard'] });
                        await queryClient.invalidateQueries({ queryKey: ['admin-scoring-ledger'] });
                        await refresh();
                      } catch (err) {
                        setNotice(
                          err instanceof Error ? err.message : 'Unable to clean leaderboard.',
                        );
                      } finally {
                        setSaving(false);
                        setPendingAction(null);
                      }
                    })();
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  {pendingAction === 'clean-leaderboard'
                    ? 'Cleaning...'
                    : 'Confirm Clean Leaderboard?'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => {
                    setConfirmCleanBoard(false);
                  }}
                >
                  Cancel Reset
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={saving}
                onClick={() => {
                  setConfirmCleanBoard(true);
                  setConfirmClose(false);
                  setConfirmDelete(false);
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Clean Leaderboard
              </Button>
            )}
          </div>

          <form
            onSubmit={(e) => {
              void handleSaveTeamSizes(e);
            }}
            className="grid gap-3 border-t border-surface-800 pt-4 sm:grid-cols-3"
          >
            <div>
              <label htmlFor="evt-min-size" className="block text-xs text-ink-300">
                Min Members (Default 4)
              </label>
              <input
                id="evt-min-size"
                type="number"
                min={1}
                max={20}
                value={effectiveMin}
                onChange={(e) => {
                  setMinTeamSize(e.target.value);
                }}
                className="mt-1 w-full rounded border border-surface-700 bg-surface-900 px-3 py-1.5 font-mono text-xs text-ink-50"
              />
            </div>
            <div>
              <label htmlFor="evt-max-size" className="block text-xs text-ink-300">
                Max Members (Default 5)
              </label>
              <input
                id="evt-max-size"
                type="number"
                min={1}
                max={20}
                value={effectiveMax}
                onChange={(e) => {
                  setMaxTeamSize(e.target.value);
                }}
                className="mt-1 w-full rounded border border-surface-700 bg-surface-900 px-3 py-1.5 font-mono text-xs text-ink-50"
              />
            </div>
            <div className="flex items-end">
              <Button
                type="submit"
                size="sm"
                variant={
                  Number(effectiveMin) === evt.minTeamSize &&
                  Number(effectiveMax) === evt.maxTeamSize
                    ? 'secondary'
                    : 'primary'
                }
                disabled={
                  saving ||
                  (Number(effectiveMin) === evt.minTeamSize &&
                    Number(effectiveMax) === evt.maxTeamSize)
                }
                className="w-full"
              >
                {pendingAction === 'limits'
                  ? 'Saving Limits...'
                  : Number(effectiveMin) === evt.minTeamSize &&
                      Number(effectiveMax) === evt.maxTeamSize
                    ? 'Limits Saved'
                    : 'Save Team Limits'}
              </Button>
            </div>
          </form>
        </Card>

        <Card className="space-y-4 p-6">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-accent-500" aria-hidden="true" />
            <h2 className="text-lg font-medium text-ink-50">
              Bulk Provision @sritcbe.ac.in Students (test@123)
            </h2>
          </div>
          <p className="text-xs text-ink-400">
            Paste campus student emails separated by commas, spaces, or newlines. Students are
            provisioned with bcrypt-hashed password <code className="font-mono">test@123</code>.
          </p>
          <form
            onSubmit={(e) => {
              void handleProvisionRoster(e);
            }}
            className="space-y-3"
          >
            <textarea
              rows={3}
              value={rosterInput}
              onChange={(e) => {
                setRosterInput(e.target.value);
                setProvisionedNotice(false);
              }}
              placeholder="ravi.22cse@sritcbe.ac.in, ananya.22cse@sritcbe.ac.in, ..."
              className="w-full rounded border border-surface-700 bg-surface-900 p-3 font-mono text-xs text-ink-50"
            />
            <Button
              type="submit"
              size="sm"
              variant={provisionedNotice && rosterInput.trim() === '' ? 'secondary' : 'primary'}
              disabled={saving || rosterInput.trim() === ''}
            >
              {pendingAction === 'provision'
                ? 'Provisioning...'
                : provisionedNotice && rosterInput.trim() === ''
                  ? 'Provisioned Successfully'
                  : 'Provision Campus Accounts'}
            </Button>
          </form>
        </Card>
      </div>

      <Card className="space-y-4 p-6">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-brand-500" aria-hidden="true" />
          <h2 className="text-lg font-medium text-ink-50">
            Enrolled Event Teams ({data.teams.length})
          </h2>
        </div>

        {data.teams.length === 0 ? (
          <p className="text-xs text-ink-400">No teams created for this event yet.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.teams.map((t) => (
              <div
                key={t.teamId}
                className="rounded-lg border border-surface-800 bg-surface-950/60 p-4 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink-50">{t.teamName}</span>
                  <StatusBadge
                    tone={
                      t.memberCount >= evt.minTeamSize && t.memberCount <= evt.maxTeamSize
                        ? 'success'
                        : 'warning'
                    }
                  >
                    {t.memberCount}/{evt.maxTeamSize} members
                  </StatusBadge>
                </div>
                <p className="mt-2 font-mono text-brand-500">
                  Team Score: {t.effectiveScore.toFixed(2)} pts
                </p>
                <p className="mt-0.5 text-[11px] text-ink-400">
                  Peer votes cast: {t.votesCastCount} ·{' '}
                  {t.completedAt ? 'Completed' : 'In Progress'}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}
