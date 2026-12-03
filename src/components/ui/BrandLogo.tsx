import { cn } from '@/utils';

export type BrandLogoSize = 'sm' | 'md' | 'lg';

export interface BrandLogoProps {
  size?: BrandLogoSize;
  badge?: string;
  className?: string;
}

const SIZE_CLASSES: Record<BrandLogoSize, string> = {
  sm: 'h-7 sm:h-8',
  md: 'h-9 sm:h-10',
  lg: 'h-12 sm:h-14',
};

export function BrandLogo({ size = 'md', badge, className }: BrandLogoProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span className="inline-flex items-center rounded-lg border border-surface-800/80 bg-white px-2.5 py-1 shadow-2xs">
        <img
          src="/tekace-logo.jpeg"
          alt="TEKACE Association"
          className={cn('w-auto object-contain select-none', SIZE_CLASSES[size])}
        />
      </span>
      {badge ? (
        <span className="rounded border border-surface-700 bg-surface-900 px-2 py-0.5 text-[11px] font-medium text-ink-200">
          {badge}
        </span>
      ) : null}
    </span>
  );
}
