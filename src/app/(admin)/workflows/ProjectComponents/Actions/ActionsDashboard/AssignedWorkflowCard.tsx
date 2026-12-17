import React, { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ArrowRight, FileText, Calendar, Users, FolderOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import FormViewerModal from './FormViewerModal';
import SubmissionSuccessModal from './SubmissionSuccessModal';
import type { ActionFormSubmitSuccessPayload, ActionFormSubmittedField } from '../ActionForm';
import type { TaskCardView } from './TaskCard';

// Define Interface locally to ensure self-containment
export interface ActionWorkflow {
    id: string;
    name: string;
    description?: string | null;
    projectId?: string | null;
    projectName?: string | null;
    tableName: string | null;
    tableId?: string | null;
    teamName: string | null;
    stageNumber: number | null;
    isActive: boolean;
    canCreate: boolean;
    canRead: boolean;
    canUpdate: boolean;
    canDelete: boolean;
    createdAt?: string;
    updatedAt?: string;
    formConfig: any;
}

interface AssignedWorkflowCardProps {
    workflow: ActionWorkflow;
    projectId?: string;
    onClick?: () => void;
    view?: TaskCardView;
    serialNumber?: number;
}

const formatUpdatedDate = (dateStr?: string) => {
    if (!dateStr) return 'Recently updated';

    return new Date(dateStr).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
};

export default function AssignedWorkflowCard({
    workflow,
    projectId,
    onClick,
    view = 'card',
    serialNumber,
}: AssignedWorkflowCardProps) {
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [isSubmitSuccessOpen, setIsSubmitSuccessOpen] = useState(false);
    const [submittedFields, setSubmittedFields] = useState<ActionFormSubmittedField[]>([]);
    const canOpenForm = Boolean(projectId);

    const openForm = () => {
        if (!canOpenForm) return;
        setIsFormOpen(true);
        if (onClick) onClick();
    };

    const handleOpenForm = (e: React.MouseEvent) => {
        e.stopPropagation();
        openForm();
    };

    const handleContainerKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openForm();
        }
    };

    const handleSubmitSuccess = (payload?: ActionFormSubmitSuccessPayload) => {
        setSubmittedFields(payload?.submittedFields || []);
        setIsFormOpen(false);
        setIsSubmitSuccessOpen(true);
    };

    const workflowName = workflow.name?.trim() || 'Untitled Form';
    const workflowDescription = workflow.description?.trim() || workflow.tableName?.trim() || 'Manual form';
    const projectLabel = workflow.projectName?.trim() || 'Unassigned Project';
    const teamLabel = workflow.teamName?.trim() || 'No team assigned';
    const updatedLabel = formatUpdatedDate(workflow.updatedAt || workflow.createdAt);

    const content = view === 'list' ? (
        <tr
            role="button"
            tabIndex={0}
            onClick={openForm}
            onKeyDown={handleContainerKeyDown}
            className="hover:bg-gray-50 transition-colors group/row cursor-pointer border-b border-gray-200 last:border-b-0"
        >
            <td className="px-4 py-4 align-middle text-[12px] font-semibold text-slate-400 whitespace-nowrap">
                {serialNumber ? `#${serialNumber}` : '-'}
            </td>

            <td className="px-5 py-4 max-w-[320px] align-middle">
                <div className="flex items-start gap-3 min-w-0">
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                        <FileText className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold text-slate-900">
                            {workflowName}
                        </div>
                        <div className="mt-1 truncate text-[12px] text-slate-500">
                            {workflowDescription}
                        </div>
                    </div>
                </div>
            </td>

            <td className="px-5 py-4 align-middle">
                <div className="max-w-[200px] truncate text-[13px] text-slate-600">
                    {projectLabel}
                </div>
            </td>

            <td className="px-5 py-4 align-middle">
                <div className="max-w-[180px] truncate text-[13px] text-slate-600">
                    {teamLabel}
                </div>
            </td>

            <td className="px-5 py-4 align-middle">
                <div className="text-[13px] text-slate-700">
                    {updatedLabel}
                </div>
            </td>

            <td className="px-5 py-4 text-right align-middle" onClick={(e) => e.stopPropagation()}>
                <button
                    onClick={handleOpenForm}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-card px-2.5 py-1.5 text-[12px] font-bold text-primary transition-all cursor-pointer hover:border-primary-line hover:bg-primary-soft"
                >
                    <ArrowRight className="w-3 h-3 text-primary" />
                    Open
                </button>
            </td>
        </tr>
    ) : view === 'list-mobile' ? (
        <div
            role="button"
            tabIndex={0}
            onClick={openForm}
            onKeyDown={handleContainerKeyDown}
            className="rounded-xl border border-gray-200 bg-card p-4 transition-all duration-150 active:scale-[0.99] hover:border-slate-300 hover:shadow-sm"
        >
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-2">
                        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                            <FileText className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                            <div className="text-[14px] font-semibold leading-5 text-slate-900 truncate">
                                {workflowName}
                            </div>
                            <div className="text-[12px] text-slate-500 truncate">
                                {workflowDescription}
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                            <FolderOpen className="h-3 w-3" />
                            <span className="max-w-[180px] truncate">{projectLabel}</span>
                        </span>
                        {workflow.teamName && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                                <Users className="h-3 w-3" />
                                <span className="max-w-[140px] truncate">{workflow.teamName}</span>
                            </span>
                        )}
                    </div>
                </div>

                <span className="shrink-0 text-[11px] font-bold text-slate-300">
                    {serialNumber ? `#${serialNumber}` : ''}
                </span>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3 border-t border-gray-100 pt-3">
                <div className="flex items-center gap-1.5 text-[12px] text-slate-400">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>{updatedLabel}</span>
                </div>

                <div onClick={(e) => e.stopPropagation()}>
                    <button
                        onClick={handleOpenForm}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-[12px] font-semibold text-slate-700 transition-colors hover:bg-gray-100"
                    >
                        <ArrowRight className="h-3.5 w-3.5" />
                        Open
                    </button>
                </div>
            </div>
        </div>
    ) : view === 'kanban' ? (
        <article className="relative flex min-w-0 items-center gap-2.5 rounded-md border border-border bg-card px-3 py-1.5">
            <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0 flex-1">
                <h3 className="break-words text-sm font-semibold leading-snug text-foreground">{workflowName}</h3>
                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {workflowDescription}{workflow.teamName ? ` · ${workflow.teamName}` : ''}
                </p>
            </div>
            <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canOpenForm}
                onClick={handleOpenForm}
                aria-label={`Open form: ${workflowName}`}
                className="h-8 shrink-0 gap-1.5 border-border bg-card px-2 text-xs font-medium text-primary max-sm:after:absolute max-sm:after:inset-0 max-sm:after:content-['']"
            >
                Open form
                <ArrowRight className="size-3.5" aria-hidden="true" />
            </Button>
        </article>
    ) : (
        <div className="premium-card p-0 flex flex-col w-full min-w-0 min-h-[200px] group hover:shadow-2xl hover:translate-y-[-2px] transition-[transform,box-shadow] duration-300 border border-slate-100">
            <div className="relative h-2 bg-primary w-full" />

            <div className="p-6 flex flex-col flex-1">
                <div className="flex items-start justify-between mb-4">
                    <div className="flex-1 min-w-0 mr-3">
                        <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-primary-soft text-primary mb-3 group-hover:bg-primary group-hover:text-primary-foreground transition-colors duration-300 shadow-sm">
                            <FileText className="w-5 h-5" />
                        </div>
                        <h3 className="text-lg font-bold text-slate-900 leading-tight line-clamp-1 mb-1 group-hover:text-primary transition-colors">
                            {workflowName}
                        </h3>
                        <p className="text-sm text-slate-500 line-clamp-2 leading-relaxed">
                            {workflowDescription}
                        </p>
                        <div className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600 max-w-full">
                            <FolderOpen className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="font-medium truncate">Project: {projectLabel}</span>
                        </div>
                    </div>
                </div>

                <div className="mt-auto space-y-3">
                    <div className="flex items-center gap-3 text-xs text-slate-500 border-t border-slate-50 pt-3">
                        <div className="flex items-center gap-1.5 min-w-0" title="Assigned Team">
                            <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="font-medium truncate max-w-[120px]">{teamLabel}</span>
                        </div>
                        <div className="flex items-center gap-1.5 ml-auto shrink-0" title="Last Updated">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            <span>{updatedLabel}</span>
                        </div>
                    </div>

                    <Button
                        disabled={!canOpenForm}
                        onClick={handleOpenForm}
                        className={cn(
                            'w-full bg-card text-slate-700 border-2 border-slate-100 shadow-sm hover:bg-slate-50 hover:text-primary hover:border-primary/20 transition-all duration-200 font-semibold group/btn',
                            !projectId && 'opacity-60 cursor-not-allowed',
                        )}
                    >
                        Open Form
                        <ArrowRight className="w-4 h-4 ml-2 text-slate-400 group-hover/btn:text-primary group-hover/btn:translate-x-0.5 transition-all" />
                    </Button>
                </div>
            </div>
        </div>
    );

    return (
        <>
            {content}

            {projectId && (
                <FormViewerModal
                    open={isFormOpen}
                    onClose={() => setIsFormOpen(false)}
                    workflow={workflow}
                    projectId={projectId}
                    onSubmitSuccess={handleSubmitSuccess}
                    readOnly={false}
                />
            )}

            <SubmissionSuccessModal
                open={isSubmitSuccessOpen}
                onClose={() => setIsSubmitSuccessOpen(false)}
                submittedFields={submittedFields}
                description="Your form has been submitted."
            />
        </>
    );
}
