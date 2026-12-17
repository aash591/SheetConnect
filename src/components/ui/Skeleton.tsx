/**
 * Lightweight Skeleton Component System
 * 
 * Smooth, Facebook/Supabase-style skeleton loading with:
 * - Subtle shimmer wave animation
 * - No layout shifts
 * - Smooth transitions
 */

import { cn } from '@/lib/utils';

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> { }

/**
 * Base Skeleton component with smooth shimmer animation
 * Uses a subtle gradient wave for a premium loading feel
 */
export function Skeleton({ className, ...props }: SkeletonProps) {
    return (
        <div
            className={cn(
                "skeleton-surface relative overflow-hidden rounded-md",
                className
            )}
            {...props}
        >
            {/* Shimmer overlay */}
            <div
                className="skeleton-sweep absolute inset-y-0 left-0 w-[44%] rounded-[inherit]"
            />
        </div>
    );
}

/**
 * Text line skeleton
 */
interface SkeletonTextProps {
    lines?: number;
    className?: string;
}

export function SkeletonText({ lines = 1, className }: SkeletonTextProps) {
    return (
        <div className={cn("space-y-2.5", className)}>
            {Array.from({ length: lines }).map((_, i) => (
                <Skeleton
                    key={i}
                    className={cn(
                        "h-4 rounded",
                        i === lines - 1 && lines > 1 ? "w-2/3" : "w-full"
                    )}
                />
            ))}
        </div>
    );
}

/**
 * Circle skeleton - for avatars
 */
interface SkeletonCircleProps {
    size?: 'sm' | 'md' | 'lg' | 'xl';
    className?: string;
}

export function SkeletonCircle({ size = 'md', className }: SkeletonCircleProps) {
    const sizeClasses = {
        sm: 'w-6 h-6',
        md: 'w-10 h-10',
        lg: 'w-14 h-14',
        xl: 'w-20 h-20',
    };

    return (
        <Skeleton className={cn("rounded-full shrink-0", sizeClasses[size], className)} />
    );
}

/**
 * Form field skeleton - matches actual form field dimensions exactly
 */
interface SkeletonFormFieldProps {
    className?: string;
    type?: 'text' | 'textarea' | 'select';
}

export function SkeletonFormField({ className, type = 'text' }: SkeletonFormFieldProps) {
    return (
        <div className={cn("rounded-2xl border border-slate-100/90 bg-slate-50/70 p-4 shadow-sm shadow-slate-200/40", className)}>
            <div className="space-y-2">
                <Skeleton className="h-4 w-28 rounded-full" />
                <Skeleton className={cn("h-3 rounded-full", type === 'textarea' ? "w-52" : "w-40")} />
            </div>

            <div className="mt-4">
                {type === 'textarea' ? (
                    <Skeleton className="h-28 w-full rounded-2xl" />
                ) : type === 'select' ? (
                    <div className="relative">
                        <Skeleton className="h-11 w-full rounded-2xl" />
                        <Skeleton className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full" />
                    </div>
                ) : (
                    <Skeleton className="h-11 w-full rounded-2xl" />
                )}
            </div>
        </div>
    );
}

/**
 * Form skeleton - matches ActionForm layout exactly
 */
interface SkeletonFormProps {
    fields?: number;
    className?: string;
    withTitle?: boolean;
    withButtons?: boolean;
}

