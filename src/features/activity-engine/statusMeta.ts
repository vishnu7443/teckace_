import type { BadgeTone } from '@/components/feedback/StatusBadge';
import type { ActivitySubmissionStatus } from '@/types/domain';

const STATUS_BADGE_MAP: Record<ActivitySubmissionStatus, { label: string; tone: BadgeTone }> = {
  not_started: { label: 'Not started', tone: 'neutral' },
  in_progress: { label: 'In progress (Draft)', tone: 'info' },
  submitted: { label: 'Submitted', tone: 'info' },
  under_review: { label: 'Under review', tone: 'warning' },
  evaluated: { label: 'Evaluated', tone: 'success' },
  accepted: { label: 'Accepted', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
  revision_requested: { label: 'Revision requested', tone: 'warning' },
};

export function getActivityStatusMeta(status: ActivitySubmissionStatus): {
  label: string;
  tone: BadgeTone;
} {
  return STATUS_BADGE_MAP[status];
}
