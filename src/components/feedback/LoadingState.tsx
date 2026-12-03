import { Loader2 } from 'lucide-react';

export interface LoadingStateProps {
  label?: string;
  detail?: string;
}

export function LoadingState({
  label = 'Loading workspace...',
  detail = 'Preparing application view.',
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-xl border border-surface-800 bg-surface-900 p-8 text-center shadow-2xs"
    >
      <Loader2 className="h-6 w-6 animate-spin text-brand-500" aria-hidden="true" />
      <div className="space-y-1">
        <p className="text-sm font-medium text-ink-50">{label}</p>
        <p className="text-xs text-ink-400">{detail}</p>
      </div>
    </div>
  );
}
