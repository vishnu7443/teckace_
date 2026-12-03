import type { ReactNode } from 'react';
import { cn } from '@/utils';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export interface StatusBadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'border-surface-800 bg-surface-850 text-ink-200',
  info: 'border-sage-200 bg-sage-100 text-brand-500',
  success: 'border-status-success/25 bg-sage-100 text-status-success',
  warning: 'border-status-warning/30 bg-[#fdf5e2] text-status-warning',
  danger: 'border-status-danger/30 bg-[#fdf0f0] text-status-danger',
};

export function StatusBadge({ tone = 'neutral', children, className }: StatusBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-wide',
        TONE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
