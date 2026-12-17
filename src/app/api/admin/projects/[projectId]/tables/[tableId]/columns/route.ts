import { NextRequest, NextResponse } from 'next/server';
import { getColumns, addColumnService, reorderColumns } from '@/lib/services/columns-service';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import {
    forbiddenResponse,
    getProjectIdFromTableId,
    requireProjectPermission,
    resolveProjectAccessContext,
} from '@/lib/shared/project-access';
import { hasTeamPermission } from '@/lib/shared/permission-model';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tasks } from '@/lib/drizzle/schema/tasks';
import { workflows } from '@/lib/drizzle/schema/workflows';
import { and, eq } from 'drizzle-orm';

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; tableId: string }> }
) {
    try {
        const { projectId, tableId } = await params;
        if (await getProjectIdFromTableId(tableId) !== projectId) {
            return NextResponse.json({ success: false, error: 'Table not found' }, { status: 404 });
        }
        const user = await getCurrentUser(req);
        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const access = await resolveProjectAccessContext(projectId, user);
        if (!access) {
            return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
        }
        if (!access.canAccess) {
            return forbiddenResponse('Access denied');
        }

        const canReadSheets = access.isOwner
            || access.isSuperAdmin
            || hasTeamPermission(access.permissions, 'sheets', 'read');

        if (!canReadSheets) {
            const taskId = req.nextUrl.searchParams.get('taskId')?.trim() || '';
            const workflowId = req.nextUrl.searchParams.get('workflowId')?.trim() || '';
            const db = getDrizzleDB();

            let isAssigned = false;

            if (taskId) {
                const [task] = await db
                    .select({
                        id: tasks.id,
                        assignedTo: tasks.assignedTo,
                        tableId: tasks.tableId,
                        projectId: tasks.projectId,
                    })
                    .from(tasks)
                    .where(eq(tasks.id, taskId))
                    .limit(1);

                if (
                    task
                    && task.assignedTo === user.id
                    && task.projectId === projectId
                    && task.tableId === tableId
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

                if (workflow && workflow.tableId === tableId) {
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

        const columns = await getColumns(tableId);
        return NextResponse.json({ success: true, data: columns });
    } catch (error) {
        return NextResponse.json({ success: false, error: 'Failed to fetch columns' }, { status: 500 });
    }
}

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; tableId: string }> }
) {
    try {
        const { projectId, tableId } = await params;
        if (await getProjectIdFromTableId(tableId) !== projectId) {
            return NextResponse.json({ success: false, error: 'Table not found' }, { status: 404 });
        }
        const permission = await requireProjectPermission(req, projectId, 'sheets', 'edit');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await req.json();

        if (
            typeof body.relationTableId === 'string'
            && body.relationTableId
            && await getProjectIdFromTableId(body.relationTableId) !== projectId
        ) {
            return NextResponse.json({ success: false, error: 'Related table not found' }, { status: 404 });
        }

        // Build config object from body - this is extensible for any data type
        // The frontend sends all type-specific settings in a flat structure
        // We consolidate them into a config object for storage
        const config: Record<string, unknown> = {};

        // Copy all config-related fields (anything that's not a core column property)
        const coreFields = ['columnName', 'dataType', 'isNullable', 'relationTableId'];
        for (const [key, value] of Object.entries(body)) {
            if (!coreFields.includes(key) && value !== undefined && value !== null) {
                // Handle nested objects like dateValidation, textValidation
                if (typeof value === 'object' && !Array.isArray(value)) {
                    // Flatten nested objects into config
                    for (const [nestedKey, nestedValue] of Object.entries(value as Record<string, unknown>)) {
                        if (nestedValue !== undefined && nestedValue !== null) {
                            config[nestedKey] = nestedValue;
                        }
                    }
                } else {
                    config[key] = value;
                }
            }
        }

        console.log('📝 Creating column:', {
            columnName: body.columnName,
            dataType: body.dataType,
            config: config
        });

        const column = await addColumnService({
            tableId: tableId,
            columnName: body.columnName,
            dataType: body.dataType,
            isNullable: body.isNullable,
            relationTableId: body.relationTableId,
            config: Object.keys(config).length > 0 ? config : undefined,
        });

        return NextResponse.json({ success: true, data: column });
    } catch (error) {
        console.error(error);
        return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Failed to add column' }, { status: 500 });
    }
}

export async function PATCH(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; tableId: string }> }
) {
    try {
        const { projectId, tableId } = await params;
        if (await getProjectIdFromTableId(tableId) !== projectId) {
            return NextResponse.json({ success: false, error: 'Table not found' }, { status: 404 });
        }
        const permission = await requireProjectPermission(req, projectId, 'sheets', 'edit');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await req.json();
        const orderedColumnIds = body?.orderedColumnIds;

        if (!Array.isArray(orderedColumnIds) || orderedColumnIds.some((id) => typeof id !== 'string')) {
            return NextResponse.json(
                { success: false, error: 'orderedColumnIds must be an array of column ids' },
                { status: 400 }
            );
        }

        const reorderedColumns = await reorderColumns(tableId, orderedColumnIds);
        return NextResponse.json({ success: true, data: reorderedColumns });
    } catch (error) {
        console.error('Reorder Columns Error:', error);
        return NextResponse.json(
            { success: false, error: error instanceof Error ? error.message : 'Failed to reorder columns' },
            { status: 500 }
        );
    }
}
