import {
    scheduleProjectTransferJobCleanup,
    updateProjectTransferJob,
} from '@/lib/services/project-transfer-jobs';
import { rebuildProjectTasksFromActions } from '@/lib/services/workflow-trigger-service';

export function startProjectTaskRebuildJob(params: {
    jobId: string;
    projectId: string;
    fallbackUserId: string;
}) {
    setImmediate(() => void runProjectTaskRebuildJob(params));
}

async function runProjectTaskRebuildJob(params: {
    jobId: string;
    projectId: string;
    fallbackUserId: string;
}) {
    try {
        updateProjectTransferJob(params.jobId, {
            state: 'running',
            progress: 1,
            message: 'Loading project Actions...',
        });
        const result = await rebuildProjectTasksFromActions({
            projectId: params.projectId,
            fallbackUserId: params.fallbackUserId,
            onProgress: (progress, message) => {
                updateProjectTransferJob(params.jobId, {
                    progress: Math.max(1, Math.min(99, Math.round(progress * 99))),
                    message,
                });
            },
        });
        updateProjectTransferJob(params.jobId, {
            state: 'completed',
            progress: 100,
            projectId: params.projectId,
            message: `Task rebuild complete. Synced ${result.createdTasks} task${result.createdTasks === 1 ? '' : 's'}.`,
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Task rebuild failed';
        console.error('Project task rebuild failed:', error);
        updateProjectTransferJob(params.jobId, {
            state: 'failed',
            progress: 100,
            message,
            error: message,
        });
    } finally {
        scheduleProjectTransferJobCleanup(params.jobId);
    }
}
