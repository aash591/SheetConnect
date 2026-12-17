import { and, eq, inArray } from 'drizzle-orm';
import { tasks } from '@/lib/drizzle/schema/tasks';
import { teamMembers } from '@/lib/drizzle/schema/teams';

export interface WorkflowAssignments {
    teamIds: string[];
    memberIds: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function normalizeStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return Array.from(
        new Set(
            value
                .filter((item): item is string => typeof item === 'string')
                .map((item) => item.trim())
                .filter(Boolean)
        )
    );
}

export function getWorkflowAssignments(params: {
    formConfig: unknown;
    fallbackAssignedTeamId?: string | null;
}): WorkflowAssignments {
    const { formConfig, fallbackAssignedTeamId } = params;
    const config = isRecord(formConfig) ? formConfig : null;
    const assignments = config && isRecord(config.assignments) ? config.assignments : null;

    if (!assignments) {
        return {
            teamIds: fallbackAssignedTeamId ? [fallbackAssignedTeamId] : [],
            memberIds: [],
        };
    }

    return {
        teamIds: normalizeStringArray(assignments.teamIds),
        memberIds: normalizeStringArray(assignments.memberIds),
    };
}

export function removeTeamFromWorkflowAssignments(formConfig: unknown, teamId: string): unknown {
    if (!isRecord(formConfig) || !isRecord(formConfig.assignments)) {
        return formConfig;
    }

    const assignments = formConfig.assignments;

    return {
        ...formConfig,
        assignments: {
            ...assignments,
            teamIds: normalizeStringArray(assignments.teamIds).filter((id) => id !== teamId),
            memberIds: normalizeStringArray(assignments.memberIds),
        },
    };
}

export function isUserAssignedToWorkflowAssignments(params: {
    assignments: WorkflowAssignments;
    userId: string;
    userTeamIds: Iterable<string>;
}): boolean {
    const { assignments, userId, userTeamIds } = params;

    if (assignments.memberIds.includes(userId)) {
        return true;
    }

    const teamIdSet = new Set(userTeamIds);
    return assignments.teamIds.some((teamId) => teamIdSet.has(teamId));
}

async function resolveAssignedUserIds(
    db: any,
    assignments: WorkflowAssignments
): Promise<Set<string>> {
    const userIds = new Set(assignments.memberIds);

    if (assignments.teamIds.length === 0) {
        return userIds;
    }

    const teamAssignmentRows = await db
        .select({ userId: teamMembers.userId })
        .from(teamMembers)
        .where(inArray(teamMembers.teamId, assignments.teamIds));

    for (const row of teamAssignmentRows) {
        if (row.userId) {
            userIds.add(row.userId);
        }
    }

    return userIds;
}

export async function reconcileWorkflowAssignmentTasks(params: {
    db: any;
    workflowId: string;
    previousAssignments: WorkflowAssignments;
    nextAssignments: WorkflowAssignments;
    resolvedVia: string;
}): Promise<void> {
    const { db, workflowId, previousAssignments, nextAssignments, resolvedVia } = params;

    const previousUserIds = await resolveAssignedUserIds(db, previousAssignments);
    if (previousUserIds.size === 0) {
        return;
    }

    const nextUserIds = await resolveAssignedUserIds(db, nextAssignments);
    const removedUserIds = Array.from(previousUserIds).filter((userId) => !nextUserIds.has(userId));

    if (removedUserIds.length === 0) {
        return;
    }

    const openTasks = await db
        .select({
            id: tasks.id,
            status: tasks.status,
            completionData: tasks.completionData,
        })
        .from(tasks)
        .where(
            and(
                eq(tasks.workflowId, workflowId),
                inArray(tasks.assignedTo, removedUserIds),
                inArray(tasks.status, ['pending', 'in_progress'])
            )
        );

    if (openTasks.length === 0) {
        return;
    }

    const resolvedAt = new Date();
    const resolvedAtIso = resolvedAt.toISOString();

    for (const task of openTasks) {
        const existingCompletionData =
            task.completionData && typeof task.completionData === 'object' && !Array.isArray(task.completionData)
                ? (task.completionData as Record<string, unknown>)
                : task.completionData !== null && task.completionData !== undefined
                    ? { previousCompletionData: task.completionData }
                    : {};

        await db
            .update(tasks)
            .set({
                status: 'skipped',
                completedAt: resolvedAt,
                completionData: {
                    ...existingCompletionData,
                    autoResolved: true,
                    resolvedVia,
                    resolvedAt: resolvedAtIso,
                    previousStatus: task.status,
                },
                updatedAt: resolvedAt,
            })
            .where(eq(tasks.id, task.id));
    }
}
