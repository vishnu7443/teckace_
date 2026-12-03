import { RefreshCw, Trophy, UserCheck, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import { useDocumentTitle, useEventLeaderboard } from '@/hooks';
import { cn } from '@/utils';

export function LeaderboardPage() {
  const { eventSlug } = useParams<{ eventSlug: string }>();
  const { data, isLoading, isError, error, refetch } = useEventLeaderboard(eventSlug);
  const [boardTab, setBoardTab] = useState<'teamwise' | 'individual'>('teamwise');

  useDocumentTitle(data?.event ? `Leaderboard · ${data.event.title}` : 'Event Leaderboard');

  return (
    <section aria-labelledby="event-leaderboard-heading" className="space-y-6">
      <div className="studio-hero-wash flex flex-wrap items-center justify-between gap-4 rounded-xl border border-surface-800 p-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="info">Dual Standings Dashboard</StatusBadge>
            {eventSlug ? (
              <span className="font-mono text-xs text-ink-400">eventSlug={eventSlug}</span>
            ) : null}
          </div>
          <h1
            id="event-leaderboard-heading"
            className="text-3xl font-normal tracking-tight text-ink-50"
          >
            Event Leaderboard
          </h1>
          <p className="text-xs text-ink-300">
            {data?.event?.title ?? 'Competition Standings'} — Live rankings by both overall Team
            Score and Peer-Voted Individual Score.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              void refetch();
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          <Link
            to={APP_ROUTES.eventsDirectory}
            className="inline-flex h-9 items-center rounded border border-surface-700 bg-surface-900 px-3 text-xs font-medium text-ink-50"
          >
            All Events
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setBoardTab('teamwise');
          }}
          className={cn(
            'inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium transition-colors',
            boardTab === 'teamwise'
              ? 'bg-brand-500 text-surface-900'
              : 'border border-surface-700 bg-surface-900 text-ink-100 hover:bg-surface-850',
          )}
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          Teamwise Dashboard ({data?.teamStandings.length ?? 0})
        </button>

        <button
          type="button"
          onClick={() => {
            setBoardTab('individual');
          }}
          className={cn(
            'inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium transition-colors',
            boardTab === 'individual'
              ? 'bg-brand-500 text-surface-900'
              : 'border border-surface-700 bg-surface-900 text-ink-100 hover:bg-surface-850',
          )}
        >
          <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Individual-Wise Dashboard ({data?.individualStandings.length ?? 0})
        </button>
      </div>

      {isLoading ? (
        <LoadingState label="Loading live standings..." />
      ) : isError ? (
        <Card className="p-6 text-xs text-ink-400">
          {error instanceof Error ? error.message : 'Unable to fetch leaderboard standings.'}
        </Card>
      ) : !data?.authorized ? (
        <Card className="space-y-3 p-6">
          <StatusBadge tone="warning">Access Notice</StatusBadge>
          <p className="text-sm text-ink-300">
            {data?.reason ?? 'Sign in or wait for organizers to publish event standings.'}
          </p>
        </Card>
      ) : boardTab === 'teamwise' ? (
        <Card className="overflow-x-auto p-6">
          <div className="mb-4 flex items-center gap-2">
            <Trophy className="h-4 w-4 text-brand-500" aria-hidden="true" />
            <h2 className="text-lg font-medium text-ink-50">Teamwise Standings</h2>
          </div>

          {data.teamStandings.length === 0 ? (
            <p className="text-xs text-ink-400">No teams registered yet for this event.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-surface-800 text-ink-400">
                  <th className="py-2.5 pr-4">Rank</th>
                  <th className="py-2.5 pr-4">Team</th>
                  <th className="py-2.5 pr-4">Members</th>
                  <th className="py-2.5 pr-4">Solved</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Team Score</th>
                </tr>
              </thead>
              <tbody>
                {data.teamStandings.map((row) => (
                  <tr key={row.teamId} className="border-b border-surface-800/60">
                    <td className="py-2.5 pr-4 font-mono font-semibold text-brand-500">
                      #{row.rank}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-ink-50">{row.teamName}</td>
                    <td className="py-2.5 pr-4 font-mono text-ink-300">{row.memberCount}</td>
                    <td className="py-2.5 pr-4 font-mono text-ink-300">{row.solvedCount}</td>
                    <td className="py-2.5 pr-4">
                      <StatusBadge tone={row.completedAt ? 'success' : 'neutral'}>
                        {row.completedAt ? 'Completed' : row.teamStatus}
                      </StatusBadge>
                    </td>
                    <td className="py-2.5 text-right font-mono text-sm font-medium text-ink-50">
                      {row.effectiveScore.toFixed(2)} pts
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      ) : (
        <Card className="overflow-x-auto p-6">
          <div className="mb-4 flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-brand-500" aria-hidden="true" />
            <h2 className="text-lg font-medium text-ink-50">
              Individual-Wise Standings (Peer-Weighted Scores)
            </h2>
          </div>

          {data.individualStandings.length === 0 ? (
            <p className="text-xs text-ink-400">No individual participant scores recorded yet.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-surface-800 text-ink-400">
                  <th className="py-2.5 pr-4">Rank</th>
                  <th className="py-2.5 pr-4">Student</th>
                  <th className="py-2.5 pr-4">Campus Email</th>
                  <th className="py-2.5 pr-4">Team</th>
                  <th className="py-2.5 pr-4">Peer Avg</th>
                  <th className="py-2.5 pr-4 text-right">Event Score</th>
                  <th className="py-2.5 text-right">Career Profile</th>
                </tr>
              </thead>
              <tbody>
                {data.individualStandings.map((row) => (
                  <tr key={row.userId} className="border-b border-surface-800/60">
                    <td className="py-2.5 pr-4 font-mono font-semibold text-brand-500">
                      #{row.rank}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-ink-50">{row.displayName}</td>
                    <td className="py-2.5 pr-4 font-mono text-ink-400">
                      {row.email ?? row.rollNumber ?? '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-ink-200">{row.teamName}</td>
                    <td className="py-2.5 pr-4 font-mono text-ink-300">
                      {row.peerRatingAvg.toFixed(2)}★ (×{row.peerMultiplier.toFixed(2)})
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-sm font-medium text-brand-500">
                      {row.individualScore.toFixed(2)} pts
                    </td>
                    <td className="py-2.5 text-right font-mono text-ink-200">
                      {row.careerIndividualScore.toFixed(2)} pts
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
    </section>
  );
}
