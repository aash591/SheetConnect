import { buildSearchDateCondition, parseSearchDateRange, searchTimeZone } from '@/lib/utils/search-date';
import { parseTaskFilters } from '@/lib/utils/task-search-filters';
import { buildActionFieldSearch, buildRowSearchCondition, getActionSearchFields } from '@/lib/services/sheet-search';
/**
 * Assigned Tasks API
 * Fetches pending/in_progress tasks for the current user
 * 
 * Query params:
 *   page   - Page number (1-indexed, default: 1)
 *   limit  - Items per page (default: 20, max: 100)
 *   search - Search term to filter by task fields and projected row search text
 *   projectId - Optional project filter
 *   sort - Optional task order: due-asc, due-desc, created-asc, created-desc, row-asc, or row-desc
 */
import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tasks } from '@/lib/drizzle/schema/tasks';
import { tableRows } from '@/lib/drizzle/schema/table-rows';
import { tableColumns } from '@/lib/drizzle/schema/table-columns';
import { workflows } from '@/lib/drizzle/schema/workflows';
import { tables } from '@/lib/drizzle/schema/tables';
import { projects } from '@/lib/drizzle/schema/projects';
import { teamMembers, teams } from '@/lib/drizzle/schema/teams';
import { eq, and, inArray, sql, count, or, ilike, isNull, isNotNull, lte } from 'drizzle-orm';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { preprocessRowDataForDisplay } from '@/lib/utils/cell-value';
import { sortActionsByTriggerStep } from '@/lib/utils/action-trigger-order';
import {
    getWorkflowAssignments,
    isUserAssignedToWorkflowAssignments,
} from '@/lib/services/workflow-assignment-service';
import {
    buildSheetRowShell,
    hydrateRowsAcrossTablesFromSparseCells,
} from '@/lib/services/sheet-row-storage';

function buildTaskGroupIdentity(params: {
    projectId: string | null;
    projectName: string | null;
    workflowId: string | null;
    workflowName: string | null;
    taskTitle: string | null;
    stageNumber: number | null;
    actionCreatedAt: Date | null;
}) {
    const projectName = params.projectName?.trim() || 'Unassigned Project';
    const workflowName =
        params.workflowName?.trim() ||
        params.taskTitle?.trim() ||
        'General Tasks';
    const projectKey = params.projectId || projectName;
    const workflowKey = params.workflowId || `${workflowName}:${params.stageNumber ?? 'none'}`;

    return {
        id: `${projectKey}::${workflowKey}`,
        projectId: params.projectId,
        workflowId: params.workflowId,
        projectName,
        workflowName,
        stageNumber: params.stageNumber,
        actionCreatedAt: params.actionCreatedAt,
    };
}

interface TaskGroupSummary {
    id: string;
    projectId: string | null;
    workflowId: string | null;
    projectName: string;
    workflowName: string;
    stageNumber: number | null;
    actionCreatedAt: Date | null;
    totalCount: number;
}

function getNaturalActionOrder(workflowName: string): number {
    const normalizedName = workflowName.trim().toLowerCase();
    const numericPrefix = normalizedName.match(/^(\d+)(?:st|nd|rd|th)?\b/);
    if (numericPrefix) return Number(numericPrefix[1]);

    const ordinalWords: Record<string, number> = {
        first: 1,
        second: 2,
        third: 3,
        fourth: 4,
        fifth: 5,
        sixth: 6,
        seventh: 7,
        eighth: 8,
        ninth: 9,
        tenth: 10,
    };
    const firstWord = normalizedName.split(/\s+/)[0];
    return ordinalWords[firstWord] ?? Number.MAX_SAFE_INTEGER;
}

/**
 * Tasks that are already due are fetched on top of each column's own page, so
 * the client's "Due" lane can never silently miss an overdue card just because
 * it sits deep inside a busy column.
 *
 * The bound is deliberately loose (a day and a half ahead) because the server's
 * timezone need not match the viewer's -- the client re-buckets precisely by the
 * browser's local day, and a few extra rows cost nothing.
 */
const DUE_TASK_LOOKAHEAD_MS = 36 * 60 * 60 * 1000;
const DUE_TASK_FETCH_CAP = 200;

