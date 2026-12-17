import { NextRequest, NextResponse } from 'next/server';
import { createReadStream, promises as fs } from 'fs';
import { Readable } from 'stream';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { getProjectTransferJob } from '@/lib/services/project-transfer-jobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ jobId: string }> }) {
    const user = await getCurrentUser(request);
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const { jobId } = await params;
    const job = getProjectTransferJob(jobId);
    if (!job || job.ownerId !== user.id || job.kind !== 'export' || job.state !== 'completed' || !job.filePath) {
        return NextResponse.json({ success: false, error: 'Export file is not available' }, { status: 404 });
    }
    const stat = await fs.stat(job.filePath).catch(() => null);
    if (!stat?.isFile()) return NextResponse.json({ success: false, error: 'Export file has expired' }, { status: 410 });
    const stream = Readable.toWeb(createReadStream(job.filePath));
    return new NextResponse(stream as BodyInit, {
        headers: {
            'Content-Type': 'application/zip',
            'Content-Length': String(stat.size),
            'Content-Disposition': `attachment; filename="${job.fileName || 'project.zip'}"`,
            'Cache-Control': 'private, no-store',
        },
    });
}
