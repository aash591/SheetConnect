'use client';

import type { CSSProperties, ReactNode } from 'react';
import { LayoutDashboard, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PreviewShellProps {
  className?: string;
  style?: CSSProperties;
  flat?: boolean;
  showHeader?: boolean;
  cardClassName?: string;
  headerClassName?: string;
  headerLeft: ReactNode;
  headerRight?: ReactNode;
  bodyClassName?: string;
  beforeStateContent?: ReactNode;
  loading: boolean;
  hasData: boolean;
  loadingMessage?: string;
  loadingContainerClassName?: string;
  contentContainerClassName?: string;
  emptyContainerClassName?: string;
  emptyIcon?: ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyDescriptionClassName?: string;
  children: ReactNode;
}

export function PreviewShell({
  className,
  style,
  flat = false,
  showHeader = false,
  cardClassName,
  headerClassName,
  headerLeft,
  headerRight,
  bodyClassName,
  beforeStateContent,
  loading,
  hasData,
  loadingMessage = 'Refreshing chart...',
  loadingContainerClassName,
  contentContainerClassName,
  emptyContainerClassName,
  emptyIcon,
  emptyTitle = 'No chart data yet',
  emptyDescription = 'Select a data source and map your columns above to see a live preview of your chart.',
  emptyDescriptionClassName,
  children,
}: PreviewShellProps) {
  return (
    <div className={cn('my-2 px-4 sm:my-3 sm:px-6', flat ? 'h-full flex flex-col w-full' : '', className)} style={style}>
      <div className={cn(
        flat
          ? 'relative flex min-h-0 w-full flex-1 flex-col'
          : 'relative rounded-lg border border-border bg-card',
        cardClassName
      )}
      >
        {showHeader && (
          <div className={cn(
            flat
              ? 'relative z-10 px-4 py-3 flex items-center justify-between'
              : 'relative z-10 px-4 py-3 border-b border-border flex items-center justify-between rounded-t-lg',
            headerClassName
          )}
          >
            {headerLeft}
            {headerRight}
          </div>
        )}

        <div
          className={cn(
            'relative z-10',
            flat ? 'p-0 min-h-0 flex-1 flex flex-col w-full' : 'p-4 min-h-[300px]',
            bodyClassName,
          )}
        >
          {beforeStateContent}

          {loading ? (
            <div className={cn('flex flex-col items-center justify-center gap-2 py-8', loadingContainerClassName)}>
              <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 text-primary motion-safe:animate-spin" aria-hidden="true" />
                {loadingMessage}
              </div>
            </div>
          ) : hasData ? (
            <div className={cn('relative z-10 h-full w-full flex-1 flex flex-col min-h-0 shrink-0', contentContainerClassName)}>
              {children}
            </div>
          ) : (
            <div className={cn('flex flex-col items-center gap-1.5 px-3 py-8 text-center', emptyContainerClassName)}>
              <div className="text-muted-foreground">
                {emptyIcon ?? <LayoutDashboard className="w-6 h-6 text-slate-400" />}
              </div>
              <p className="text-sm font-semibold text-foreground">{emptyTitle}</p>
              <p className={cn('max-w-sm text-sm leading-relaxed text-muted-foreground', emptyDescriptionClassName)}>
                {emptyDescription}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface PreviewHeaderIconProps {
  children: ReactNode;
  className?: string;
}

export function PreviewHeaderIcon({ children, className }: PreviewHeaderIconProps) {
  return (
    <div className={cn(
      'w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center border border-primary/20',
      className
    )}
    >
      {children}
    </div>
  );
}

interface PreviewHeaderBadgeProps {
  children: ReactNode;
  className?: string;
}

export function PreviewHeaderBadge({ children, className }: PreviewHeaderBadgeProps) {
  return (
    <span className={cn(
      'inline-flex items-center rounded-full border border-slate-200 bg-card px-2 py-0.5 text-[10px] font-semibold text-slate-600',
      className
    )}
    >
      {children}
    </span>
  );
}
