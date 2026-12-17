'use client';

import TeamAssignmentSidebar from '@workflows/workflow/teams/TeamAssignmentSidebar';
import ProjectHeader from '@workflows/ProjectHeader';
import { useParams } from 'next/navigation';
import { useProjectPermissions } from '@/hooks/useProjectPermissions';
import NoAccessEmptyState from '@workflows/NoAccessEmptyState';

export default function TeamsPage() {
    const params = useParams();
    const projectId = params.projectId as string;
    const { can, loading: permissionsLoading } = useProjectPermissions(projectId);

    const canViewTeams = can('teams', 'read');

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
                ) : canViewTeams ? (
                    <TeamAssignmentSidebar projectId={projectId} />
                ) : (
                    <NoAccessEmptyState sectionName="Teams" />
                )}
            </div>
        </div>
    );
}
