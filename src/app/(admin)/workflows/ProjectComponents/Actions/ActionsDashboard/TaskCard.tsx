'use client';

import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ArrowRight, Users, Clock, FolderOpen, FileText, CalendarClock, AlertTriangle, Signal, SquareCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatCellDisplayValue } from '@/lib/utils/cell-value';
import { getTaskDueInfo, type TaskDueState } from '@/lib/utils/task-due-date';
import FormViewerModal from './FormViewerModal';
import SubmissionSuccessModal from './SubmissionSuccessModal';
import type { ActionFormSubmitSuccessPayload, ActionFormSubmittedField } from '../ActionForm';

export interface PendingTask {
    id: string;
    status: string;
    priority: string;
    title: string;
    displayData: Record<string, any> | null;
    notes: string | null;
    dueDate: string | null;
    createdAt: string;
    stageNumber: number | null;
    rowId: string;
    rowSortKey: number | null;
    rowData: Record<string, any> | null;
    workflowId: string | null;
    workflowName: string | null;
    workflowDescription: string | null;
    workflowCreatedAt: string | null;
    workflowFormConfig: any;
    workflowIsActive: boolean | null;
    tableId: string;
    tableName: string | null;
    projectId: string;
    projectName: string | null;
    teamId: string | null;
    teamName: string | null;
}

export type TaskCardView = 'card' | 'list' | 'list-mobile' | 'kanban';

interface TaskCardProps {
    task: PendingTask;
    projectId: string;
    onCompleted?: () => void;
    view?: TaskCardView;
    serialNumber?: number;
    /**
     * Show which action the card belongs to. Set in the cross-workflow "Due"
     * lane, where cards come from several actions and the column header can no
     * longer say which -- it makes clear this is the same card that also sits in
     * its own stage column, not a second copy.
     */
    showActionLabel?: boolean;
}

const priorityColors: Record<string, string> = {
    urgent: 'bg-red-100 text-status-red border-red-200',
    high: 'bg-orange-100 text-status-orange border-orange-200',
    normal: 'bg-blue-100 text-status-blue border-blue-200',
    low: 'bg-slate-100 text-slate-600 border-slate-200',
};

const statusBandColors: Record<string, string> = {
    pending: 'bg-amber-500',
    in_progress: 'bg-blue-500',
};

const statusChipColors: Record<string, string> = {
    pending: 'bg-amber-50 text-status-amber border-amber-200',
    in_progress: 'bg-blue-50 text-status-blue border-blue-200',
};

const getStatusLabel = (status: string) =>
    status === 'in_progress'
        ? 'In Progress'
        : status.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());

const formatTimeAgo = (dateStr: string, nowMs: number) => {
    const diff = Math.max(0, nowMs - new Date(dateStr).getTime());
    const minutes = Math.floor(diff / 60000);

    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);
    return `${days}d ago`;
};

const formatFullDate = (dateStr: string) =>
    new Date(dateStr).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });

const dueChipColors: Record<Exclude<TaskDueState, 'none'>, string> = {
    overdue: 'bg-red-50 text-status-red border-red-200',
    due_today: 'bg-amber-50 text-status-amber border-amber-300',
    upcoming: 'bg-slate-50 text-slate-600 border-slate-200',
};

const kanbanChip = 'inline-flex min-w-0 max-w-full items-center gap-1 rounded border px-1.5 py-px text-[11px] font-medium leading-4';
const kanbanNeutralChip = cn(kanbanChip, 'border-border/70 bg-background/60 text-muted-foreground');

/**
 * Due-date chip. Rendered on every view so the same card reads the same way in
 * the Due lane and in its own stage column.
 */
