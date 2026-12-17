/**
 * Row Data API
 * Fetch a single row's data by row ID
 */
import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tableRows } from '@/lib/drizzle/schema/table-rows';
import { and, eq } from 'drizzle-orm';
import { getHydratedTableRowById } from '@/lib/services/sheet-row-storage';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { forbiddenResponse, getProjectIdFromRowId, resolveProjectAccessContext } from '@/lib/shared/project-access';
import { hasTeamPermission } from '@/lib/shared/permission-model';
import { tasks } from '@/lib/drizzle/schema/tasks';
import { workflows } from '@/lib/drizzle/schema/workflows';

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ rowId: string }> }
) {
    try {
        const { rowId } = await params;
        const user = await getCurrentUser(request);
        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const projectId = await getProjectIdFromRowId(rowId);
        if (!projectId) {
            return NextResponse.json(
                { success: false, error: 'Row not found' },
                { status: 404 }
            );
        }

        const db = getDrizzleDB();
        const access = await resolveProjectAccessContext(projectId, user);
        if (!access) {
            return NextResponse.json(
                { success: false, error: 'Project not found' },
                { status: 404 }
            );
        }
        if (!access.canAccess) {
            return forbiddenResponse('Access denied');
        }

        const row = await getHydratedTableRowById(rowId, db);

        if (!row) {
            return NextResponse.json(
                { success: false, error: 'Row not found' },
                { status: 404 }
            );
        }

        const canReadSheets = access.isOwner
            || access.isSuperAdmin
            || hasTeamPermission(access.permissions, 'sheets', 'read');

        if (!canReadSheets) {
            const taskId = request.nextUrl.searchParams.get('taskId')?.trim() || '';
            const workflowId = request.nextUrl.searchParams.get('workflowId')?.trim() || '';
            let isAssigned = false;

            if (taskId) {
                const [task] = await db
                    .select({
                        id: tasks.id,
                        assignedTo: tasks.assignedTo,
                        rowId: tasks.rowId,
                        projectId: tasks.projectId,
                        tableId: tasks.tableId,
                    })
                    .from(tasks)
                    .where(eq(tasks.id, taskId))
                    .limit(1);

                if (
                    task
                    && task.assignedTo === user.id
                    && task.rowId === rowId
                    && task.projectId === projectId
                    && task.tableId === row.tableId
                ) {
                    isAssigned = true;
                }
            }

            const parseWorkflowConfig = (raw: unknown): Record<string, unknown> | null => {
                if (!raw) return null;
                if (typeof raw === 'string') {
                    try {
                        const parsed = JSON.parse(raw);
                        return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
                    } catch {
                        return null;
                    }
                }
                if (typeof raw === 'object') {
                    return raw as Record<string, unknown>;
                }
                return null;
            };

            if (!isAssigned && workflowId) {
                const [workflow] = await db
                    .select({
                        id: workflows.id,
                        projectId: workflows.projectId,
                        tableId: workflows.tableId,
                        assignedTeamId: workflows.assignedTeamId,
                        formConfig: workflows.formConfig,
                    })
                    .from(workflows)
                    .where(and(eq(workflows.id, workflowId), eq(workflows.projectId, projectId)))
                    .limit(1);

                if (workflow && workflow.tableId === row.tableId) {
                    const cfg = parseWorkflowConfig(workflow.formConfig);
                    const assignments = (cfg?.assignments ?? {}) as { teamIds?: unknown; memberIds?: unknown };
                    const assignedTeamIds = Array.isArray(assignments.teamIds)
                        ? assignments.teamIds.filter((id): id is string => typeof id === 'string')
                        : [];
                    const assignedMemberIds = Array.isArray(assignments.memberIds)
                        ? assignments.memberIds.filter((id): id is string => typeof id === 'string')
                        : [];

                    const isAssignedToMember = assignedMemberIds.includes(user.id);
                    const isAssignedToTeam = access.teamIds.some((teamId) => assignedTeamIds.includes(teamId))
                        || (workflow.assignedTeamId ? access.teamIds.includes(workflow.assignedTeamId) : false);

                    if (isAssignedToMember || isAssignedToTeam) {
                        isAssigned = true;
                    }
                }
            }

            if (!isAssigned) {
                return forbiddenResponse('Missing permission: sheets.read');
            }
        }

        return NextResponse.json({
            success: true,
            data: row,
        });
    } catch (error) {
        console.error('Failed to fetch row data:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch row data' },
            { status: 500 }
        );
    }
}
