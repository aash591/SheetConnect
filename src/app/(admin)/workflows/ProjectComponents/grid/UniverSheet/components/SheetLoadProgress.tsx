'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface SheetLoadProgressProps {
    progress: number | null;
    className?: string;
}

const PROGRESS_ANIMATION_DURATION_MS = 420;

function clampProgress(progress: number): number {
    return Math.max(0, Math.min(100, progress));
}

export default function SheetLoadProgress({
    progress,
    className,
}: SheetLoadProgressProps) {
    const [displayProgress, setDisplayProgress] = useState<number>(progress === null ? 18 : clampProgress(progress));
    const displayProgressRef = useRef(displayProgress);
    const animationFrameRef = useRef<number | null>(null);

    useEffect(() => {
        displayProgressRef.current = displayProgress;
    }, [displayProgress]);

    useEffect(() => {
        if (progress === null) {
            if (animationFrameRef.current !== null) {
                cancelAnimationFrame(animationFrameRef.current);
                animationFrameRef.current = null;
            }
            return;
        }

        const targetProgress = clampProgress(progress);

        if (animationFrameRef.current !== null) {
            cancelAnimationFrame(animationFrameRef.current);
            animationFrameRef.current = null;
        }

        const startProgress = displayProgressRef.current;
        const delta = targetProgress - startProgress;

        if (Math.abs(delta) < 0.1) {
            animationFrameRef.current = requestAnimationFrame(() => {
                setDisplayProgress(targetProgress);
                animationFrameRef.current = null;
            });
            return;
        }

        const startTime = performance.now();

        const tick = (now: number) => {
            const elapsed = Math.min(1, (now - startTime) / PROGRESS_ANIMATION_DURATION_MS);
            const eased = 1 - Math.pow(1 - elapsed, 3);
            const nextProgress = startProgress + (delta * eased);

            setDisplayProgress(nextProgress);

            if (elapsed < 1) {
                animationFrameRef.current = requestAnimationFrame(tick);
            } else {
                animationFrameRef.current = null;
                setDisplayProgress(targetProgress);
            }
        };

        animationFrameRef.current = requestAnimationFrame(tick);

        return () => {
            if (animationFrameRef.current !== null) {
                cancelAnimationFrame(animationFrameRef.current);
                animationFrameRef.current = null;
            }
        };
    }, [progress]);

    useEffect(() => {
        return () => {
            if (animationFrameRef.current !== null) {
                cancelAnimationFrame(animationFrameRef.current);
            }
        };
    }, []);

    const hasExactProgress = progress !== null;
    const progressWidth = hasExactProgress
        ? (displayProgress > 0 ? Math.max(displayProgress, 6) : 0)
        : 0;

    return (
        <>
            <div
                aria-hidden="true"
                className={cn('relative w-full overflow-hidden rounded-full', className)}
                style={{
                    height: '2px',
                    background: 'hsl(var(--primary-soft))',
                }}
            >
                {hasExactProgress ? (
                    <div
                        className="sheetconnect-progress-fill absolute inset-y-0 left-0 overflow-hidden rounded-r-full"
                        style={{
                            width: `${progressWidth}%`,
                            background: 'hsl(var(--primary))',
                        }}
                    >
                        <div className="sheetconnect-progress-fill-sheen absolute inset-0" />
                        <div className="sheetconnect-progress-sweep absolute inset-y-[-5px] left-[-64px] w-20 rounded-full" />
                    </div>
                ) : (
                    <div
                        className="sheetconnect-progress-indeterminate absolute inset-y-[-1px] left-[-32%] w-[32%] rounded-full"
                        style={{
                            background: 'hsl(var(--primary))',
                        }}
                    >
                        <div className="sheetconnect-progress-fill-sheen absolute inset-0 rounded-full" />
                        <div className="sheetconnect-progress-sweep absolute inset-y-[-5px] left-[-64px] w-20 rounded-full" />
                    </div>
                )}
            </div>

            <style jsx>{`
                .sheetconnect-progress-fill-sheen {
                    background:
                        linear-gradient(
                            180deg,
                            rgba(255, 255, 255, 0.28) 0%,
                            rgba(255, 255, 255, 0.12) 34%,
                            rgba(255, 255, 255, 0) 100%
                        );
                    mix-blend-mode: screen;
                }

                .sheetconnect-progress-indeterminate {
                    animation: sheetconnect-progress-indeterminate 1.7s cubic-bezier(0.37, 0, 0.2, 1) infinite;
                }

                .sheetconnect-progress-sweep {
                    background:
                        linear-gradient(
                            90deg,
                            transparent 0%,
                            rgba(255, 255, 255, 0.02) 12%,
                            rgba(255, 255, 255, 0.12) 28%,
                            rgba(255, 247, 249, 0.52) 44%,
                            rgba(255, 255, 255, 0.9) 50%,
                            rgba(255, 247, 249, 0.52) 56%,
                            rgba(255, 255, 255, 0.12) 72%,
                            rgba(255, 255, 255, 0.02) 88%,
                            transparent 100%
                        );
                    filter: blur(1px);
                    mix-blend-mode: screen;
                    opacity: 0.76;
                    will-change: transform, opacity;
                    animation: sheetconnect-progress-sweep 2.15s cubic-bezier(0.37, 0, 0.2, 1) infinite;
                }

                @keyframes sheetconnect-progress-indeterminate {
                    0% {
                        transform: translateX(0%) scaleX(0.76);
                    }

                    50% {
                        transform: translateX(195%) scaleX(1.02);
                    }

                    100% {
                        transform: translateX(390%) scaleX(0.84);
                    }
                }

                @keyframes sheetconnect-progress-sweep {
                    0% {
                        transform: translateX(0);
                        opacity: 0;
                    }

                    24% {
                        opacity: 0.42;
                    }

                    54% {
                        opacity: 0.76;
                    }

                    100% {
                        transform: translateX(calc(100% + 136px));
                        opacity: 0;
                    }
                }

                @media (prefers-reduced-motion: reduce) {
                    .sheetconnect-progress-indeterminate {
                        animation: none;
                        transform: translateX(120%);
                    }

                    .sheetconnect-progress-sweep {
                        animation: none;
                        opacity: 0;
                    }
                }
            `}</style>
        </>
    );
}