function DueChip({
    dueDate,
    nowMs,
    className,
}: {
    dueDate: string | null;
    nowMs: number;
    className?: string;
}) {
    const dueInfo = getTaskDueInfo(dueDate, nowMs);
    if (dueInfo.state === 'none') return null;

    const Icon = dueInfo.state === 'overdue' ? AlertTriangle : CalendarClock;

    return (
        <span
            title={`Due ${dueInfo.fullLabel}`}
            className={cn(
                'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
                dueChipColors[dueInfo.state],
                className,
            )}
        >
            <Icon aria-hidden="true" className="size-3" />
            {dueInfo.label}
        </span>
    );
}

export default function TaskCard({
    task,
    projectId,
    onCompleted,
    view = 'card',
    serialNumber,
    showActionLabel = false,
}: TaskCardProps) {
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [isSubmitSuccessOpen, setIsSubmitSuccessOpen] = useState(false);
    const [submittedFields, setSubmittedFields] = useState<ActionFormSubmittedField[]>([]);
    const [createdAtLabel, setCreatedAtLabel] = useState('');
    const [nowMs, setNowMs] = useState(() => Date.now());

    const formatTaskValue = (key: string, fallbackValue: unknown): string => {
        // display_data often stores plain values (e.g. date serial numbers) while
        // rowData keeps richer cell info. Prefer rowData for the same key, then fallback.
        const candidates: unknown[] = [];
        if (task.displayData && task.rowData && key in task.rowData) {
            candidates.push(task.rowData[key]);
        }
        candidates.push(fallbackValue);

        for (const candidate of candidates) {
            const formatted = formatCellDisplayValue(candidate);
            if (formatted !== '') return formatted;
        }

        return '';
    };

    const handleOpenForm = (e: React.MouseEvent) => {
        e.stopPropagation();
        setIsFormOpen(true);
    };

    const handleContainerOpen = () => {
        setIsFormOpen(true);
    };

    const handleContainerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setIsFormOpen(true);
        }
    };

    const handleFormClose = () => {
        setIsFormOpen(false);
    };

    const handleSubmitSuccess = async (payload?: ActionFormSubmitSuccessPayload) => {
        setSubmittedFields(payload?.submittedFields || []);
        setIsFormOpen(false);
        setIsSubmitSuccessOpen(true);

        try {
            await fetch(`/api/admin/tasks/${task.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ status: 'completed' }),
            });
        } catch (err) {
            console.error('Failed to mark task as completed:', err);
        }
    };

    const handleSuccessModalClose = () => {
        setIsSubmitSuccessOpen(false);
        if (onCompleted) onCompleted();
    };

    const previewEntries: Array<{ key: string; value: string }> = [];
    const dataSource = task.displayData || task.rowData;
    if (dataSource) {
        const entries = Object.entries(dataSource)
            .filter(([key]) => !key.startsWith('_'))
            .slice(0, 3);

        for (const [key, val] of entries) {
            const displayVal = formatTaskValue(key, val);
            if (displayVal !== '') {
                previewEntries.push({
                    key,
                    value: view === 'kanban' ? displayVal : displayVal.slice(0, 50),
                });
            }
        }
    }

    let rowTitle = '';

    const titleSourceData = task.displayData || task.rowData;
    if (titleSourceData) {
        for (const [key, rawVal] of Object.entries(titleSourceData)) {
            if (key.startsWith('_')) continue;

            const formatted = formatTaskValue(key, rawVal);
            if (formatted !== '') {
                rowTitle = formatted.slice(0, 50);
                break;
            }
        }
    }

    const taskTitle = task.title?.trim() || rowTitle;
    const actionTitle = task.workflowName?.trim() || taskTitle || 'Untitled Task';
    const projectLabel = task.projectName?.trim() || 'Unassigned Project';
    const statusLabel = getStatusLabel(task.status);
    const previewText = previewEntries.length > 0
        ? previewEntries.map((entry) => entry.value).join(' | ')
        : actionTitle;
    const kanbanHeaderEntries = previewEntries.slice(0, 2);
    const kanbanDetailEntries = previewEntries.slice(2);
    const [firstPreview, secondPreview] = kanbanHeaderEntries;
    const taskReference = firstPreview && secondPreview && /^[A-Z][A-Z0-9]*[-#_]\d[\w-]*$/i.test(firstPreview.value)
        ? firstPreview.value
        : undefined;
    const kanbanTitle = (taskReference ? secondPreview?.value : kanbanHeaderEntries.map(entry => entry.value).join(' · '))
        || taskTitle || actionTitle;

    const workflowForModal = {
        id: task.workflowId || '',
        name: task.workflowName || 'Task Form',
        description: task.workflowDescription,
        tableName: task.tableName,
        tableId: task.tableId,
        teamName: task.teamName,
        stageNumber: task.stageNumber,
        isActive: task.workflowIsActive ?? true,
        canCreate: true,
        canRead: true,
        canUpdate: true,
        canDelete: false,
        formConfig: task.workflowFormConfig,
    };

    useEffect(() => {
        const tick = () => {
            const now = Date.now();
            setCreatedAtLabel(formatTimeAgo(task.createdAt, now));
            // Keeps the due chip honest across a midnight rollover without a reload.
            setNowMs(now);
        };

        tick();
        const intervalId = window.setInterval(tick, 60000);

        return () => window.clearInterval(intervalId);
    }, [task.createdAt]);

    const content = view === 'list' ? (
        <tr
            role="button"
            tabIndex={0}
            onClick={handleContainerOpen}
            onKeyDown={handleContainerKeyDown}
            className="hover:bg-gray-50 transition-colors group/row cursor-pointer border-b border-gray-200 last:border-b-0"
        >
            <td className="px-4 py-4 align-middle text-[12px] font-semibold text-slate-400 whitespace-nowrap">
                {serialNumber ? `#${serialNumber}` : '-'}
            </td>

            <td className="px-5 py-4 max-w-[300px] align-middle">
                <div className="overflow-hidden text-ellipsis whitespace-nowrap text-[13px] font-semibold text-slate-900">
                    {previewText}
                </div>
            </td>

            <td className="px-5 py-4 align-middle">
                <div className="flex flex-wrap gap-2 items-center">
                    <span className="inline-flex items-center gap-1 rounded-full border border-primary-line bg-primary-soft px-2.5 py-1 text-[11px] font-semibold text-primary">
                        <FileText className="h-3 w-3" />
                        <span className="max-w-[200px] truncate">{actionTitle}</span>
                    </span>
                    <span
                        className={cn(
                            'inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold',
                            statusChipColors[task.status] || statusChipColors.pending,
                        )}
                    >
                        {statusLabel}
                    </span>
                    {task.priority && task.priority !== 'normal' && (
                        <span
                            className={cn(
                                'inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold capitalize',
                                priorityColors[task.priority] || priorityColors.normal,
                            )}
                        >
                            {task.priority}
                        </span>
                    )}
                    <DueChip dueDate={task.dueDate} nowMs={nowMs} />
                </div>
            </td>

            <td className="px-5 py-4 align-middle">
                <div className="max-w-[200px] truncate text-[13px] text-slate-600">
                    {projectLabel}
                </div>
            </td>

            <td className="px-5 py-4 align-middle">
                <div className="flex flex-col gap-0.5">
                    <span className="text-[13px] text-slate-700">
                        {createdAtLabel}
                    </span>
                    <span className="text-[11px] text-slate-400">
                        {formatFullDate(task.createdAt)}
                    </span>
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
            onClick={handleContainerOpen}
            onKeyDown={handleContainerKeyDown}
            className="rounded-xl border border-gray-200 bg-card p-4 transition-all duration-150 active:scale-[0.99] hover:border-slate-300 hover:shadow-sm"
        >
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <div className="mb-2 text-[14px] font-semibold leading-5 text-slate-900">
                        {previewText}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full border border-primary-line bg-primary-soft px-2.5 py-1 text-[11px] font-semibold text-primary">
                            <FileText className="h-3 w-3" />
                            <span className="max-w-[180px] truncate">{actionTitle}</span>
                        </span>
                        <span
                            className={cn(
                                'inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold',
                                statusChipColors[task.status] || statusChipColors.pending,
                            )}
                        >
                            {statusLabel}
                        </span>
                        {task.priority && task.priority !== 'normal' && (
                            <span
                                className={cn(
                                    'inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold capitalize',
                                    priorityColors[task.priority] || priorityColors.normal,
                                )}
                            >
                                {task.priority}
                            </span>
                        )}
                        <DueChip dueDate={task.dueDate} nowMs={nowMs} />
                    </div>
                </div>
                <span className="shrink-0 text-[11px] font-bold text-slate-300">
                    {serialNumber ? `#${serialNumber}` : ''}
                </span>
            </div>

            <div className="mt-3 text-[13px] text-slate-600">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="shrink-0 text-[12px] font-semibold text-slate-400">
                        Project:
                    </span>
                    <span className="truncate text-slate-700">
                        {projectLabel}
                    </span>
                </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3 border-t border-gray-100 pt-3">
                <div className="flex items-center gap-1.5 text-[12px] text-slate-400">
                    <Clock className="h-3.5 w-3.5" />
                    <span>{createdAtLabel}</span>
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
        <article className="relative grid min-w-0 shrink-0 gap-1.5 rounded-lg border border-border/75 bg-card px-2.5 py-2 shadow-sm transition-colors hover:border-primary-line focus-within:border-primary-line motion-reduce:transition-none">
            <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium leading-none text-muted-foreground">
                <span className="inline-flex size-4 shrink-0 items-center justify-center rounded bg-blue-50 text-status-blue">
                    <SquareCheck aria-hidden="true" className="size-3" />
                </span>
                <span className="min-w-0 flex-1 truncate">{taskReference || task.tableName || actionTitle}</span>
                <time dateTime={task.createdAt} title={formatFullDate(task.createdAt)} className="shrink-0 whitespace-nowrap">
                    {createdAtLabel}
                </time>
            </div>
            <h4 className="text-[13px] font-semibold leading-snug text-foreground [overflow-wrap:anywhere]">
                {kanbanTitle}
            </h4>
            <div className="flex min-w-0 flex-wrap items-center gap-1">
                {task.priority && task.priority !== 'normal' && (
                    <span className={cn(kanbanChip, 'capitalize', priorityColors[task.priority] || priorityColors.normal)}>
                        <Signal aria-hidden="true" className="size-3 shrink-0" />
                        {task.priority}
                    </span>
                )}
                <span className={kanbanNeutralChip}>
                    <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', statusBandColors[task.status] || 'bg-muted-foreground')} />
                    {statusLabel}
                </span>
                <DueChip dueDate={task.dueDate} nowMs={nowMs} className={kanbanChip} />
                {showActionLabel && (
                    <span className={kanbanNeutralChip}>
                        <FileText aria-hidden="true" className="size-3 shrink-0 text-primary" />
                        <span className="truncate">{actionTitle}</span>
                    </span>
                )}
                {task.teamName && (
                    <span className={kanbanNeutralChip}>
                        <Users aria-hidden="true" className="size-3 shrink-0" />
                        <span className="truncate">{task.teamName}</span>
                    </span>
                )}
                {kanbanDetailEntries.map(({ key, value }) => (
                    <span key={key} className={kanbanNeutralChip}>
                        <span className="shrink-0 first-letter:uppercase">{key.replaceAll('_', ' ')}</span>
                        <span className="min-w-0 truncate text-foreground">{value}</span>
                    </span>
                ))}
            </div>
            <button
                type="button"
                data-task-card-open
                className="absolute inset-0 cursor-pointer rounded-lg focus-visible:outline-offset-[-2px]"
                aria-label={`Open ${taskReference ? `${taskReference}: ` : ''}${kanbanTitle}`}
                onClick={handleOpenForm}
            />
        </article>
    ) : (
        <div className="premium-card p-0 flex flex-col w-full min-w-0 min-h-[240px] group hover:shadow-2xl hover:translate-y-[-2px] transition-[transform,box-shadow] duration-300 border border-slate-100">
            <div
                className={cn(
                    'relative h-2 w-full rounded-t-xl shrink-0',
                    statusBandColors[task.status] || 'bg-primary',
                )}
            />

            <div className="p-5 flex flex-col flex-grow h-full">
                <div className="flex flex-wrap items-center gap-2 mb-3 shrink-0">
                    <span
                        className={cn(
                            'text-xs font-semibold px-2 py-0.5 rounded-full border',
                            statusChipColors[task.status] || statusChipColors.pending,
                        )}
                    >
                        {statusLabel}
                    </span>
                    {task.priority && task.priority !== 'normal' && (
                        <span
                            className={cn(
                                'text-xs font-semibold px-2 py-0.5 rounded-full border capitalize',
                                priorityColors[task.priority] || priorityColors.normal,
                            )}
                        >
                            {task.priority}
                        </span>
                    )}
                    <DueChip dueDate={task.dueDate} nowMs={nowMs} />
                    <span className="text-xs text-slate-400 ml-auto flex items-center gap-1 shrink-0">
                        <Clock className="w-3 h-3" />
                        {createdAtLabel}
                    </span>
                </div>

                <div className="flex items-start mb-3">
                    <div className="flex-1 min-w-0">
                        <h3 className="text-lg font-black tracking-tight text-slate-950 leading-tight line-clamp-2 mb-1 group-hover:text-primary transition-colors">
                            {actionTitle}
                        </h3>
                        <div className="mt-2 flex flex-wrap gap-2">
                            <div className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600 max-w-full">
                                <FolderOpen className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="font-medium truncate">Project: {projectLabel}</span>
                            </div>
                        </div>
                    </div>
                </div>

                {previewEntries.length > 0 && (
                    <div className="bg-slate-50 rounded-lg p-3 mb-3 space-y-1.5">
                        {previewEntries.map((entry) => (
                            <div key={`${task.id}-${entry.key}`} className="flex items-center gap-2 text-xs">
                                <span className="text-slate-400 font-medium truncate max-w-[80px]">
                                    {entry.key}:
                                </span>
                                <span className="text-slate-700 font-medium truncate">
                                    {entry.value}
                                </span>
                            </div>
                        ))}
                    </div>
                )}

                <div className="mt-auto space-y-3">
                    <div className="flex items-center gap-3 text-xs text-slate-500 border-t border-slate-50 pt-3">
                        {task.teamName && (
                            <div className="flex items-center gap-1.5" title="Assigned Team">
                                <Users className="w-3.5 h-3.5 text-slate-400" />
                                <span className="font-medium truncate max-w-[100px]">{task.teamName}</span>
                            </div>
                        )}
                    </div>

                    <Button
                        onClick={handleOpenForm}
                        className="w-full bg-card text-slate-700 border-2 border-slate-100 shadow-sm hover:bg-slate-50 hover:text-primary hover:border-primary/20 transition-all duration-200 font-semibold group/btn"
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

            <FormViewerModal
                open={isFormOpen}
                onClose={handleFormClose}
                workflow={workflowForModal}
                projectId={projectId}
                taskId={task.id}
                rowId={task.rowId}
                rowData={task.rowData}
                onSubmitSuccess={handleSubmitSuccess}
                readOnly={false}
            />

            <SubmissionSuccessModal
                open={isSubmitSuccessOpen}
                onClose={handleSuccessModalClose}
                submittedFields={submittedFields}
                description="Your task response has been submitted."
            />
        </>
    );
}