export function SkeletonForm({
    fields = 4,
    className,
    withTitle = false,
    withButtons = false
}: SkeletonFormProps) {
    const fieldTypes: Array<'text' | 'textarea' | 'select'> = Array.from({ length: fields }, (_, index) => {
        if (index === Math.floor(fields / 2)) return 'textarea';
        if (index % 3 === 1) return 'select';
        return 'text';
    });

    return (
        <div className={cn("space-y-5", className)}>
            {/* Title */}
            {withTitle && (
                <div className="space-y-3 pb-2 text-center">
                    <Skeleton className="mx-auto h-7 w-44 rounded-full" />
                    <Skeleton className="mx-auto h-4 w-60 rounded-full" />
                </div>
            )}

            {/* Fields - consistent spacing with actual form */}
            <div className="space-y-4">
                {fieldTypes.map((fieldType, i) => (
                    <SkeletonFormField
                        key={i}
                        type={fieldType}
                    />
                ))}
            </div>

            {/* Buttons */}
            {withButtons && (
                <div className="flex justify-end gap-3 border-t border-border pt-4">
                    <Skeleton className="h-10 w-24 rounded-full" />
                    <Skeleton className="h-10 w-32 rounded-full" />
                </div>
            )}
        </div>
    );
}

/**
 * Content wrapper that smoothly transitions from skeleton to content
 * Use this to wrap your actual content for smooth fade-in
 */
interface ContentLoaderProps {
    loading: boolean;
    skeleton: React.ReactNode;
    children: React.ReactNode;
    className?: string;
    minimumLoadingMs?: number;
    fadeDurationMs?: number;
    contentClassName?: string;
}

export function ContentLoader({
    loading,
    skeleton,
    children,
    className,
    fadeDurationMs = 350,
    contentClassName,
}: ContentLoaderProps) {
    const showSkeleton = loading;

    return (
        <div className={cn("relative", className)}>
            {/* Skeleton - fades out when loaded */}
            <div
                className={cn(
                    "transition-opacity ease-out",
                    showSkeleton ? "opacity-100" : "opacity-0 pointer-events-none absolute inset-0"
                )}
                style={{ transitionDuration: `${fadeDurationMs}ms` }}
            >
                {skeleton}
            </div>

            {/* Content - fades in when loaded */}
            <div
                className={cn(
                    "transition-opacity ease-out",
                    contentClassName,
                    showSkeleton ? "opacity-0 h-0 overflow-hidden" : "opacity-100"
                )}
                style={{ transitionDuration: `${fadeDurationMs}ms` }}
            >
                {children}
            </div>
        </div>
    );
}

/**
 * Table skeleton
 */
interface SkeletonTableProps {
    rows?: number;
    columns?: number;
    className?: string;
}

export function SkeletonTable({ rows = 5, columns = 4, className }: SkeletonTableProps) {
    return (
        <div className={cn("space-y-3", className)}>
            {/* Header */}
            <div className="flex gap-4 pb-2 border-b border-border">
                {Array.from({ length: columns }).map((_, i) => (
                    <Skeleton key={i} className="h-4 flex-1" />
                ))}
            </div>
            {/* Rows */}
            {Array.from({ length: rows }).map((_, rowIndex) => (
                <div key={rowIndex} className="flex gap-4 py-2">
                    {Array.from({ length: columns }).map((_, colIndex) => (
                        <Skeleton key={colIndex} className="h-4 flex-1" />
                    ))}
                </div>
            ))}
        </div>
    );
}

/**
 * List item skeleton
 */
interface SkeletonListProps {
    items?: number;
    withAvatar?: boolean;
    className?: string;
}

export function SkeletonList({ items = 5, withAvatar = false, className }: SkeletonListProps) {
    return (
        <div className={cn("space-y-3", className)}>
            {Array.from({ length: items }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 p-3">
                    {withAvatar && <SkeletonCircle size="md" />}
                    <div className="flex-1 space-y-2">
                        <Skeleton className="h-4 w-3/4 rounded" />
                        <Skeleton className="h-3 w-1/2 rounded" />
                    </div>
                </div>
            ))}
        </div>
    );
}

/**
 * Card skeleton
 */
interface SkeletonCardProps {
    className?: string;
}

export function SkeletonCard({ className }: SkeletonCardProps) {
    return (
        <div className={cn("rounded-xl border border-border bg-card p-4", className)}>
            <div className="space-y-3">
                <Skeleton className="h-5 w-2/3 rounded" />
                <SkeletonText lines={2} />
            </div>
        </div>
    );
}
