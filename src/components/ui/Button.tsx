import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-500 text-surface-900 hover:bg-brand-400 active:bg-brand-600 font-medium shadow-xs',
  secondary:
    'bg-surface-900/90 text-ink-50 border border-surface-700 hover:bg-surface-850 font-medium',
  ghost: 'bg-transparent text-ink-200 hover:bg-surface-850 hover:text-ink-50 font-medium',
  danger: 'bg-status-danger text-surface-900 hover:opacity-90 font-medium shadow-xs',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3.5 text-xs rounded',
  md: 'h-10 px-5 text-sm rounded',
  lg: 'h-11 px-6 text-base rounded',
};

export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-2 transition-colors disabled:cursor-not-allowed disabled:pointer-events-none disabled:opacity-55 cursor-pointer',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