function getTaskOrder(sort: string | null) {
    switch (sort) {
        case 'due-asc':
            return [sql`${tasks.dueDate} ASC NULLS LAST`, sql`${tasks.id} ASC`];
        case 'due-desc':
            return [sql`${tasks.dueDate} DESC NULLS LAST`, sql`${tasks.id} ASC`];
        case 'created-asc':
            return [sql`${tasks.createdAt} ASC`, sql`${tasks.id} ASC`];
        case 'created-desc':
            return [sql`${tasks.createdAt} DESC`, sql`${tasks.id} ASC`];
        case 'row-asc':
            return [
                sql`${tasks.tableId} ASC`,
                sql`${tableRows.sortKey} ASC NULLS LAST`,
                sql`${tableRows.id} ASC`,
                sql`${tasks.id} ASC`,
            ];
        case 'row-desc':
            return [
                sql`${tasks.tableId} ASC`,
                sql`${tableRows.sortKey} DESC NULLS LAST`,
                sql`${tableRows.id} DESC`,
                sql`${tasks.id} ASC`,
            ];
        default:
            return [
                sql`CASE WHEN ${tasks.status} = 'pending' THEN 0 ELSE 1 END`,
                sql`${tasks.createdAt} ASC`,
                sql`${tasks.id} ASC`,
            ];
    }
}

const taskSelectFields = {
    taskId: tasks.id,
    taskStatus: tasks.status,
    taskPriority: tasks.priority,
    taskTitle: tasks.title,
    taskDisplayData: tasks.displayData,
    taskNotes: tasks.taskNotes,
    taskDueDate: tasks.dueDate,
    taskCreatedAt: tasks.createdAt,
    taskStageNumber: tasks.stageNumber,
    rowId: tasks.rowId,
    rowSubmittedWorkflowIds: tableRows.submittedWorkflowIds,
    rowSubmittedAtLatest: tableRows.submittedAtLatest,
    rowSubmittedByLatest: tableRows.submittedByLatest,
    rowSortKey: tableRows.sortKey,
    workflowId: tasks.workflowId,
    workflowName: workflows.name,
    workflowDescription: workflows.description,
    workflowStageNumber: workflows.stageNumber,
    workflowCreatedAt: workflows.createdAt,
    workflowFormConfig: workflows.formConfig,
    workflowIsActive: workflows.isActive,
    tableId: tasks.tableId,
    tableName: tables.displayName,
    projectId: tasks.projectId,
    projectName: projects.name,
    teamId: tasks.assignedTeamId,
    teamName: teams.name,
};

function buildTaskGroupMatcher(group: TaskGroupSummary) {
    const conditions = [];

    if (group.projectId) {
        conditions.push(eq(tasks.projectId, group.projectId));
    } else {
        conditions.push(sql`LOWER(COALESCE(${projects.name}, 'Unassigned Project')) = ${group.projectName.toLowerCase()}`);
    }

    if (group.workflowId) {
        conditions.push(eq(tasks.workflowId, group.workflowId));
    } else {
        conditions.push(sql`LOWER(COALESCE(${workflows.name}, ${tasks.title}, '')) = ${group.workflowName.toLowerCase()}`);
        if (group.stageNumber !== null && Number.isFinite(group.stageNumber)) {
            conditions.push(eq(tasks.stageNumber, group.stageNumber));
        } else {
            conditions.push(isNull(tasks.stageNumber));
        }
    }

    return and(...conditions);
}

/**
 * Distributes a total task limit evenly across workflow groups.
 * Groups with fewer tasks than the equal share get all their tasks;
 * the surplus is redistributed equally among the remaining groups.
 *
 * Example: WF1=10, WF2=18, WF3=2 with limit=20
 *   → equal share = floor(20/3) = 6
 *   → WF3 has 2 < 6, so gets 2. Remaining budget = 18 for 2 groups.
 *   → equal share = floor(18/2) = 9
 *   → WF1 gets 9, WF2 gets 9. Total = 20 ✓
 */
