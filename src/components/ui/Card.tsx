import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/utils';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function Card({ className, children, ...rest }: CardProps) {
  return (
    <div
      className={cn(
        'rounded-lg border border-surface-800 bg-surface-900 p-5 shadow-[0_1px_2px_rgba(24,43,30,0.04)]',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
