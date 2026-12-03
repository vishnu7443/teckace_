import { ArrowLeft, ClipboardList, Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { type BadgeTone, StatusBadge } from '@/components/feedback/StatusBadge';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import { useAuth } from '@/features/auth';
import { ChallengeAnswerReviewPanel } from '@/features/team/components/ChallengeAnswerReviewPanel';
import { useSelectedStudentEventId } from '@/features/team/selectedEventStore';
import { useDocumentTitle, useTeamSubmissionsOverview } from '@/hooks';
import type { SubmissionEvalStatus } from '@/types';

const EVAL_STATUS_TONE: Record<SubmissionEvalStatus, BadgeTone> = {
  pending_manual: 'warning',
  correct: 'success',
  partial: 'info',
  incorrect: 'danger',
  invalidated: 'neutral',
};

export function TeamSubmissionsPage() {
  useDocumentTitle('Team Submissions');
  const { user } = useAuth();
  const selectedEventId = useSelectedStudentEventId(user?.id);

  const { data, isLoading, isError, error, refetch } = useTeamSubmissionsOverview(selectedEventId);

  if (isLoading) {
    return (
      <LoadingState
        label="Loading authorized submissions..."
        detail="Verifying team membership via server policy."
      />
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="Unable to load submissions"
        message={error instanceof Error ? error.message : 'Unexpected backend error.'}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  if (!data?.authorized) {
    return (
      <Card className="mx-auto max-w-2xl space-y-4 p-6">
        <StatusBadge tone="warning">Restricted</StatusBadge>
        <h1 className="text-xl font-bold text-ink-50">Submissions Unavailable</h1>
        <p className="text-sm text-ink-400">
          {data?.reason ?? 'Your account is not authorized to view team submissions.'}
        </p>
        <Link
          to={APP_ROUTES.teamDashboard}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-400 hover:text-brand-500"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Team Dashboard
        </Link>
      </Card>
    );
  }

  return (
    <section aria-labelledby="team-submissions-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <StatusBadge tone="info">Team Submission Log</StatusBadge>
          <h1
            id="team-submissions-heading"
            className="text-3xl font-normal tracking-[-0.025em] text-ink-50"
          >
            Team Submissions
          </h1>
          <p className="text-sm text-ink-400">
            Review every answer attempt, verification status, and feedback submitted by your team.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to={APP_ROUTES.teamLevels}
            className="inline-flex h-9 items-center gap-1.5 rounded bg-brand-500 px-4 text-xs font-medium text-surface-900 hover:bg-brand-400"
          >
            Challenge Levels
          </Link>
          <Link
            to={APP_ROUTES.teamDashboard}
            className="inline-flex h-9 items-center gap-1.5 rounded border border-surface-700 bg-surface-900 px-3.5 text-xs font-medium text-ink-50 hover:bg-surface-850"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Dashboard
          </Link>
        </div>
      </div>

      <ChallengeAnswerReviewPanel eventId={data.eventId} />

      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-brand-500" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink-50">Persisted Submission History</h2>
          </div>
          <StatusBadge tone="neutral">{data.submissions.length} Records</StatusBadge>
        </div>

        {data.submissions.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-surface-800 bg-surface-850/70 p-8 text-center">
            <Clock className="h-5 w-5 text-ink-500" aria-hidden="true" />
            <p className="text-sm font-medium text-ink-200">No submissions recorded yet</p>
            <p className="max-w-md text-xs text-ink-400">
              Open your Challenge Levels workspace to submit responses. Submissions are recorded and
              scored abstractly in the background.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-surface-800 text-ink-400">
                <tr>
                  <th className="py-2 pr-4 font-medium">Challenge</th>
                  <th className="py-2 pr-4 font-medium">Attempt</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 pr-4 font-medium">Score</th>
                  <th className="py-2 font-medium">Feedback</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-800/70 text-ink-200">
                {data.submissions.map((sub) => {
                  const revealDetails = data.reviewUnlocked !== false;
                  return (
                    <tr key={sub.id}>
                      <td className="py-2.5 pr-4 font-medium text-ink-50">{sub.challengeTitle}</td>
                      <td className="py-2.5 pr-4 font-mono">#{sub.attemptNumber}</td>
                      <td className="py-2.5 pr-4">
                        <StatusBadge
                          tone={revealDetails ? EVAL_STATUS_TONE[sub.evaluationStatus] : 'info'}
                        >
                          {revealDetails ? sub.evaluationStatus : 'recorded for scoring'}
                        </StatusBadge>
                      </td>
                      <td className="py-2.5 pr-4 font-mono">
                        {revealDetails ? sub.rawScore.toFixed(2) : 'Abstract'}
                      </td>
                      <td className="py-2.5 text-ink-400">
                        {revealDetails ? (sub.feedback ?? '—') : 'Revealed after finishing'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </section>
  );
}
