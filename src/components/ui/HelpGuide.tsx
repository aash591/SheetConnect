'use client';

import React from 'react';
import { HelpCircle, X, Info, BookOpen, Lightbulb } from 'lucide-react';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';

export interface HelpGuideProps {
    /**
     * The title of the help section.
     */
    title: string;
    /**
     * Optional description or subtitle.
     */
    description?: string;
    /**
     * The main content to display. Can be text or React components.
     */
    children: React.ReactNode;
    /**
     * Optional custom trigger element. If not provided, a default help icon is used.
     */
    trigger?: React.ReactNode;
    /**
     * Preferred side for the popover to appear.
     */
    side?: 'top' | 'right' | 'bottom' | 'left';
    /**
     * Alignment of the popover relative to the trigger.
     */
    align?: 'start' | 'center' | 'end';
    /**
     * Width of the popover content. Default is 'w-80'.
     */
    width?: string;
    /**
     * Custom class name for the trigger wrapper.
     */
    className?: string;
}

export function HelpGuide({
    title,
    description,
    children,
    trigger,
    side = 'right',
    align = 'start',
    width = 'w-[22rem]',
    className,
}: HelpGuideProps) {
    const [open, setOpen] = React.useState(false);

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <div className={cn("inline-flex cursor-pointer group", className)}>
                    {trigger ? (
                        trigger
                    ) : (
                        <button
                            type="button"
                            className="p-1.5 rounded-full text-slate-400 hover:text-primary hover:bg-primary-soft transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary/20"
                            aria-label="Help & Information"
                        >
                            <HelpCircle className="w-5 h-5 transition-transform duration-200 group-hover:scale-110" />
                        </button>
                    )}
                </div>
            </PopoverTrigger>
            <PopoverContent
                side={side}
                align={align}
                className={cn(
                    "p-0 border-0 bg-transparent shadow-none",
                    width
                )}
            >
                <div className="relative overflow-hidden bg-card rounded-2xl shadow-2xl border border-slate-100 ring-1 ring-black/5 animate-in fade-in zoom-in-95 duration-200">
                    {/* Decorative Header Background */}
                    <div className="absolute top-0 left-0 right-0 h-1.5 bg-primary" />

                    {/* Header */}
                    <div className="px-5 pt-5 pb-3 bg-slate-50/50 border-b border-slate-100">
                        <div className="flex items-start justify-between gap-3">
                            <div className="flex gap-2.5">
                                <div className="mt-0.5 p-1.5 rounded-lg bg-primary-soft text-primary shrink-0">
                                    <BookOpen className="w-4 h-4" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-slate-800 text-base leading-tight">
                                        {title}
                                    </h3>
                                    {description && (
                                        <p className="text-slate-500 text-xs mt-1 leading-relaxed">
                                            {description}
                                        </p>
                                    )}
                                </div>
                            </div>
                            <button
                                onClick={() => setOpen(false)}
                                className="text-slate-400 hover:text-slate-600 p-1 rounded-md hover:bg-slate-100 transition-colors"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    {/* Content */}
                    <div className="p-5 max-h-[60vh] overflow-y-auto custom-scrollbar">
                        <div className="text-sm text-slate-600 leading-relaxed space-y-3">
                            {children}
                        </div>
                    </div>

                    {/* Footer (Optional, can be added if needed, currently just a subtle highlight) */}
                    <div className="h-2 bg-slate-50 border-t border-slate-50" />
                </div>
            </PopoverContent>
        </Popover>
    );
}

// Sub-components for structured content (optional purely for better DX)
export function HelpSection({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <div className="mb-4 last:mb-0">
            <h4 className="font-semibold text-slate-800 text-xs uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <span className="w-1 h-1 rounded-full bg-primary" />
                {title}
            </h4>
            <div className="text-slate-600 text-sm">
                {children}
            </div>
        </div>
    );
}

export function HelpTip({ children }: { children: React.ReactNode }) {
    return (
        <div className="my-3 p-3 rounded-lg bg-indigo-50 border border-indigo-100 flex gap-2.5 items-start">
            <Lightbulb className="w-4 h-4 text-status-indigo mt-0.5 shrink-0" />
            <div className="text-status-indigo text-xs leading-relaxed font-medium">
                {children}
            </div>
        </div>
    );
}
