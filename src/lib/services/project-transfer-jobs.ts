import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

export type ProjectTransferJobKind = 'export' | 'import' | 'task_rebuild';
export type ProjectTransferJobState = 'queued' | 'running' | 'completed' | 'failed';

export interface ProjectTransferJob {
    id: string;
    kind: ProjectTransferJobKind;
    ownerId: string;
    state: ProjectTransferJobState;
    progress: number;
    message: string;
    createdAt: number;
    updatedAt: number;
    filePath?: string;
    fileName?: string;
    projectId?: string;
    projectName?: string;
    error?: string;
}

declare global {
    var __sheetconnectProjectTransferJobs: Map<string, ProjectTransferJob> | undefined;
}

const jobs = globalThis.__sheetconnectProjectTransferJobs
    ?? (globalThis.__sheetconnectProjectTransferJobs = new Map<string, ProjectTransferJob>());
const JOB_TTL_MS = 2 * 60 * 60 * 1000;

export async function getProjectTransferTempDir(): Promise<string> {
    const directory = path.join(os.tmpdir(), 'sheetconnect-project-transfer');
    await fs.mkdir(directory, { recursive: true });
    return directory;
}

export function createProjectTransferJob(kind: ProjectTransferJobKind, ownerId: string): ProjectTransferJob {
    const now = Date.now();
    const job: ProjectTransferJob = {
        id: randomUUID(),
        kind,
        ownerId,
        state: 'queued',
        progress: 0,
        message: kind === 'export'
            ? 'Preparing export...'
            : kind === 'import'
                ? 'Preparing import...'
                : 'Preparing task rebuild...',
        createdAt: now,
        updatedAt: now,
    };
    jobs.set(job.id, job);
    return job;
}

export function updateProjectTransferJob(
    jobId: string,
    update: Partial<Omit<ProjectTransferJob, 'id' | 'ownerId' | 'kind' | 'createdAt'>>
): ProjectTransferJob | null {
    const job = jobs.get(jobId);
    if (!job) return null;
    Object.assign(job, update, { updatedAt: Date.now() });
    return job;
}

export function getProjectTransferJob(jobId: string): ProjectTransferJob | null {
    return jobs.get(jobId) || null;
}

export function getPublicProjectTransferJob(job: ProjectTransferJob) {
    return {
        id: job.id,
        kind: job.kind,
        state: job.state,
        progress: job.progress,
        message: job.message,
        fileName: job.state === 'completed' && job.kind === 'export' ? job.fileName : undefined,
        projectId: job.state === 'completed' && job.kind === 'import' ? job.projectId : undefined,
        projectName: job.state === 'completed' && job.kind === 'import' ? job.projectName : undefined,
        error: job.state === 'failed' ? job.error : undefined,
    };
}

export function scheduleProjectTransferJobCleanup(jobId: string) {
    const timer = setTimeout(async () => {
        const job = jobs.get(jobId);
        jobs.delete(jobId);
        if (job?.filePath) {
            await fs.unlink(job.filePath).catch(() => undefined);
        }
    }, JOB_TTL_MS);
    timer.unref?.();
}
