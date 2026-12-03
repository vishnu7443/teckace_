import { ArrowLeft, Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { TransientToast } from '@/components/feedback/TransientToast';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import { useAuth } from '@/features/auth';
import { TeamEnrollmentPanel } from '@/features/team/components/TeamEnrollmentPanel';
import { setSelectedStudentEventId } from '@/features/team/selectedEventStore';
import { useDocumentTitle, usePublicEvents, useTeamInviteInfo, useTransientNotice } from '@/hooks';

export function TeamJoinPage() {
  const { eventSlug } = useParams<{ eventSlug: string }>();
  useDocumentTitle('Team Lobby');

  const { status, user } = useAuth();
  const publicEventsQuery = usePublicEvents(status === 'authenticated');

  const currentEvent = (publicEventsQuery.data ?? []).find((evt) => evt.slug === eventSlug) ?? null;
  const inviteInfoQuery = useTeamInviteInfo(currentEvent?.myTeamId ? currentEvent.id : undefined);

  const [joinNotice, setJoinNotice] = useTransientNotice<string>();
  const [createdCode, setCreatedCode] = useState<{
    eventId: string;
    teamName: string;
    joinCode: string;
    minTeamSize: number;
    maxTeamSize: number;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const handleCopyShareCode = async (code: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => {
        setCopiedCode(false);
      }, 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  };

  const activeShareCode =
    createdCode?.joinCode ??
    (inviteInfoQuery.data?.isCaptain ? (inviteInfoQuery.data.shareJoinCode ?? null) : null);
  const activeTeamName = createdCode?.teamName ?? currentEvent?.myTeamName ?? null;
  const targetEventId = createdCode?.eventId ?? currentEvent?.id;
  const dashboardHref = targetEventId
    ? `${APP_ROUTES.teamDashboard}?eventId=${targetEventId}`
    : APP_ROUTES.teamDashboard;

  return (
    <section aria-labelledby="team-lobby-heading" className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <StatusBadge tone="info">Event Team Formation</StatusBadge>
            {eventSlug ? (
              <span className="font-mono text-xs text-ink-400">eventSlug={eventSlug}</span>
            ) : null}
          </div>
          <h1 id="team-lobby-heading" className="text-3xl font-normal tracking-tight text-ink-50">
            Team Lobby
          </h1>
        </div>
        <div className="flex gap-2">
          <Link
            to={APP_ROUTES.eventsDirectory}
            className="inline-flex h-9 items-center gap-1 rounded border border-surface-700 bg-surface-900 px-3 text-xs font-medium text-ink-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            All Events
          </Link>
          <Link
            to={dashboardHref}
            className="inline-flex h-9 items-center rounded bg-brand-500 px-3.5 text-xs font-medium text-surface-900"
          >
            Team Dashboard
          </Link>
        </div>
      </div>

      {status !== 'authenticated' ? (
        <Card className="space-y-4 p-6">
          <p className="text-sm text-ink-200">
            Sign in with your <code className="font-mono">@sritcbe.ac.in</code> account (`test@123`
            for first-time campus accounts) to enter a Team Code or create a team as Team Leader.
          </p>
          <Link
            to={APP_ROUTES.teamLogin}
            className="inline-flex h-9 items-center rounded bg-brand-500 px-4 text-xs font-medium text-surface-900"
          >
            Student Sign In
          </Link>
        </Card>
      ) : (
        <div className="space-y-4">
          {activeShareCode && activeTeamName ? (
            <Card className="space-y-3 border-status-success/40 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-ink-50">
                  Team Leader Code — <span className="text-brand-500">{activeTeamName}</span>
                </p>
                <StatusBadge tone="success">Captain Only · Saved Persistently</StatusBadge>
              </div>
              <p className="text-xs text-ink-300">
                Share this code with your teammates so they can join directly from their screen:
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <div className="rounded border border-brand-500/40 bg-surface-950 px-4 py-2 font-mono text-xl font-semibold tracking-widest text-brand-500">
                  {activeShareCode}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void handleCopyShareCode(activeShareCode);
                  }}
                >
                  {copiedCode ? (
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
            </Card>
          ) : null}

          {joinNotice ? (
            <TransientToast
              message={joinNotice}
              tone="success"
              onDismiss={() => {
                setJoinNotice(null);
              }}
            />
          ) : null}

          {currentEvent?.myTeamId || createdCode ? (
            <Card className="space-y-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-medium text-ink-50">
                  You are active in {activeTeamName ?? 'your team'}
                </h2>
                {inviteInfoQuery.data?.authorized ? (
                  <StatusBadge tone="info">
                    {String(
                      inviteInfoQuery.data.memberCount ?? inviteInfoQuery.data.members.length,
                    )}
                    /{String(inviteInfoQuery.data.maxTeamSize ?? 5)} members
                  </StatusBadge>
                ) : null}
              </div>
              {inviteInfoQuery.data?.members && inviteInfoQuery.data.members.length > 0 ? (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {inviteInfoQuery.data.members.map((m) => (
                    <li
                      key={m.userId}
                      className="flex items-center justify-between rounded border border-surface-800 bg-surface-950/60 px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-ink-100">{m.displayName}</span>
                      <StatusBadge tone={m.memberRole === 'captain' ? 'success' : 'neutral'}>
                        {m.memberRole === 'captain' ? 'Team Leader' : 'Member'}
                      </StatusBadge>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div>
                <Link
                  to={dashboardHref}
                  className="inline-flex h-9 items-center rounded bg-brand-500 px-4 text-xs font-medium text-surface-900"
                >
                  Open Team Dashboard →
                </Link>
              </div>
            </Card>
          ) : (
            <Card className="p-6">
              <TeamEnrollmentPanel
                headingLevel={2}
                title="Enter Team Join Code"
                subtitle="Enter the shareable code given by your Team Leader to join their team directly, or create a new team if you are leading."
                openEvents={publicEventsQuery.data ?? []}
                openEventsLoading={publicEventsQuery.isLoading}
                fixedEventSlug={eventSlug}
                fixedEventId={currentEvent?.id ?? null}
                onJoined={async (res) => {
                  setJoinNotice(
                    `Joined ${res.teamName} cleanly (${String(res.memberCount)}/${String(res.maxTeamSize)} members)!`,
                  );
                  setSelectedStudentEventId(res.eventId, user?.id);
                  await publicEventsQuery.refetch();
                }}
                onCreated={async (res) => {
                  setCreatedCode({
                    eventId: res.eventId,
                    teamName: res.teamName,
                    joinCode: res.joinCode,
                    minTeamSize: res.minTeamSize,
                    maxTeamSize: res.maxTeamSize,
                  });
                  setSelectedStudentEventId(res.eventId, user?.id);
                  await publicEventsQuery.refetch();
                }}
              />
            </Card>
          )}
        </div>
      )}
    </section>
  );
}
