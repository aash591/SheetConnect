import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { getProjectTransferJob, getPublicProjectTransferJob } from '@/lib/services/project-transfer-jobs';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ jobId: string }> }) {
    const user = await getCurrentUser(request);
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const { jobId } = await params;
    const job = getProjectTransferJob(jobId);
    if (!job || job.ownerId !== user.id) {
        return NextResponse.json({ success: false, error: 'Transfer job not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: getPublicProjectTransferJob(job) }, {
        headers: { 'Cache-Control': 'no-store' },
    });
}
