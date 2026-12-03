import { X } from 'lucide-react';
import { cn } from '@/utils';

export type TransientToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface TransientToastProps {
  message: string;
  tone?: TransientToastTone;
  onDismiss?: () => void;
  dismissLabel?: string;
  className?: string;
}

const TONE_CLASSES: Record<TransientToastTone, string> = {
  info: 'border-brand-500/40 bg-brand-500/10 text-ink-50',
  success: 'border-status-success/45 bg-status-success/10 text-ink-50',
  warning: 'border-status-warning/40 bg-status-warning/10 text-ink-100',
  danger: 'border-status-danger/40 bg-status-danger/10 text-status-danger',
};

/**
 * Dismissible status/alert banner designed for transient 5-second action toasts.
 */
export function TransientToast({
  message,
  tone = 'info',
  onDismiss,
  dismissLabel = 'Dismiss notification',
  className,
}: TransientToastProps) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      aria-live={tone === 'danger' ? 'assertive' : 'polite'}
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs shadow-xs',
        TONE_CLASSES[tone],
        className,
      )}
    >
      <span className="min-w-0 flex-1">{message}</span>
      {onDismiss ? (
        <button
          type="button"
          aria-label={dismissLabel}
          onClick={onDismiss}
          className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded border border-surface-700 bg-surface-900 text-ink-300 hover:bg-surface-850"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
