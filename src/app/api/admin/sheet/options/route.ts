/**
 * Options Search API
 * Provides paginated and searchable options for select fields
 * Optimized for large option lists
 */

import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { sheetCells, tableColumns } from '@/lib/drizzle/schema';
import { and, eq } from 'drizzle-orm';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { forbiddenResponse, getProjectIdFromTableId, resolveProjectAccessContext } from '@/lib/shared/project-access';
import { hasTeamPermission } from '@/lib/shared/permission-model';
import { tasks } from '@/lib/drizzle/schema/tasks';
import { workflows } from '@/lib/drizzle/schema/workflows';

// Default page size for pagination
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

function extractOptionValue(value: unknown): string | null {
    if (value === null || value === undefined) {
        return null;
    }

    return String(value).trim() === '' ? null : String(value);
}

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);

        // Required parameters
        const tableId = searchParams.get('tableId');
        const columnId = searchParams.get('columnId');

        // Optional parameters
        const search = searchParams.get('search') || '';
        const page = parseInt(searchParams.get('page') || '1', 10);
        const pageSize = Math.min(
            parseInt(searchParams.get('pageSize') || String(DEFAULT_PAGE_SIZE), 10),
            MAX_PAGE_SIZE
        );

        if (!tableId || !columnId) {
            return NextResponse.json(
                { success: false, error: 'tableId and columnId are required' },
                { status: 400 }
            );
        }

        const user = await getCurrentUser(request);
        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const projectId = await getProjectIdFromTableId(tableId);
        if (!projectId) {
            return NextResponse.json(
                { success: false, error: 'Table not found' },
                { status: 404 }
            );
        }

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

        const canReadSheets = access.isOwner
            || access.isSuperAdmin
            || hasTeamPermission(access.permissions, 'sheets', 'read');

        if (!canReadSheets) {
            const taskId = searchParams.get('taskId')?.trim() || '';
            const workflowId = searchParams.get('workflowId')?.trim() || '';
            const db = getDrizzleDB();
            let isAssigned = false;
            let taskRecord: { id: string; assignedTo: string; tableId: string | null; projectId: string; workflowId: string | null } | null = null;

            if (taskId) {
                const [task] = await db
                    .select({
                        id: tasks.id,
                        assignedTo: tasks.assignedTo,
                        tableId: tasks.tableId,
                        projectId: tasks.projectId,
                        workflowId: tasks.workflowId,
                    })
                    .from(tasks)
                    .where(eq(tasks.id, taskId))
                    .limit(1);

                if (task && task.assignedTo === user.id && task.projectId === projectId) {
                    isAssigned = true;
                    taskRecord = task;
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

            const requestedWorkflowId = workflowId || taskRecord?.workflowId || '';
            if (workflowId && taskRecord?.workflowId && workflowId !== taskRecord.workflowId) {
                return forbiddenResponse('Workflow mismatch for requested options');
            }

            let workflowRecord: { id: string; projectId: string | null; tableId: string | null; assignedTeamId: string | null; formConfig: unknown } | null = null;

            if (requestedWorkflowId) {
                const [workflow] = await db
                    .select({
                        id: workflows.id,
                        projectId: workflows.projectId,
                        tableId: workflows.tableId,
                        assignedTeamId: workflows.assignedTeamId,
                        formConfig: workflows.formConfig,
                    })
                    .from(workflows)
                    .where(and(eq(workflows.id, requestedWorkflowId), eq(workflows.projectId, projectId)))
                    .limit(1);

                if (workflow) {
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

                    workflowRecord = workflow;
                }
            }

            if (!isAssigned) {
                return forbiddenResponse('Missing permission: sheets.read');
            }

            if (workflowRecord?.tableId) {
                const workflowColumns = await db
                    .select({ data: tableColumns.data })
                    .from(tableColumns)
                    .where(eq(tableColumns.tableId, workflowRecord.tableId));

                const parseColumnData = (raw: unknown): Record<string, unknown> | null => {
                    if (!raw) return null;
                    if (typeof raw === 'string') {
                        try {
                            const parsed = JSON.parse(raw);
                            return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
                        } catch {
                            return null;
                        }
                    }
                    if (typeof raw === 'object') return raw as Record<string, unknown>;
                    return null;
                };

                const isSourceAllowed = workflowColumns.some((col) => {
                    const raw = parseColumnData(col.data);
                    const cfg = (raw?.config ?? {}) as Record<string, unknown>;
                    return cfg?.dataSourceType === 'table'
                        && cfg?.sourceTableId === tableId
                        && cfg?.sourceColumnId === columnId;
                });

                if (!isSourceAllowed) {
                    // If task is assigned but no matching datasource config, fall back only
                    // when the task row is on the same table as the options source.
                    if (!taskRecord || taskRecord.tableId !== tableId) {
                        return forbiddenResponse('Data source not permitted for this workflow');
                    }
                }
            }
        }

        const db = getDrizzleDB();

        // Get the column info to find the column name
        const [column] = await db
            .select()
            .from(tableColumns)
            .where(eq(tableColumns.id, columnId))
            .limit(1);

        if (!column || column.tableId !== tableId) {
            return NextResponse.json(
                { success: false, error: 'Column not found' },
                { status: 404 }
            );
        }

        const cells = await db
            .select({ textValue: sheetCells.textValue })
            .from(sheetCells)
            .where(and(
                eq(sheetCells.tableId, tableId),
                eq(sheetCells.columnId, columnId),
            ));

        // Extract unique values from the column
        const allValues = new Set<string>();

        for (const cell of cells) {
            const value = extractOptionValue(cell.textValue);
            if (value) {
                allValues.add(value);
            }
        }

        // Convert to array and sort
        let options = Array.from(allValues).sort((a, b) =>
            a.toLowerCase().localeCompare(b.toLowerCase())
        );

        // Apply search filter if provided
        if (search.trim()) {
            const searchLower = search.toLowerCase();
            options = options.filter(opt =>
                opt.toLowerCase().includes(searchLower)
            );
        }

        // Calculate pagination
        const totalCount = options.length;
        const totalPages = Math.ceil(totalCount / pageSize);
        const startIndex = (page - 1) * pageSize;
        const endIndex = startIndex + pageSize;

        // Get paginated results
        const paginatedOptions = options.slice(startIndex, endIndex);

        return NextResponse.json({
            success: true,
            data: {
                options: paginatedOptions,
                pagination: {
                    page,
                    pageSize,
                    totalCount,
                    totalPages,
                    hasMore: page < totalPages,
                }
            }
        });

    } catch (error) {
        console.error('Error fetching options:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch options' },
            { status: 500 }
        );
    }
}
