'use client';

import { useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { UniverSheet } from '@workflows/grid';
import { useParams } from 'next/navigation';
import { Download } from 'lucide-react';
import { ExportDialog } from '@/components/ui/ExportDialog';
import { useProjectPermissions } from '@/hooks/useProjectPermissions';
import { ProjectHeaderActionsContext } from '@/lib/admin/ProjectHeaderTargetContext';
import NoAccessEmptyState from '@workflows/NoAccessEmptyState';

export default function ProjectPage() {
    const params = useParams();
    const projectId = params.projectId as string;
    const [showExportDialog, setShowExportDialog] = useState(false);
    const headerActions = useContext(ProjectHeaderActionsContext);
    const { can, loading: permissionsLoading } = useProjectPermissions(projectId);

    if (!projectId) return null;

    const handleExport = async (dateFrom: string, dateTo: string) => {
        // Build the export URL with optional date range params
        const url = new URL(`/api/admin/sheet/export/${projectId}`, window.location.origin);
        if (dateFrom) url.searchParams.set('dateFrom', dateFrom);
        if (dateTo) url.searchParams.set('dateTo', dateTo);

        // Fetch as blob and trigger download
        const response = await fetch(url.toString(), { credentials: 'include' });

        if (!response.ok) {
            const errorData = await response.json().catch(() => null);
            throw new Error(errorData?.error || 'Export failed');
        }

        const blob = await response.blob();
        const downloadUrl = window.URL.createObjectURL(blob);

        // Extract filename from Content-Disposition header or use fallback
        const disposition = response.headers.get('Content-Disposition');
        let filename = `Export_${new Date().toISOString().slice(0, 10)}.xlsx`;
        if (disposition) {
            const match = disposition.match(/filename="(.+)"/);
            if (match) filename = match[1];
        }

        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(downloadUrl);

        setShowExportDialog(false);
    };

    const canViewSheets = can('sheets', 'read');
    const canViewActions = can('actions', 'read');
    const canViewCharts = can('charts', 'read');
    const canViewTeams = can('teams', 'read');
    const canViewProject = can('projects', 'read');

    const hasAnyTabAccess = canViewSheets || canViewActions || canViewCharts || canViewTeams;
    const isProjectOnly = !permissionsLoading && canViewProject && !hasAnyTabAccess;

    return (
        <div className="h-full flex flex-col">
            {headerActions && canViewSheets && createPortal(
                    <button
                        onClick={() => setShowExportDialog(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-card border border-slate-200 rounded-md hover:bg-emerald-50 hover:text-status-emerald hover:border-emerald-200 transition-all duration-200 shadow-sm"
                        title="Export all sheets to Excel"
                    >
                        <Download className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Export Excel</span>
                    </button>,
                headerActions,
            )}
            <div className="flex-1 min-h-0 overflow-hidden motion-safe:animate-fade-in">
                {permissionsLoading ? (
                    <div className="flex items-center justify-center h-full text-sm text-slate-500">
                        Loading permissions...
                    </div>
                ) : !hasAnyTabAccess ? (
                    <NoAccessEmptyState noSectionsAtAll={!isProjectOnly} projectOnly={isProjectOnly} />
                ) : canViewSheets ? (
                    <UniverSheet key={projectId} projectId={projectId} />
                ) : (
                    <NoAccessEmptyState sectionName="Data Sheet" />
                )}
            </div>

            <ExportDialog
                isOpen={showExportDialog}
                onClose={() => setShowExportDialog(false)}
                onExport={handleExport}
                title="Export Project to Excel"
                dateRangeLabel="Filter by Date Range (Optional)"
                currentFilters={[
                    { label: 'Scope', value: 'All sheets in this project' },
                ]}
            />
        </div>
    );
}
