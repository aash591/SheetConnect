'use client';

import { ShieldAlert, ArrowLeft, FolderOpen, LayoutDashboard } from 'lucide-react';
import Link from 'next/link';

interface NoAccessEmptyStateProps {
    /** E.g., "Data Sheet", "Charts", "Actions", "Teams" */
    sectionName?: string;
    /** Whether this is a "no access to any section" state */
    noSectionsAtAll?: boolean;
    /** Whether the user only has project-level view permissions */
    projectOnly?: boolean;
}

/**
 * Shown when a team member doesn't have read permission for a workflow tab,
 * or when they don't have access to any workflow tab at all.
 */
export default function NoAccessEmptyState({
    sectionName,
    noSectionsAtAll = false,
    projectOnly = false,
}: NoAccessEmptyStateProps) {
    const title = projectOnly
        ? 'Project View Only'
        : noSectionsAtAll
            ? 'No Workflow Access'
            : `No Access to ${sectionName || 'This Section'}`;

    const description = projectOnly
        ? 'Your team can view this project, but does not have access to workflow sections like Data Sheet, Actions, Charts, or Teams. Contact an admin to update your team permissions.'
        : noSectionsAtAll
            ? 'Your team permissions don\'t include access to any workflow sections in this project. Contact an admin to update your team permissions.'
            : `Your team permissions don't include access to the ${sectionName || 'this'} section. Contact an admin if you need access.`;

    return (
        <div className="flex items-center justify-center h-full bg-gradient-to-br from-slate-50 to-card">
            <div className="text-center max-w-md px-6">
                <div className="mx-auto mb-5 h-16 w-16 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center shadow-sm relative">
                    {projectOnly ? (
                        <>
                            <FolderOpen className="h-8 w-8 text-status-amber" />
                            <span className="absolute -bottom-2 -right-2 h-6 w-6 rounded-full bg-card border border-amber-200 flex items-center justify-center shadow-sm">
                                <ShieldAlert className="h-3.5 w-3.5 text-status-amber" />
                            </span>
                        </>
                    ) : (
                        <ShieldAlert className="h-8 w-8 text-status-amber" />
                    )}
                </div>
                <h3 className="text-lg font-semibold text-slate-900 mb-2">
                    {title}
                </h3>
                <p className="text-sm text-slate-500 leading-relaxed mb-6">
                    {description}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                    <Link
                        href="/workflows"
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-600 bg-card border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-all duration-200 shadow-sm"
                    >
                        <ArrowLeft className="h-4 w-4" />
                        Back to Projects
                    </Link>
                    {projectOnly && (
                        <Link
                            href="/dashboard"
                            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-primary-foreground bg-primary border border-primary rounded-lg hover:bg-primary-hover transition-all duration-200 shadow-sm"
                        >
                            <LayoutDashboard className="h-4 w-4" />
                            Go to Dashboard
                        </Link>
                    )}
                </div>
            </div>
        </div>
    );
}