function distributeTasksEvenly(
    groups: TaskGroupSummary[],
    totalLimit: number,
    page: number,
): {
    allocations: Array<{ group: TaskGroupSummary; perPageShare: number; fetchLimit: number; fetchOffset: number }>;
    totalPages: number;
} {
    const totalTasks = groups.reduce((sum, g) => sum + g.totalCount, 0);
    if (totalTasks === 0 || groups.length === 0) {
        return { allocations: [], totalPages: 1 };
    }

    const budget = Math.min(totalLimit, totalTasks);
    const shares: number[] = new Array(groups.length).fill(0);

    // Sort indices by totalCount ascending so small groups are handled first
    const sortedIndices = groups
        .map((_, i) => i)
        .filter(i => groups[i].totalCount > 0)
        .sort((a, b) => groups[a].totalCount - groups[b].totalCount);

    let remaining = budget;
    let unassigned = sortedIndices.length;

    for (const idx of sortedIndices) {
        const equalShare = Math.floor(remaining / unassigned);
        const assigned = Math.min(groups[idx].totalCount, equalShare);
        shares[idx] = assigned;
        remaining -= assigned;
        unassigned--;
    }

    // Distribute any leftover (from floor rounding) one-by-one to largest groups
    if (remaining > 0) {
        const largestFirst = [...sortedIndices].reverse();
        for (const idx of largestFirst) {
            if (remaining <= 0) break;
            if (shares[idx] < groups[idx].totalCount) {
                shares[idx]++;
                remaining--;
            }
        }
    }

    // Total pages = maximum pages any single group needs
    // (small groups exhaust early, so the group with the most pages determines the total)
    const totalPages = shares.reduce((maxPages, share, i) => {
        if (groups[i].totalCount === 0 || share === 0) return maxPages;
        return Math.max(maxPages, Math.ceil(groups[i].totalCount / share));
    }, 1);

    // Compute per-group offset for the requested page
    const allocations = groups.map((group, i) => {
        const perPageShare = shares[i];
        const offset = (page - 1) * perPageShare;
        const pageRemaining = Math.max(0, group.totalCount - offset);
        return {
            group,
            perPageShare,
            fetchLimit: Math.min(perPageShare, pageRemaining),
            fetchOffset: Math.max(0, offset),
        };
    });

    return { allocations, totalPages };
}

