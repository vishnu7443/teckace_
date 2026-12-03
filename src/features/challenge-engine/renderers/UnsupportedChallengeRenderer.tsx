import { AlertOctagon } from 'lucide-react';

export interface UnsupportedChallengeRendererProps {
  rawTitle: string;
  rawType: string;
  reason: string;
}

export function UnsupportedChallengeRenderer({
  rawTitle,
  rawType,
  reason,
}: UnsupportedChallengeRendererProps) {
  return (
    <div
      role="alert"
      className="space-y-2 rounded-lg border border-status-danger/35 bg-status-danger/8 p-4 text-xs"
    >
      <div className="flex items-center gap-2 font-semibold text-status-danger">
        <AlertOctagon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Unsupported or Misconfigured Challenge</span>
      </div>
      <p className="text-ink-200">
        Challenge <strong>{rawTitle}</strong> uses configuration type{' '}
        <code className="rounded bg-surface-850 px-1.5 py-0.5 font-mono">{rawType}</code> which
        cannot be rendered safely: {reason}
      </p>
    </div>
  );
}
