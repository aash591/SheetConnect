'use client';

import ActionsSidebar from '@workflows/Actions/ActionsSidebar';
import { useParams } from 'next/navigation';
import { useProjectPermissions } from '@/hooks/useProjectPermissions';
import NoAccessEmptyState from '@workflows/NoAccessEmptyState';

export default function ActionsPage() {
    const params = useParams();
    const projectId = params.projectId as string;
    const { can, loading: permissionsLoading } = useProjectPermissions(projectId);

    const canViewActions = can('actions', 'read');

    return (
        <div className="h-full flex flex-col">
            <div className="flex-1 min-h-0 overflow-hidden motion-safe:animate-fade-in">
                {permissionsLoading ? (
                    <div className="flex items-center justify-center h-full text-sm text-slate-500">
                        Loading permissions...
                    </div>
                ) : canViewActions ? (
                    <ActionsSidebar projectId={projectId} />
                ) : (
                    <NoAccessEmptyState sectionName="Actions" />
                )}
            </div>
        </div>
    );
}
