import { NextRequest, NextResponse } from 'next/server';
import { normalizeProjectTransferOptions } from '@/lib/services/project-transfer-service';
import type { ProjectTransferOptions } from '@/lib/project-transfer-types';
import { requireProjectPermission } from '@/lib/shared/project-access';
import { createProjectTransferJob } from '@/lib/services/project-transfer-jobs';
import { startProjectExportJob } from '@/lib/services/project-transfer-archive';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
    try {
        const { projectId } = await params;
        const body = await request.json().catch(() => ({}));
        const options = normalizeProjectTransferOptions((body?.options || {}) as Partial<ProjectTransferOptions>);
        const projectAccess = await requireProjectPermission(request, projectId, 'projects', 'read');
        if (!projectAccess.ok) return projectAccess.response;

        const permissionChecks: Array<[boolean, 'sheets' | 'actions' | 'charts' | 'teams']> = [
            [Boolean(options.sheetStructure || options.data || options.attachments || options.actionStructure || options.charts), 'sheets'],
            [options.actionStructure, 'actions'],
            [options.charts, 'charts'],
            [options.teamStructure, 'teams'],
        ];
        for (const [required, scope] of permissionChecks) {
            if (!required) continue;
            const permission = await requireProjectPermission(request, projectId, scope, 'read');
            if (!permission.ok) return permission.response;
        }

        const job = createProjectTransferJob('export', projectAccess.user.id);
        startProjectExportJob({ jobId: job.id, projectId, options });
        return NextResponse.json({ success: true, jobId: job.id }, { status: 202 });
    } catch (error) {
        console.error('Project export failed:', error);
        const message = error instanceof Error ? error.message : 'Failed to start project export';
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
