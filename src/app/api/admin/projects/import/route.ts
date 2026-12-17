import { NextRequest, NextResponse } from 'next/server';
import { createWriteStream, promises as fs } from 'fs';
import path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { randomUUID } from 'crypto';
import { canUserCreateProjects } from '@/lib/shared/project-access';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { createProjectTransferJob, getProjectTransferTempDir } from '@/lib/services/project-transfer-jobs';
import { startProjectImportJob } from '@/lib/services/project-transfer-archive';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024 * 1024;

export async function POST(request: NextRequest) {
    let zipPath: string | undefined;
    try {
        const user = await getCurrentUser(request);
        if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        if (!await canUserCreateProjects(user)) {
            return NextResponse.json({ success: false, error: 'Missing permission: projects.create' }, { status: 403 });
        }
        if (!request.body) return NextResponse.json({ success: false, error: 'No ZIP file provided' }, { status: 400 });
        const declaredLength = Number(request.headers.get('content-length') || 0);
        if (declaredLength > MAX_ARCHIVE_BYTES) {
            return NextResponse.json({ success: false, error: 'Project archive exceeds the 20 GB limit' }, { status: 413 });
        }

        const tempDirectory = await getProjectTransferTempDir();
        zipPath = path.join(tempDirectory, `${randomUUID()}.upload.zip`);
        let received = 0;
        const limiter = new Transform({
            transform(chunk, _encoding, callback) {
                received += chunk.length;
                callback(received > MAX_ARCHIVE_BYTES ? new Error('Project archive exceeds the 20 GB limit') : null, chunk);
            },
        });
        await pipeline(Readable.fromWeb(request.body as never), limiter, createWriteStream(zipPath, { flags: 'wx' }));

        const encodedName = request.headers.get('x-project-name');
        const requestedName = encodedName ? decodeURIComponent(encodedName).trim().slice(0, 255) : undefined;
        const job = createProjectTransferJob('import', user.id);
        job.filePath = zipPath;
        startProjectImportJob({ jobId: job.id, zipPath, ownerId: user.id, requestedName });
        return NextResponse.json({ success: true, jobId: job.id }, { status: 202 });
    } catch (error) {
        if (zipPath) await fs.unlink(zipPath).catch(() => undefined);
        console.error('Project import upload failed:', error);
        const message = error instanceof Error ? error.message : 'Failed to upload project archive';
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
