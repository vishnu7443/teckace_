import { ArrowLeft, Award, CheckCircle2, Lock, Star, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { TransientToast } from '@/components/feedback/TransientToast';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import { useAuth } from '@/features/auth';
import { useSelectedStudentEventId } from '@/features/team/selectedEventStore';
import {
  useCompleteTeamEventMutation,
  useDocumentTitle,
  useSubmitPeerVotesMutation,
  useTeamVotingState,
  useTransientNotice,
} from '@/hooks';

export function TeamPeerVotingPage() {
  useDocumentTitle('Team Peer Voting');
  const { user } = useAuth();
  const selectedEventId = useSelectedStudentEventId(user?.id);
  const { data, isLoading, isError, error, refetch } = useTeamVotingState(selectedEventId);
  const submitVotesMutation = useSubmitPeerVotesMutation();
  const completeMutation = useCompleteTeamEventMutation();

  const [ratingsMap, setRatingsMap] = useState<Record<string, number>>({});
  const [commentsMap, setCommentsMap] = useState<Record<string, string>>({});
  const [submittedSnapshot, setSubmittedSnapshot] = useState<Record<
    string,
    { rating: number; comment: string }
  > | null>(null);
  const [notice, setNotice] = useTransientNotice<{ tone: 'success' | 'danger'; text: string }>();

  if (isLoading) {
    return (
      <LoadingState
        label="Loading team peer voting..."
        detail="Fetching ordered teammate roster and peer contribution scores."
      />
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="Unable to load Peer Voting"
        message={error instanceof Error ? error.message : 'Unexpected backend error.'}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  if (!data?.authorized || !data.event || !data.team) {
    return (
      <Card className="mx-auto max-w-2xl space-y-4 p-6">
        <StatusBadge tone="warning">Team Membership Needed</StatusBadge>
        <h1 className="text-2xl font-normal text-ink-50">Team Peer Voting</h1>
        <p className="text-sm text-ink-400">
          {data?.reason ?? 'Join or create an active event team before casting peer votes.'}
        </p>
        <div className="flex gap-2">
          <Link
            to={APP_ROUTES.eventsDirectory}
            className="inline-flex h-9 items-center rounded bg-brand-500 px-4 text-xs font-medium text-surface-900"
          >
            Browse Events
          </Link>
          <Link
            to={APP_ROUTES.teamDashboard}
            className="inline-flex h-9 items-center rounded border border-surface-700 bg-surface-900 px-3.5 text-xs font-medium text-ink-50"
          >
            Dashboard
          </Link>
        </div>
      </Card>
    );
  }

  const eventInfo = data.event;
  const teamInfo = data.team;
  const peers = data.members.filter((m) => !m.isSelf);
  const unlockCompleted = completeMutation.isSuccess || Boolean(data.teamCompleted);

  const allPeersHaveServerVote = peers.length > 0 && peers.every((p) => p.myVoteRating !== null);
  const hasSavedVotes = allPeersHaveServerVote || submittedSnapshot !== null;
  const matchesSavedVotes =
    hasSavedVotes &&
    peers.length > 0 &&
    peers.every((p) => {
      const savedRating = submittedSnapshot?.[p.userId]?.rating ?? p.myVoteRating;
      const savedComment = submittedSnapshot?.[p.userId]?.comment ?? p.myVoteComment;
      const currentRating = ratingsMap[p.userId] ?? savedRating ?? 5;
      const currentComment = commentsMap[p.userId] ?? savedComment;
      return currentRating === savedRating && currentComment === savedComment;
    });

  const handleCompleteUnlock = async (): Promise<void> => {
    setNotice(null);
    try {
      await completeMutation.mutateAsync(eventInfo.id);
      await refetch();
      setNotice({
        tone: 'success',
        text: 'Team event completion recorded. Peer voting is now open for all teammates!',
      });
    } catch (err) {
      setNotice({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Unable to unlock voting.',
      });
    }
  };

  const handleSubmitVotes = async (): Promise<void> => {
    setNotice(null);
    if (peers.length === 0) {
      setNotice({
        tone: 'danger',
        text: 'Invite teammates (4 to 5 members recommended) before peer voting can be scored.',
      });
      return;
    }

    const nextSnapshot: Record<string, { rating: number; comment: string }> = {};
    const payload = peers.map((p) => {
      const rating = ratingsMap[p.userId] ?? p.myVoteRating ?? 5;
      const comment = commentsMap[p.userId] ?? p.myVoteComment;
      nextSnapshot[p.userId] = { rating, comment };
      return {
        recipientUserId: p.userId,
        rating,
        comment,
      };
    });

    try {
      await submitVotesMutation.mutateAsync({
        eventId: eventInfo.id,
        votes: payload,
      });
      setSubmittedSnapshot(nextSnapshot);
      setRatingsMap({});
      setCommentsMap({});
      await refetch();
      setNotice({
        tone: 'success',
        text: 'Peer votes recorded cleanly! Individual scores have been recalculated and saved to every teammate profile.',
      });
    } catch (err) {
      setNotice({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Failed to submit peer votes.',
      });
    }
  };

  return (
    <section aria-labelledby="peer-voting-heading" className="mx-auto max-w-2xl space-y-6 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={APP_ROUTES.teamDashboard}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-500 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Team Dashboard
        </Link>
        <Link
          to={APP_ROUTES.teamProfile}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-200 hover:text-brand-500"
        >
          View Individual Profile Score →
        </Link>
      </div>

      <Card className="studio-hero-wash space-y-4 border border-surface-800 p-6 text-center">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <StatusBadge tone="info">{teamInfo.name}</StatusBadge>
          <StatusBadge tone={data.votingOpen ? 'success' : 'warning'}>
            {data.votingOpen ? 'Peer Voting Open' : 'Locked Until Completion'}
          </StatusBadge>
        </div>

        <h1 id="peer-voting-heading" className="text-3xl font-normal tracking-tight text-ink-50">
          Order-Wise Team Contribution Voting
        </h1>

        <p className="mx-auto max-w-xl text-xs leading-relaxed text-ink-200">
          Rate each teammate in order from 1 to 5 stars based on participation in{' '}
          <strong>{eventInfo.title}</strong>. Your Team Score ({teamInfo.effectiveScore.toFixed(2)}{' '}
          pts) × Peer Multiplier automatically calculates and stores each student’s Individual Score
          on their campus profile.
        </p>

        <div className="inline-flex items-center gap-3 rounded-lg border border-surface-800 bg-surface-900/90 px-4 py-2 font-mono text-xs">
          <span className="text-ink-400">Overall Team Score:</span>
          <span className="text-base font-medium text-brand-500">
            {teamInfo.effectiveScore.toFixed(2)} pts
          </span>
        </div>
      </Card>

      {notice ? (
        <TransientToast
          message={notice.text}
          tone={notice.tone}
          onDismiss={() => {
            setNotice(null);
          }}
        />
      ) : null}

      {!data.votingOpen ? (
        <Card className="space-y-4 border-status-warning/35 p-6 text-center">
          <Lock className="mx-auto h-7 w-7 text-status-warning" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-lg font-medium text-ink-50">Peer Voting Not Unlocked Yet</h2>
            <p className="text-xs text-ink-400">
              Peer voting opens automatically once your team submits event work, clicks Complete
              Event below, or organizers open end-of-event voting.
            </p>
          </div>
          <Button
            type="button"
            variant={unlockCompleted ? 'secondary' : 'primary'}
            disabled={completeMutation.isPending || unlockCompleted}
            onClick={() => {
              void handleCompleteUnlock();
            }}
          >
            {completeMutation.isPending
              ? 'Unlocking...'
              : unlockCompleted
                ? 'Completed & Unlocked'
                : 'Mark Team Completed & Unlock Peer Voting'}
          </Button>
        </Card>
      ) : null}

      <Card className="space-y-4 p-6">
        <div className="flex items-center justify-between gap-2 border-b border-surface-800 pb-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-brand-500" aria-hidden="true" />
            <h2 className="text-base font-medium text-ink-50">
              Team Roster Order ({data.members.length} Member{data.members.length === 1 ? '' : 's'})
            </h2>
          </div>
          <span className="font-mono text-xs text-ink-400">
            Event size target: {eventInfo.minTeamSize}–{eventInfo.maxTeamSize}
          </span>
        </div>

        <div className="space-y-3">
          {data.members.map((member) => {
            const activeRating = ratingsMap[member.userId] ?? member.myVoteRating ?? 5;
            const activeComment = commentsMap[member.userId] ?? member.myVoteComment;

            return (
              <div
                key={member.userId}
                className={`space-y-3 rounded-xl border p-4 ${
                  member.isSelf
                    ? 'border-surface-800 bg-surface-950/60'
                    : 'border-surface-700 bg-surface-900'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-500/15 font-mono text-xs font-semibold text-brand-500">
                      #{member.orderIndex}
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-medium text-ink-50">
                          {member.displayName}
                        </span>
                        <StatusBadge tone="neutral">{member.memberRole}</StatusBadge>
                        {member.isSelf ? <StatusBadge tone="info">You</StatusBadge> : null}
                      </div>
                      <p className="font-mono text-[11px] text-ink-400">
                        {member.email ?? member.rollNumber ?? 'Campus Member'}
                      </p>
                    </div>
                  </div>

                  <div className="text-right font-mono text-xs">
                    <div className="flex items-center justify-end gap-1 font-medium text-brand-500">
                      <Award className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{member.individualScore.toFixed(2)} pts</span>
                    </div>
                    <p className="text-[11px] text-ink-400">
                      Avg {member.peerRatingAvg.toFixed(2)}★ · ×{member.peerMultiplier.toFixed(2)} (
                      {member.votesReceivedCount} vote{member.votesReceivedCount === 1 ? '' : 's'})
                    </p>
                  </div>
                </div>

                {member.isSelf ? (
                  <p className="rounded bg-surface-900 px-3 py-2 text-[11px] text-ink-400">
                    Self-voting is excluded. Teammates rate your contribution in order above.
                  </p>
                ) : (
                  <div className="space-y-2 border-t border-surface-800 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-ink-200">
                        Your Peer Rating for #{member.orderIndex}:
                      </span>
                      <div
                        className="flex items-center gap-1"
                        role="group"
                        aria-label={`Rate ${member.displayName}`}
                      >
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            disabled={!data.votingOpen || submitVotesMutation.isPending}
                            onClick={() => {
                              setRatingsMap({ ...ratingsMap, [member.userId]: star });
                            }}
                            className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded border text-xs font-mono transition-colors ${
                              activeRating >= star
                                ? 'border-brand-500 bg-brand-500 text-surface-900'
                                : 'border-surface-700 bg-surface-950 text-ink-400 hover:border-surface-600'
                            }`}
                            aria-label={`${String(star)} star${star === 1 ? '' : 's'} for ${member.displayName}`}
                          >
                            <Star className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ))}
                        <span className="ml-1.5 font-mono text-xs text-ink-200">
                          {activeRating}/5
                        </span>
                      </div>
                    </div>

                    <input
                      type="text"
                      placeholder={`Optional contribution note for ${member.displayName}`}
                      disabled={!data.votingOpen || submitVotesMutation.isPending}
                      value={activeComment}
                      onChange={(e) => {
                        setCommentsMap({ ...commentsMap, [member.userId]: e.target.value });
                      }}
                      className="w-full rounded border border-surface-700 bg-surface-950 px-3 py-1.5 text-xs text-ink-50 placeholder:text-ink-500"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {data.votingOpen && peers.length > 0 ? (
          <div className="flex flex-col items-center gap-2 border-t border-surface-800 pt-4">
            <Button
              type="button"
              variant={matchesSavedVotes ? 'secondary' : 'primary'}
              disabled={submitVotesMutation.isPending || matchesSavedVotes}
              onClick={() => {
                void handleSubmitVotes();
              }}
            >
              <CheckCircle2
                className={`h-4 w-4 ${matchesSavedVotes ? 'text-status-success' : ''}`}
                aria-hidden="true"
              />
              {submitVotesMutation.isPending
                ? 'Calculating Profile Scores...'
                : matchesSavedVotes
                  ? 'Peer Votes Submitted & Saved'
                  : hasSavedVotes
                    ? 'Update Peer Votes & Recalculate Scores'
                    : 'Submit Peer Votes & Save Individual Scores'}
            </Button>
            {matchesSavedVotes ? (
              <p className="text-[11px] text-ink-400">
                Votes locked as saved in database. Change any star rating or note above to enable an
                update.
              </p>
            ) : null}
          </div>
        ) : null}
      </Card>
    </section>
  );
}
