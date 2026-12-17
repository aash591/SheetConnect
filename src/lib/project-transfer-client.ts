export interface ProjectTransferJobStatus {
    id: string;
    kind: 'export' | 'import' | 'task_rebuild';
    state: 'queued' | 'running' | 'completed' | 'failed';
    progress: number;
    message: string;
    fileName?: string;
    projectId?: string;
    projectName?: string;
    error?: string;
}

export async function waitForProjectTransferJob(
    jobId: string,
    onProgress: (job: ProjectTransferJobStatus) => void
): Promise<ProjectTransferJobStatus> {
    while (true) {
        const response = await fetch(`/api/admin/project-transfer/jobs/${jobId}`, {
            credentials: 'include',
            cache: 'no-store',
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success) throw new Error(result?.error || 'Unable to read transfer progress');
        const job = result.data as ProjectTransferJobStatus;
        onProgress(job);
        if (job.state === 'completed') return job;
        if (job.state === 'failed') throw new Error(job.error || job.message || 'Project transfer failed');
        await new Promise((resolve) => window.setTimeout(resolve, 650));
    }
}

export function uploadProjectArchive(
    file: File,
    projectName: string,
    onProgress: (progress: number) => void
): Promise<string> {
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('POST', '/api/admin/projects/import');
        request.withCredentials = true;
        request.setRequestHeader('Content-Type', 'application/zip');
        request.setRequestHeader('X-Project-Name', encodeURIComponent(projectName));
        request.upload.onprogress = (event) => {
            if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
        };
        request.onerror = () => reject(new Error('Project archive upload failed'));
        request.onload = () => {
            let result: { success?: boolean; jobId?: string; error?: string } | null = null;
            try {
                result = JSON.parse(request.responseText);
            } catch {
                // Handled by the generic error below.
            }
            if (request.status < 200 || request.status >= 300 || !result?.success || !result.jobId) {
                reject(new Error(result?.error || 'Project archive upload failed'));
                return;
            }
            resolve(result.jobId);
        };
        request.send(file);
    });
}
