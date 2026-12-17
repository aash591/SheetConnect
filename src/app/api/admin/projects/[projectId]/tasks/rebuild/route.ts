import { NextRequest, NextResponse } from 'next/server';
import { requireProjectPermission } from '@/lib/shared/project-access';
import { createProjectTransferJob } from '@/lib/services/project-transfer-jobs';
import { startProjectTaskRebuildJob } from '@/lib/services/project-task-rebuild-job';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
    try {
        const { projectId } = await params;
        const actionAccess = await requireProjectPermission(request, projectId, 'actions', 'edit');
        if (!actionAccess.ok) return actionAccess.response;
        const sheetAccess = await requireProjectPermission(request, projectId, 'sheets', 'read');
        if (!sheetAccess.ok) return sheetAccess.response;

        const job = createProjectTransferJob('task_rebuild', actionAccess.user.id);
        startProjectTaskRebuildJob({
            jobId: job.id,
            projectId,
            fallbackUserId: actionAccess.access.ownerId || actionAccess.user.id,
        });
        return NextResponse.json({ success: true, jobId: job.id }, { status: 202 });
    } catch (error) {
        console.error('Failed to start task rebuild:', error);
        const message = error instanceof Error ? error.message : 'Failed to start task rebuild';
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
