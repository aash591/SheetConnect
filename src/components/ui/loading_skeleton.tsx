'use client';

import { cn } from '@/lib/utils';

interface SkeletonVisibilityOptions {
  minVisibleMs?: number;
  cycleMs?: number;
  fadeOutMs?: number;
}

export function useSkeletonVisibility(visible: boolean, _options?: SkeletonVisibilityOptions) {
  return {
    shouldRender: visible,
    isFading: false,
  };
}

export function LoadingSkeleton({
  animateOut = false,
  className,
}: {
  animateOut?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'skeleton-surface relative overflow-hidden rounded-md transition-opacity duration-200',
        animateOut && 'opacity-0',
        className
      )}
    >
      <div className="skeleton-sweep absolute inset-0" />
    </div>
  );
}
