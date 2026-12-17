import { cn } from '@/lib/utils';

export default function TableSkeleton() {
    const getWidthClass = (r: number, c: number) => {
        const widths = ['w-12', 'w-16', 'w-20', 'w-24', 'w-28', 'w-32', 'w-full max-w-32', 'w-10'];
        const index = (r * 7 + c * 13) % widths.length;
        return widths[index];
    };

    const shouldShow = (r: number, c: number) => {
        return (r * 3 + c * 5) % 4 !== 0;
    };

    return (
        <div className="absolute inset-0 z-50 flex h-full w-full cursor-wait select-none flex-col overflow-hidden bg-card ">
            {/* Toolbar Area */}
            <div className="relative flex items-center gap-3 border-b border-gray-200 bg-card px-4 py-2 ">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div
                        key={`tool-${i}`}
                        className="relative z-10 h-7 w-7 overflow-hidden rounded bg-gray-100 "
                    />
                ))}
                <div className="relative z-10 mx-1 h-6 w-px bg-gray-200 " />
                <div
                    className="relative z-10 h-7 w-24 overflow-hidden rounded bg-gray-100 "
                />
            </div>

            {/* Grid Area */}
            <div className="relative flex-1 overflow-hidden">
                <div className="flex h-full w-full flex-col gap-[1px] bg-gray-200 pt-[1px] pl-[1px] ">
                    {/* Headers */}
                    <div className="flex h-8 gap-[1px]">
                        <div className="w-12 shrink-0 bg-gray-50 " />
                        {[...Array(15)].map((_, c) => (
                            <div
                                key={`head-${c}`}
                                className="flex min-w-[100px] flex-1 items-center bg-gray-50 px-3 "
                            >
                                <div className="h-3 w-16 rounded-[2px] bg-gray-200 " />
                            </div>
                        ))}
                    </div>

                    {/* Rows */}
                    {[...Array(30)].map((_, r) => (
                        <div
                            key={`row-${r}`}
                            className="flex h-[30px] gap-[1px]"
                        >
                            <div className="flex w-12 shrink-0 items-center justify-center bg-gray-50 ">
                                <span className="text-[10px] font-medium text-gray-400 ">{r + 1}</span>
                            </div>

                            {[...Array(15)].map((_, c) => (
                                <div
                                    key={`cell-${r}-${c}`}
                                    className="flex min-w-[100px] flex-1 items-center bg-card px-3 "
                                >
                                    {shouldShow(r, c) && (
                                        <div
                                            className={cn(
                                                'h-[10px] rounded-[2px] bg-gray-100 ',
                                                getWidthClass(r, c)
                                            )}
                                        />
                                    )}
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
            </div>

            <style jsx>{`
                @keyframes sheetconnect-sheet-skeleton-sweep {
                    0% {
                        transform: translate3d(0, 0, 0) skewX(-16deg);
                        opacity: 0;
                    }

                    24% {
                        opacity: 0.12;
                    }

                    50% {
                        opacity: 0.24;
                    }

                    100% {
                        transform: translate3d(395%, 0, 0) skewX(-16deg);
                        opacity: 0;
                    }
                }

                .sheetconnect-sheet-skeleton-sweep {
                    will-change: transform, opacity;
                    background: linear-gradient(
                        90deg,
                        transparent 0%,
                        rgba(255, 255, 255, 0.01) 10%,
                        rgba(255, 255, 255, 0.05) 28%,
                        rgba(255, 255, 255, 0.18) 50%,
                        rgba(255, 255, 255, 0.05) 72%,
                        rgba(255, 255, 255, 0.01) 90%,
                        transparent 100%
                    );
                    filter: blur(1.4px);
                    mix-blend-mode: screen;
                    animation: sheetconnect-sheet-skeleton-sweep 2.6s cubic-bezier(0.37, 0, 0.2, 1) infinite;
                }

                @media (prefers-reduced-motion: reduce) {
                    .sheetconnect-sheet-skeleton-sweep {
                        animation: none;
                        opacity: 0;
                    }
                }
            `}</style>
        </div>
    );
}
