import { CheckCircle2, ClipboardCheck, Clock, Lock, Sparkles, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { StatusBadge, type BadgeTone } from '@/components/feedback/StatusBadge';
import { Card } from '@/components/ui/Card';
import { useTeamReviewSummary } from '@/hooks';
import type { TeamReviewAttemptStatus } from '@/types/teamPortal';

const REVIEW_STATUS_META: Record<TeamReviewAttemptStatus, { label: string; tone: BadgeTone }> = {
  correct: { label: 'Correct', tone: 'success' },
  incorrect: { label: 'Incorrect', tone: 'danger' },
  partial: { label: 'Partial Credit', tone: 'info' },
  pending_manual: { label: 'Pending Admin Grading', tone: 'warning' },
  unattempted: { label: 'Not Attempted', tone: 'neutral' },
};

export function ChallengeAnswerReviewPanel({ eventId }: { eventId?: string }) {
  const { data, isLoading } = useTeamReviewSummary(eventId, Boolean(eventId));
  const [filter, setFilter] = useState<'all' | 'correct' | 'incorrect'>('all');

  const items = useMemo(() => data?.items ?? [], [data?.items]);

  const filteredItems = useMemo(() => {
    if (filter === 'correct') {
      return items.filter((item) => item.attemptStatus === 'correct');
    }
    if (filter === 'incorrect') {
      return items.filter((item) => item.attemptStatus === 'incorrect');
    }
    return items;
  }, [items, filter]);

  if (!eventId || isLoading) {
    return null;
  }

  if (!data?.authorized) {
    return null;
  }

  if (!data.reviewUnlocked) {
    return (
      <Card className="space-y-2 border-surface-800 bg-surface-900 p-5">
        <div className="flex items-center gap-2 text-xs font-semibold text-ink-50">
          <Lock className="h-4 w-4 text-ink-400" aria-hidden="true" />
          <span>Answer Review Section Locked During Active Play</span>
        </div>
        <p className="text-xs text-ink-300">
          {data.reason ??
            'Correct and incorrect answer breakdown remains hidden while competing. Complete the event to unlock your full review.'}
        </p>
      </Card>
    );
  }

  if (items.length === 0) {
    return null;
  }

  const summary = data.summary;

  return (
    <Card className="space-y-4 border-surface-800 p-5" aria-labelledby="answer-review-heading">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-800 pb-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-accent-500" aria-hidden="true" />
            <h2 id="answer-review-heading" className="text-base font-semibold text-ink-50">
              Answer Review — Correct &amp; Incorrect Breakdown
            </h2>
          </div>
          {summary ? (
            <p className="text-xs text-ink-400">
              {String(summary.correctCount)} correct · {String(summary.incorrectCount)} incorrect ·
              Total scored {summary.totalEarnedPoints.toFixed(2)} /{' '}
              {summary.totalMaxPoints.toFixed(0)} pts
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${String(items.length)})` },
              {
                id: 'correct',
                label: `Correct (${String(summary?.correctCount ?? items.filter((i) => i.attemptStatus === 'correct').length)})`,
              },
              {
                id: 'incorrect',
                label: `Incorrect (${String(summary?.incorrectCount ?? items.filter((i) => i.attemptStatus === 'incorrect').length)})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
              }}
              className={`rounded-md px-3 py-1 text-xs font-medium transition cursor-pointer ${
                filter === tab.id
                  ? 'bg-brand-500 text-surface-900'
                  : 'border border-surface-800 bg-surface-950 text-ink-200 hover:bg-surface-850'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <p className="rounded-lg border border-surface-800 bg-surface-950/60 p-4 text-center text-xs text-ink-400">
          No challenges match this filter.
        </p>
      ) : (
        <ul className="space-y-3">
          {filteredItems.map((item) => {
            const meta = REVIEW_STATUS_META[item.attemptStatus];
            return (
              <li
                key={item.challengeId}
                className={`space-y-2.5 rounded-xl border p-4 text-xs ${
                  item.attemptStatus === 'correct'
                    ? 'border-status-success/35 bg-status-success/5'
                    : item.attemptStatus === 'incorrect'
                      ? 'border-status-danger/35 bg-status-danger/5'
                      : 'border-surface-800 bg-surface-950/50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-medium text-ink-400">
                      {item.levelCode} · #{String(item.sortOrder)}
                    </span>
                    <span className="text-sm font-semibold text-ink-50">{item.title}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-ink-100 tabular-nums">
                      {item.earnedPoints.toFixed(0)} / {item.maxPoints.toFixed(0)} pts
                    </span>
                    <StatusBadge tone={meta.tone}>
                      {item.attemptStatus === 'correct' ? (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      ) : item.attemptStatus === 'incorrect' ? (
                        <XCircle className="h-3 w-3" aria-hidden="true" />
                      ) : item.attemptStatus === 'partial' ? (
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Clock className="h-3 w-3" aria-hidden="true" />
                      )}
                      {meta.label}
                    </StatusBadge>
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="rounded-lg border border-surface-800 bg-surface-900 px-3 py-2">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-400">
                      Your Submitted Answer
                    </span>
                    <span className="mt-0.5 block break-words font-mono text-ink-50">
                      {item.submittedAnswerSummary ?? 'No submission recorded'}
                    </span>
                  </div>

                  <div className="rounded-lg border border-sage-200 bg-sage-100/50 px-3 py-2">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-400">
                      Correct Answer
                    </span>
                    <span className="mt-0.5 block break-words font-mono text-ink-50">
                      {item.expectedAnswerSummary ?? 'Official key verified server-side'}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