export async function GET(request: NextRequest) {
    try {
        const user = await getCurrentUser(request);
        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const db = getDrizzleDB();
        const { searchParams } = new URL(request.url);

        // Parse query params
        const page = Math.max(1, parseInt(searchParams.get('page') || '1'));
        const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20')));
        const searchTerm = searchParams.get('search')?.trim() || '';
        const taskFilters = parseTaskFilters(searchParams.get('filters'));
        if (!taskFilters) {
            return NextResponse.json({ success: false, error: 'Invalid task filters' }, { status: 400 });
        }
        const projectId = searchParams.get('projectId')?.trim() || '';
        const includeGroupTasks = searchParams.get('includeGroupTasks') === 'true';
        const paginateGroupTasks = searchParams.get('paginateGroupTasks') === 'true' && includeGroupTasks;
        const kanbanView = searchParams.get('kanbanView') === 'true' && !includeGroupTasks;
        const taskOrder = getTaskOrder(searchParams.get('sort'));
        const groupedView = (searchParams.get('groupedView') === 'true' || kanbanView) && !includeGroupTasks;
        const groupProjectId = searchParams.get('groupProjectId')?.trim() || '';
        const workflowIdFilter = searchParams.get('workflowId')?.trim() || '';
        const workflowNameFilter = searchParams.get('workflowName')?.trim() || '';
        const stageNumberParam = searchParams.get('stageNumber');
        const stageNumberFilter = stageNumberParam !== null && stageNumberParam !== ''
            ? Number(stageNumberParam)
            : null;
        const offset = (page - 1) * limit;
        const hasSearch = searchTerm.length > 0;
        const dateRange = parseSearchDateRange(searchTerm);
        const timeZone = dateRange ? searchTimeZone(searchParams.get('timeZone')) : 'UTC';
        const likePattern = `%${searchTerm}%`;
        const loweredLikePattern = `%${searchTerm.toLowerCase()}%`;

        const userTeams = await db
            .select({ teamId: teamMembers.teamId })
            .from(teamMembers)
            .where(eq(teamMembers.userId, user.id));

        const userTeamIds = new Set(userTeams.map((team) => team.teamId));

        const sharedConditions = [
            eq(tasks.assignedTo, user.id),
            inArray(tasks.status, ['pending', 'in_progress']),
            ...(projectId ? [eq(tasks.projectId, projectId)] : []),
        ];

        const openWorkflowIds = db
            .selectDistinct({ id: tasks.workflowId })
            .from(tasks)
            .where(and(...sharedConditions, isNotNull(tasks.workflowId)))
            .as('open_workflow_ids');

        // A stage can be part of the trigger chain even when it has no pending task.
        // Use the same per-workflow lookup for visibility checks and grouped ordering.
        const openProjectIds = db
            .selectDistinct({ id: tasks.projectId })
            .from(tasks)
            .where(and(...sharedConditions, isNotNull(tasks.projectId)));
        const workflowRows = await db
            .select({
                id: workflows.id,
                name: workflows.name,
                projectName: sql<string | null>`(select ${projects.name} from ${projects} where ${projects.id} = ${workflows.projectId})`,
                stageNumber: workflows.stageNumber,
                tableId: workflows.tableId,
                createdAt: workflows.createdAt,
                formConfig: workflows.formConfig,
                assignedTeamId: workflows.assignedTeamId,
                openWorkflowId: openWorkflowIds.id,
            })
            .from(workflows)
            .leftJoin(openWorkflowIds, eq(openWorkflowIds.id, workflows.id))
            .where(groupedView
                ? or(
                    isNotNull(openWorkflowIds.id),
                    and(eq(workflows.isActive, true), inArray(workflows.projectId, openProjectIds)),
                )
                : isNotNull(openWorkflowIds.id));

        const staleWorkflowIds = workflowRows
            .filter((workflow) => {
                if (!workflow.openWorkflowId) return false;
                const assignments = getWorkflowAssignments({
                    formConfig: workflow.formConfig,
                    fallbackAssignedTeamId: workflow.assignedTeamId,
                });
                return !isUserAssignedToWorkflowAssignments({ assignments, userId: user.id, userTeamIds });
            })
            .map((workflow) => workflow.id);

        const staleWorkflowSet = new Set(staleWorkflowIds);
        const searchableWorkflows = workflowRows.filter((workflow) =>
            workflow.openWorkflowId && !staleWorkflowSet.has(workflow.id)
        );
        const searchableTableIds = Array.from(new Set(searchableWorkflows.flatMap(({ tableId }) => tableId ? [tableId] : [])));
        const columns = (kanbanView || taskFilters.length > 0) && searchableTableIds.length > 0
            ? await db.select({
                id: tableColumns.id,
                tableId: tableColumns.tableId,
                name: tableColumns.columnName,
                displayName: tableColumns.displayName,
            }).from(tableColumns).where(inArray(tableColumns.tableId, searchableTableIds))
            : [];
        const columnsById = new Map(columns.map((column) => [column.id, column]));
        const filterActions = searchableWorkflows.map(({ id, name, projectName, formConfig, tableId }) => {
            const fields = getActionSearchFields(formConfig, (columnId) => {
                const column = columnsById.get(columnId);
                return column && column.tableId === tableId ? column.displayName || column.name : undefined;
            });
            return { id, name, projectName, fields };
        });
        const filterActionsById = new Map(filterActions.map((action) => [action.id, action]));

        if (staleWorkflowIds.length > 0) {
            const resolvedAt = new Date();
            await db
                .update(tasks)
                .set({
                    status: 'skipped',
                    completedAt: resolvedAt,
                    completionData: {
                        autoResolved: true,
                        resolvedVia: 'workflow_visibility_check',
                        resolvedAt: resolvedAt.toISOString(),
                    },
                    updatedAt: resolvedAt,
                })
                .where(and(...sharedConditions, inArray(tasks.workflowId, staleWorkflowIds)));
        }

        const selectedGroupConditions = [
            ...(groupProjectId ? [eq(tasks.projectId, groupProjectId)] : []),
            ...(workflowIdFilter ? [eq(tasks.workflowId, workflowIdFilter)] : []),
            ...(!workflowIdFilter && workflowNameFilter
                ? [sql`LOWER(COALESCE(${workflows.name}, ${tasks.title}, '')) = ${workflowNameFilter.toLowerCase()}`]
                : []),
            ...(stageNumberFilter !== null && Number.isFinite(stageNumberFilter)
                ? [eq(tasks.stageNumber, stageNumberFilter)]
                : []),
        ];

        const textSearchCondition = hasSearch
            ? or(
                    ilike(tasks.title, likePattern),
                    sql`LOWER(COALESCE(${tasks.displayData}::text, '')) LIKE ${loweredLikePattern}`,
                    ilike(workflows.name, likePattern),
                    ilike(projects.name, likePattern),
                    buildRowSearchCondition(loweredLikePattern, dateRange),
                    ...(dateRange ? [
                        buildSearchDateCondition(tasks.dueDate, dateRange, timeZone),
                        buildSearchDateCondition(tasks.createdAt, dateRange, timeZone),
                    ] : [])
                )
            : undefined;
        const actionConditions = taskFilters.flatMap(({ actionId, fields }) => {
            const action = filterActionsById.get(actionId);
            if (!action) return [];
            return [and(eq(tasks.workflowId, actionId), buildActionFieldSearch(fields, action, {
                term: searchTerm, dateRange, fallback: textSearchCondition,
            }))];
        });
        const searchConditions = taskFilters.length ? [or(...actionConditions) ?? sql`false`] : [textSearchCondition];

        const whereConditions = and(
            ...sharedConditions,
            ...selectedGroupConditions,
            ...searchConditions,
        );
        const groupSummaryConditions = and(
            ...sharedConditions,
            ...searchConditions,
        );

        const totalResult = groupedView || (hasSearch && !includeGroupTasks)
            ? null
            : await db
                .select({ total: count() })
                .from(tasks)
                .leftJoin(tableRows, eq(tasks.rowId, tableRows.id))
                .leftJoin(workflows, eq(tasks.workflowId, workflows.id))
                .leftJoin(projects, eq(tasks.projectId, projects.id))
                .where(whereConditions)
                .then((rows) => rows[0] ?? null);

        const total = totalResult?.total !== undefined && totalResult?.total !== null
            ? Number(totalResult.total)
            : null;
        const totalPages = total === null ? null : Math.ceil(total / limit);

        const groupSummaryRows = await db
            .select({
                projectId: tasks.projectId,
                projectName: projects.name,
                workflowId: tasks.workflowId,
                workflowName: workflows.name,
                taskTitle: tasks.title,
                taskStageNumber: tasks.stageNumber,
                workflowStageNumber: workflows.stageNumber,
                actionCreatedAt: workflows.createdAt,
                total: count(),
            })
            .from(tasks)
            .leftJoin(tableRows, eq(tasks.rowId, tableRows.id))
            .leftJoin(workflows, eq(tasks.workflowId, workflows.id))
            .leftJoin(projects, eq(tasks.projectId, projects.id))
            .where(groupSummaryConditions)
            .groupBy(
                tasks.projectId,
                projects.name,
                tasks.workflowId,
                workflows.name,
                tasks.title,
                tasks.stageNumber,
                workflows.stageNumber,
                workflows.createdAt,
            );

        const groupSummaryMap = new Map<string, TaskGroupSummary>();

        for (const group of groupSummaryRows) {
            const identity = buildTaskGroupIdentity({
                projectId: group.projectId,
                projectName: group.projectName,
                workflowId: group.workflowId,
                workflowName: group.workflowName,
                taskTitle: group.taskTitle,
                stageNumber: group.workflowStageNumber ?? group.taskStageNumber,
                actionCreatedAt: group.actionCreatedAt,
            });
            const existingSummary = groupSummaryMap.get(identity.id);

            if (existingSummary) {
                existingSummary.totalCount += Number(group.total ?? 0);
                continue;
            }

            groupSummaryMap.set(identity.id, {
                ...identity,
                totalCount: Number(group.total ?? 0),
            });
        }

        const workflowRank = new Map<string, number>();
        if (groupedView && groupSummaryMap.size > 1) {
            const orderedWorkflows = sortActionsByTriggerStep(workflowRows, (left, right) =>
                (left.stageNumber ?? Number.MAX_SAFE_INTEGER) - (right.stageNumber ?? Number.MAX_SAFE_INTEGER)
                || getNaturalActionOrder(left.name) - getNaturalActionOrder(right.name)
                || (left.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER) - (right.createdAt?.getTime() ?? Number.MAX_SAFE_INTEGER)
                || left.name.localeCompare(right.name)
                || left.id.localeCompare(right.id)
            );
            orderedWorkflows.forEach((workflow, index) => workflowRank.set(workflow.id, index));
        }

        const groupSummaries = Array.from(groupSummaryMap.values()).sort((left, right) => {
            const projectCompare = left.projectName.localeCompare(right.projectName);
            if (projectCompare !== 0) return projectCompare;

            const leftRank = workflowRank.get(left.workflowId ?? '') ?? Number.MAX_SAFE_INTEGER;
            const rightRank = workflowRank.get(right.workflowId ?? '') ?? Number.MAX_SAFE_INTEGER;
            if (leftRank !== rightRank) return leftRank - rightRank;

            const leftStage = left.stageNumber ?? Number.MAX_SAFE_INTEGER;
            const rightStage = right.stageNumber ?? Number.MAX_SAFE_INTEGER;
            if (leftStage !== rightStage) return leftStage - rightStage;

            const naturalOrderDifference = getNaturalActionOrder(left.workflowName)
                - getNaturalActionOrder(right.workflowName);
            if (naturalOrderDifference !== 0) return naturalOrderDifference;

            const leftCreatedAt = left.actionCreatedAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
            const rightCreatedAt = right.actionCreatedAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
            if (leftCreatedAt !== rightCreatedAt) return leftCreatedAt - rightCreatedAt;

            return left.workflowName.localeCompare(right.workflowName);
        });

        const totalGroupCount = groupSummaries.length;
        const totalTaskCountFromGroups = groupSummaries.reduce((sum, group) => sum + group.totalCount, 0);

        // Pre-compute distribution to get correct total pages
        // (can't use ceil(totalTasks/limit) because small groups exhaust early)
        const distribution = groupedView && !kanbanView && totalGroupCount > 0
            ? distributeTasksEvenly(groupSummaries, limit, page)
            : null;
        const totalPagesForGroupedTasks = distribution?.totalPages ?? 1;
        const effectivePage = groupedView && totalGroupCount > 0
            ? Math.min(page, totalPagesForGroupedTasks)
            : page;
        const effectiveOffset = (effectivePage - 1) * limit;

        // Fetch paginated tasks
        const paginatedTasksQuery = db
            .select({
                // Task fields
                taskId: tasks.id,
                taskStatus: tasks.status,
                taskPriority: tasks.priority,
                taskTitle: tasks.title,
                taskDisplayData: tasks.displayData,
                taskNotes: tasks.taskNotes,
                taskDueDate: tasks.dueDate,
                taskCreatedAt: tasks.createdAt,
                taskStageNumber: tasks.stageNumber,
                // Row data
                rowId: tasks.rowId,
                rowSubmittedWorkflowIds: tableRows.submittedWorkflowIds,
                rowSubmittedAtLatest: tableRows.submittedAtLatest,
                rowSubmittedByLatest: tableRows.submittedByLatest,
                rowSortKey: tableRows.sortKey,
                // Workflow info
                workflowId: tasks.workflowId,
                workflowName: workflows.name,
                workflowDescription: workflows.description,
                workflowStageNumber: workflows.stageNumber,
                workflowCreatedAt: workflows.createdAt,
                workflowFormConfig: workflows.formConfig,
                workflowIsActive: workflows.isActive,
                // Table info
                tableId: tasks.tableId,
                tableName: tables.displayName,
                // Project info
                projectId: tasks.projectId,
                projectName: projects.name,
                // Team info
                teamId: tasks.assignedTeamId,
                teamName: teams.name,
            })
            .from(tasks)
            .leftJoin(tableRows, eq(tasks.rowId, tableRows.id))
            .leftJoin(workflows, eq(tasks.workflowId, workflows.id))
            .leftJoin(tables, eq(tasks.tableId, tables.id))
            .leftJoin(projects, eq(tasks.projectId, projects.id))
            .leftJoin(teams, eq(tasks.assignedTeamId, teams.id))
            .where(whereConditions)
            .orderBy(...taskOrder);

        let rawTasks: any[];
        const supplementalTaskIds: string[] = [];
        let hasNextPage = false;
        let hasPreviousPage = false;
        let responsePage = includeGroupTasks ? 1 : page;
        let responseLimit = includeGroupTasks ? 1 : limit;
        let responseTotal = includeGroupTasks ? 0 : total;
        let responseTotalPages = includeGroupTasks ? 1 : totalPages;
        let responseExactTotal = includeGroupTasks ? true : total !== null;
        let paginationItemType: 'tasks' | 'groups' = 'tasks';

        if (paginateGroupTasks) {
            rawTasks = await paginatedTasksQuery
                .limit(limit + 1)
                .offset(offset);
            hasNextPage = rawTasks.length > limit;
            hasPreviousPage = page > 1;
            responsePage = page;
            responseLimit = limit;
            responseTotal = total;
            responseTotalPages = totalPages;
            responseExactTotal = total !== null;
        } else if (includeGroupTasks) {
            rawTasks = await paginatedTasksQuery;
            responseLimit = Math.max(rawTasks.length, 1);
            responseTotal = rawTasks.length;
        } else if (groupedView) {
            // Even task distribution: distribute the per-page limit
            // evenly across ALL groups, then fetch each group's slice.
            // Re-compute with the capped effectivePage if page was too high
            const allocations = kanbanView
                ? groupSummaries.map((group) => ({
                    group,
                    perPageShare: limit,
                    fetchLimit: Math.min(limit, group.totalCount),
                    fetchOffset: 0,
                }))
                : (effectivePage !== page
                    ? distributeTasksEvenly(groupSummaries, limit, effectivePage).allocations
                    : (distribution ?? distributeTasksEvenly(groupSummaries, limit, effectivePage)).allocations);
            const activeAllocations = allocations.filter(a => a.fetchLimit > 0);

            if (activeAllocations.length === 0) {
                rawTasks = [];
            } else {
                // Fetch each group's slice in parallel — small LIMIT/OFFSET queries
                const groupTaskPromises = activeAllocations.map(allocation =>
                    db
                        .select({
                            taskId: tasks.id,
                            taskStatus: tasks.status,
                            taskPriority: tasks.priority,
                            taskTitle: tasks.title,
                            taskDisplayData: tasks.displayData,
                            taskNotes: tasks.taskNotes,
                            taskDueDate: tasks.dueDate,
                            taskCreatedAt: tasks.createdAt,
                            taskStageNumber: tasks.stageNumber,
                            rowId: tasks.rowId,
                            rowSubmittedWorkflowIds: tableRows.submittedWorkflowIds,
                            rowSubmittedAtLatest: tableRows.submittedAtLatest,
                            rowSubmittedByLatest: tableRows.submittedByLatest,
                            rowSortKey: tableRows.sortKey,
                            workflowId: tasks.workflowId,
                            workflowName: workflows.name,
                            workflowDescription: workflows.description,
                            workflowStageNumber: workflows.stageNumber,
                            workflowCreatedAt: workflows.createdAt,
                            workflowFormConfig: workflows.formConfig,
                            workflowIsActive: workflows.isActive,
                            tableId: tasks.tableId,
                            tableName: tables.displayName,
                            projectId: tasks.projectId,
                            projectName: projects.name,
                            teamId: tasks.assignedTeamId,
                            teamName: teams.name,
                        })
                        .from(tasks)
                        .leftJoin(tableRows, eq(tasks.rowId, tableRows.id))
                        .leftJoin(workflows, eq(tasks.workflowId, workflows.id))
                        .leftJoin(tables, eq(tasks.tableId, tables.id))
                        .leftJoin(projects, eq(tasks.projectId, projects.id))
                        .leftJoin(teams, eq(tasks.assignedTeamId, teams.id))
                        .where(and(
                            ...sharedConditions,
                            ...searchConditions,
                            buildTaskGroupMatcher(allocation.group),
                        ))
                        .orderBy(...taskOrder)
                        .limit(allocation.fetchLimit)
                        .offset(allocation.fetchOffset)
                );

                rawTasks = (await Promise.all(groupTaskPromises)).flat();
            }

            // Top up with every task that is already due (or about to be), so the
            // client's Due lane is complete even when a due card sits past the
            // first page of its column. Merged into the same list the columns are
            // built from, which is what lets one card appear in both places and
            // disappear from both when it is completed.
            if (kanbanView) {
                const alreadyLoadedTaskIds = new Set(rawTasks.map((task) => task.taskId));
                const dueTasks = await db
                    .select(taskSelectFields)
                    .from(tasks)
                    .leftJoin(tableRows, eq(tasks.rowId, tableRows.id))
                    .leftJoin(workflows, eq(tasks.workflowId, workflows.id))
                    .leftJoin(tables, eq(tasks.tableId, tables.id))
                    .leftJoin(projects, eq(tasks.projectId, projects.id))
                    .leftJoin(teams, eq(tasks.assignedTeamId, teams.id))
                    .where(and(
                        ...sharedConditions,
                        ...searchConditions,
                        lte(tasks.dueDate, new Date(Date.now() + DUE_TASK_LOOKAHEAD_MS)),
                    ))
                    .orderBy(sql`${tasks.dueDate} ASC`, sql`${tasks.id} ASC`)
                    .limit(DUE_TASK_FETCH_CAP);

                for (const dueTask of dueTasks) {
                    if (alreadyLoadedTaskIds.has(dueTask.taskId)) continue;
                    alreadyLoadedTaskIds.add(dueTask.taskId);
                    supplementalTaskIds.push(dueTask.taskId);
                    rawTasks.push(dueTask);
                }
            }

            hasNextPage = kanbanView
                ? groupSummaries.some((group) => group.totalCount > limit)
                : effectivePage < totalPagesForGroupedTasks;
            hasPreviousPage = kanbanView ? false : effectivePage > 1;
            responsePage = kanbanView ? 1 : effectivePage;
            responseLimit = limit;
            responseTotal = totalTaskCountFromGroups;
            responseTotalPages = kanbanView ? 1 : totalPagesForGroupedTasks;
            responseExactTotal = true;
            paginationItemType = 'tasks';
        } else {
            rawTasks = await paginatedTasksQuery
                .limit(limit + 1)
                .offset(offset);

            hasNextPage = rawTasks.length > limit;
            hasPreviousPage = page > 1;
        }

        const userTasks = includeGroupTasks || groupedView
            ? (paginateGroupTasks && hasNextPage ? rawTasks.slice(0, limit) : rawTasks)
            : hasNextPage
                ? rawTasks.slice(0, limit)
                : rawTasks;
        const hydratedTaskRows = await hydrateRowsAcrossTablesFromSparseCells({
            db,
            rows: userTasks
                .filter((task) => typeof task.rowId === 'string' && typeof task.tableId === 'string')
                .map((task) => ({
                    tableId: task.tableId,
                    ...buildSheetRowShell({
                        id: task.rowId,
                        sortKey: typeof task.rowSortKey === 'number' ? task.rowSortKey : null,
                        submittedWorkflowIds: task.rowSubmittedWorkflowIds,
                        submittedAtLatest: task.rowSubmittedAtLatest,
                        submittedByLatest: task.rowSubmittedByLatest,
                    }),
                })),
        });

        // Build tableId -> { columnName: dataType } map so date serials in
        // task display_data can still be formatted even when style metadata
        // is not stored in tasks.display_data.
        const tableIds = Array.from(
            new Set(
                userTasks
                    .map((task) => task.tableId)
                    .filter(Boolean)
            )
        ) as string[];

        const columnTypesByTableId = new Map<string, Record<string, string>>();
        if (tableIds.length > 0) {
            const columns = await db
                .select({
                    tableId: tableColumns.tableId,
                    columnName: tableColumns.columnName,
                    dataType: tableColumns.dataType,
                })
                .from(tableColumns)
                .where(inArray(tableColumns.tableId, tableIds));

            for (const column of columns) {
                if (!column.tableId) continue;
                if (!columnTypesByTableId.has(column.tableId)) {
                    columnTypesByTableId.set(column.tableId, {});
                }
                columnTypesByTableId.get(column.tableId)![column.columnName] = column.dataType || '';
            }
        }

        // Transform into a cleaner response
        const taskList = userTasks.map(t => {
            const columnDataTypes = columnTypesByTableId.get(t.tableId);
            const rowData = hydratedTaskRows.get(t.rowId) ?? {};
            // Preprocess date serials in row data so downstream components
            // get human-readable dates (e.g. "01-Jan") instead of raw serials like 46023
            const processedRowData = rowData
                ? preprocessRowDataForDisplay(rowData as Record<string, unknown>, columnDataTypes)
                : rowData;
            const processedDisplayData = t.taskDisplayData
                ? preprocessRowDataForDisplay(t.taskDisplayData as Record<string, unknown>, columnDataTypes)
                : t.taskDisplayData;

            return {
                id: t.taskId,
                status: t.taskStatus,
                priority: t.taskPriority,
                title: t.taskTitle,
                displayData: processedDisplayData,
                notes: t.taskNotes,
                dueDate: t.taskDueDate,
                createdAt: t.taskCreatedAt,
                stageNumber: t.workflowStageNumber ?? t.taskStageNumber,
                rowId: t.rowId,
                rowSortKey: t.rowSortKey,
                rowData: processedRowData,
                workflowId: t.workflowId,
                workflowName: t.workflowName,
                workflowDescription: t.workflowDescription,
                workflowCreatedAt: t.workflowCreatedAt,
                workflowFormConfig: t.workflowFormConfig,
                workflowIsActive: t.workflowIsActive,
                tableId: t.tableId,
                tableName: t.tableName,
                projectId: t.projectId,
                projectName: t.projectName,
                teamId: t.teamId,
                teamName: t.teamName,
            };
        });

        return NextResponse.json({
            success: true,
            data: taskList,
            groupSummaries,
            ...(kanbanView && { supplementalTaskIds, filterActions }),
            pagination: {
                page: includeGroupTasks && !paginateGroupTasks ? 1 : responsePage,
                limit: includeGroupTasks && !paginateGroupTasks ? Math.max(taskList.length, 1) : responseLimit,
                total: includeGroupTasks && !paginateGroupTasks ? taskList.length : responseTotal,
                totalPages: includeGroupTasks && !paginateGroupTasks ? 1 : responseTotalPages,
                hasNextPage,
                hasPreviousPage,
                exactTotal: includeGroupTasks && !paginateGroupTasks ? true : responseExactTotal,
                itemType: includeGroupTasks ? 'tasks' : paginationItemType,
                totalTasks: includeGroupTasks
                    ? (paginateGroupTasks ? responseTotal : taskList.length)
                    : totalTaskCountFromGroups,
                totalGroups: totalGroupCount,
            },
        });
    } catch (error) {
        console.error('Failed to fetch assigned tasks:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch assigned tasks' },
            { status: 500 }
        );
    }
}
