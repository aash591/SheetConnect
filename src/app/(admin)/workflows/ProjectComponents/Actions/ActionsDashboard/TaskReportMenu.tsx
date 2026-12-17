'use client';

import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { ChevronDown, FileSpreadsheet, LoaderCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import type { TaskReport } from './task-report-workbook';

interface ReportAction {
    id: string;
    name: string;
    projectId?: string | null;
    projectName?: string | null;
}

type ReportType = 'today' | 'completed' | 'pending';

const reports = [
    { type: 'today', label: "Today's report", hint: 'Completed today and due or overdue' },
    { type: 'completed', label: 'All completed tasks', hint: 'Across your assigned actions' },
    { type: 'pending', label: 'All pending tasks' },
] as const;

const itemClass = 'cursor-pointer rounded px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-muted';

export default function TaskReportMenu({ projectId, actions }: { projectId?: string; actions: ReportAction[] }) {
    const requestInProgress = useRef(false);
    const [busy, setBusy] = useState(false);
    const toast = useToast();
    const options = actions.filter(action => !projectId || action.projectId === projectId);

    const download = async (type: ReportType, label: string, action?: ReportAction) => {
        if (requestInProgress.current) return;
        requestInProgress.current = true;
        setBusy(true);
        try {
            const params = new URLSearchParams({
                report: type,
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            });
            const reportProjectId = projectId ?? action?.projectId;
            if (reportProjectId) params.set('projectId', reportProjectId);
            if (action) params.set('workflowId', action.id);

            const response = await fetch(`/api/admin/tasks/report?${params}`, { cache: 'no-store' });
            if (!response.ok) {
                if (response.status === 401) toast.error('Sign in again to export tasks.');
                else toast.error('Could not load the task report. Try again.');
                return;
            }
            const report: TaskReport = await response.json();
            if (!report.rows.length) {
                toast.info('No tasks match this report.');
                return;
            }

            const { downloadTaskWorkbook } = await import('./task-report-workbook');
            await downloadTaskWorkbook(report, label);
        } catch {
            toast.error('Could not create the Excel report. Try again.');
        } finally {
            requestInProgress.current = false;
            setBusy(false);
        }
    };

    return (
        <Dropdown.Root modal={false}>
            <Dropdown.Trigger asChild>
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label="Export Excel"
                    aria-disabled={busy}
                    aria-busy={busy}
                    className="shrink-0 gap-1.5 bg-card px-2 hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring focus-visible:ring-0 aria-disabled:cursor-wait sm:px-3"
                    onPointerDown={event => { if (busy) event.preventDefault(); }}
                    onKeyDown={event => { if (busy && ['Enter', ' ', 'ArrowDown'].includes(event.key)) event.preventDefault(); }}
                >
                    {busy
                        ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
                        : <FileSpreadsheet className="size-4 text-primary" aria-hidden="true" />}
                    <span><span className="hidden sm:inline">Export </span>Excel</span>
                    <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
                </Button>
            </Dropdown.Trigger>
            <Dropdown.Portal>
                <Dropdown.Content
                    align="end"
                    sideOffset={4}
                    collisionPadding={8}
                    className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] w-64 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border border-border bg-card p-1 text-foreground shadow-md"
                >
                    {reports.map(report => (
                        <Dropdown.Item key={report.type} className={itemClass} onSelect={() => void download(report.type, report.label)}>
                            {report.label}
                            {'hint' in report && <span className="block text-xs text-muted-foreground">{report.hint}</span>}
                        </Dropdown.Item>
                    ))}
                    {options.length > 0 && (
                        <>
                            <Dropdown.Separator className="my-1 border-t border-border" />
                            <Dropdown.Group aria-label="Pending by action">
                                <Dropdown.Label className="px-2.5 py-1 text-xs font-medium text-muted-foreground">Pending by action</Dropdown.Label>
                                {options.map(action => (
                                    <Dropdown.Item
                                        key={action.id}
                                        className={itemClass}
                                        onSelect={() => void download('pending', `Pending tasks - ${action.name}`, action)}
                                    >
                                        {action.name}
                                        {!projectId && action.projectName && (
                                            <span className="block text-xs text-muted-foreground">{action.projectName}</span>
                                        )}
                                    </Dropdown.Item>
                                ))}
                            </Dropdown.Group>
                        </>
                    )}
                </Dropdown.Content>
            </Dropdown.Portal>
        </Dropdown.Root>
    );
}
