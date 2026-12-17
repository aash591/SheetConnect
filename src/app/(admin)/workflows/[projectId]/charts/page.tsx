'use client';

import ChartsSidebar from '@workflows/Charts/ChartsDashboard/ChartsSidebar';
import ProjectHeader from '@workflows/ProjectHeader';
import { useParams } from 'next/navigation';
import { useProjectPermissions } from '@/hooks/useProjectPermissions';
import NoAccessEmptyState from '@workflows/NoAccessEmptyState';

export default function ChartsPage() {
    const params = useParams();
    const projectId = params.projectId as string;
    const { can, loading: permissionsLoading } = useProjectPermissions(projectId);

    const canViewCharts = can('charts', 'read');

    return (
        <div className="h-full flex flex-col">
            <ProjectHeader
                projectId={projectId}
            />
            <div className="flex-1 min-h-0 overflow-hidden animate-fade-in">
                {permissionsLoading ? (
                    <div className="flex items-center justify-center h-full text-sm text-slate-500">
                        Loading permissions...
                    </div>
                ) : canViewCharts ? (
                    <ChartsSidebar projectId={projectId} />
                ) : (
                    <NoAccessEmptyState sectionName="Charts" />
                )}
            </div>
        </div>
    );
}
