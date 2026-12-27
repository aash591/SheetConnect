import { buildSearchDateCondition, parseSearchDateRange, searchTimeZone } from '@/lib/utils/search-date';
import { parseTaskFilters } from '@/lib/utils/task-search-filters';
import { buildActionFieldSearch, buildRowSearchCondition, getActionSearchFields } from '@/lib/services/sheet-search';
/**
 * GET /api/admin/submissions/mine
 * Fetches rows submitted by the current user across all workflows they have access to.
 * Supports keyset pagination, search, and workflow filtering.
 *
 * Query params:
 *   cursor     - Base64url cursor for the next page
 *   limit      - Items per page (default: 20, max: 100)
 *   search     - Search term to filter by row data values
 *   workflowId - Filter by specific workflow ID
 *   projectId  - Filter by project
 */

import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { sheetCells } from '@/lib/drizzle/schema/sheet-cells';
import { tableRows, workflows, tables, projects, tableColumns } from '@/lib/drizzle/schema';
import { teamMembers } from '@/lib/drizzle/schema/teams';
import { and, asc, count, desc, eq, or, sql } from 'drizzle-orm';
import { getCurrentUser, hasMinRole } from '@/lib/shared/get-current-user';
import {
    buildSheetRowShell,
    buildTableRowOrderExpression,
    FALLBACK_SHEET_ROW_INDEX,
    hydrateRowsAcrossTablesFromSparseCells,
} from '@/lib/services/sheet-row-storage';
import { preprocessRowDataForDisplay } from '@/lib/utils/cell-value';
import { sortActionsByTriggerStep } from '@/lib/utils/action-trigger-order';

type SubmissionSortKey =
    | 'submitted_desc'
    | 'submitted_asc'
    | 'created_desc'
    | 'created_asc'
    | 'row_order_asc'
    | 'row_order_desc';

interface SubmissionCursorPayload {
    sortKey: SubmissionSortKey;
    sortValue: string | number;
    rowId: string;
}

interface WorkflowMeta {
    workflowId: string;
    workflowName: string;
    workflowDescription: string | null;
    stageNumber: number | null;
    tableId: string;
    tableName: string;
    projectId: string | null;
    projectName: string;
    allowEditAfterSubmit: boolean;
    allowTeamMemberEdit: boolean;
    formConfig: unknown;
    previewFieldKeys: string[];
}

interface SubmissionWorkflowDetail {
    workflowId: string;
    workflowName: string;
    workflowDescription: string | null;
    stageNumber: number | null;
    allowEditAfterSubmit: boolean;
    formConfig: unknown;
    previewFieldKeys: string[];
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEFAULT_SORT_KEY: SubmissionSortKey = 'submitted_desc';
const VALID_SORT_KEYS = new Set<SubmissionSortKey>([
    'submitted_desc',
    'submitted_asc',
    'created_desc',
    'created_asc',
    'row_order_asc',
    'row_order_desc',
]);
const FALLBACK_ROW_INDEX = FALLBACK_SHEET_ROW_INDEX;
const rowOrderExpression = buildTableRowOrderExpression(FALLBACK_ROW_INDEX);

function buildHasCellsCondition() {
    return sql`EXISTS (
        SELECT 1
        FROM ${sheetCells}
        WHERE ${sheetCells.rowId} = ${tableRows.id}
    )`;
}

function toDbRows<T>(result: unknown): T[] {
    if (Array.isArray(result)) {
        return result as T[];
    }

    if (result && typeof result === 'object' && 'rows' in result) {
        const rows = (result as { rows?: unknown }).rows;
        if (Array.isArray(rows)) {
            return rows as T[];
        }
    }

    return [];
}

function buildUuidArraySql(values: string[]) {
    if (values.length === 0) {
        return sql`ARRAY[]::uuid[]`;
    }

    return sql`ARRAY[${sql.join(values.map((value) => sql`${value}::uuid`), sql`, `)}]::uuid[]`;
}

function isSubmissionSortKey(value: string | null): value is SubmissionSortKey {
    return value !== null && VALID_SORT_KEYS.has(value as SubmissionSortKey);
}

function encodeSubmissionCursor(payload: SubmissionCursorPayload): string {
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeSubmissionCursor(cursor: string): SubmissionCursorPayload | null {
    try {
        const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
        const parsed = JSON.parse(decoded) as Partial<SubmissionCursorPayload>;

        if (!parsed || typeof parsed !== 'object') {
            return null;
        }

        const parsedSortKey = typeof parsed.sortKey === 'string' ? parsed.sortKey : null;

        if (!isSubmissionSortKey(parsedSortKey)
            || typeof parsed.rowId !== 'string') {
            return null;
        }

        if (!UUID_REGEX.test(parsed.rowId)) {
            return null;
        }

        if (parsedSortKey === 'row_order_asc' || parsedSortKey === 'row_order_desc') {
            if (typeof parsed.sortValue !== 'number' || !Number.isFinite(parsed.sortValue)) {
                return null;
            }

            return {
                sortKey: parsedSortKey,
                sortValue: parsed.sortValue,
                rowId: parsed.rowId,
            };
        }

        if (typeof parsed.sortValue !== 'string') {
            return null;
        }

        const sortValueDate = new Date(parsed.sortValue);
        if (Number.isNaN(sortValueDate.getTime())) {
            return null;
        }

        return {
            sortKey: parsedSortKey,
            sortValue: sortValueDate.toISOString(),
            rowId: parsed.rowId,
        };
    } catch {
        return null;
    }
}

function buildEmptyPagination(limit: number) {
    return {
        limit,
        total: 0 as number | null,
        totalPages: 0 as number | null,
        hasNextPage: false,
        hasPreviousPage: false,
        nextCursor: null as string | null,
        exactTotal: true,
    };
}

export async function GET(request: NextRequest) {
    try {
        const user = await getCurrentUser(request);
        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const db = getDrizzleDB();
        const isAdmin = hasMinRole(user.role, 'admin');
        const { searchParams } = new URL(request.url);

        const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20', 10)));
        const searchTerm = searchParams.get('search')?.trim() || '';
        const filters = parseTaskFilters(searchParams.get('filters'));
        if (!filters) {
            return NextResponse.json({ success: false, error: 'Invalid submission filters' }, { status: 400 });
        }
        const includeFilterActions = searchParams.get('includeFilterActions') === 'true';
        const hasSearch = searchTerm.length > 0;
        const dateRange = parseSearchDateRange(searchTerm);
        const timeZone = dateRange ? searchTimeZone(searchParams.get('timeZone')) : 'UTC';
        const loweredLikePattern = `%${searchTerm.toLowerCase()}%`;
        const filterWorkflowId = searchParams.get('workflowId') || '';
        const filterProjectId = searchParams.get('projectId')?.trim() || '';
        const sortKey = isSubmissionSortKey(searchParams.get('sort'))
            ? (searchParams.get('sort') as SubmissionSortKey)
            : DEFAULT_SORT_KEY;
        const cursorParam = searchParams.get('cursor')?.trim() || '';
        const cursor = cursorParam ? decodeSubmissionCursor(cursorParam) : null;

        if (cursorParam && (!cursor || cursor.sortKey !== sortKey)) {
            return NextResponse.json(
                { success: false, error: 'Invalid cursor' },
                { status: 400 }
            );
        }

        const [userTeamRows, allWorkflows] = await Promise.all([
            db
                .select({ teamId: teamMembers.teamId })
                .from(teamMembers)
                .where(eq(teamMembers.userId, user.id)),
            db
                .select({
                    id: workflows.id,
                    name: workflows.name,
                    description: workflows.description,
                    stageNumber: workflows.stageNumber,
                    tableId: workflows.tableId,
                    formConfig: workflows.formConfig,
                    projectId: workflows.projectId,
                    isActive: workflows.isActive,
                })
                .from(workflows)
                .where(eq(workflows.isActive, true)),
        ]);

        const userTeamIds = userTeamRows.map((row) => row.teamId);
        const allWorkflowsById = new Map(allWorkflows.map((workflow) => [workflow.id, workflow]));

        const assignedWorkflows = allWorkflows.filter((workflow) => {
            const config = workflow.formConfig as Record<string, any> | null;
            if (!config?.assignments) return false;

            const assignedTeamIds: string[] = Array.isArray(config.assignments.teamIds)
                ? config.assignments.teamIds
                : [];
            const assignedMemberIds: string[] = Array.isArray(config.assignments.memberIds)
                ? config.assignments.memberIds
                : [];

            if (assignedMemberIds.includes(user.id)) return true;
            if (userTeamIds.some((teamId) => assignedTeamIds.includes(teamId))) return true;

            return false;
        });

        if (assignedWorkflows.length === 0) {
            return NextResponse.json({
                success: true,
                data: {
                    entries: [],
                    pagination: buildEmptyPagination(limit),
                    summaryTotal: 0,
                    workflows: [],
                },
            });
        }

        const projectScopedWorkflows = filterProjectId
            ? assignedWorkflows.filter((workflow) => workflow.projectId === filterProjectId)
            : assignedWorkflows;

        const targetWorkflows = filterWorkflowId
            ? projectScopedWorkflows.filter((workflow) => workflow.id === filterWorkflowId)
            : projectScopedWorkflows;

        if (targetWorkflows.length === 0) {
            return NextResponse.json({
                success: true,
                data: {
                    entries: [],
                    pagination: buildEmptyPagination(limit),
                    summaryTotal: 0,
                    workflows: [],
                },
            });
        }

        const workflowMeta: Record<string, WorkflowMeta> = {};
        const metadataWorkflows = includeFilterActions ? projectScopedWorkflows : targetWorkflows;
        const tableIds = Array.from(new Set(metadataWorkflows.map((workflow) => workflow.tableId).filter(Boolean))) as string[];
        const projectIds = Array.from(new Set(metadataWorkflows.map((workflow) => workflow.projectId).filter(Boolean))) as string[];

        const [tableInfoRows, projectInfoRows, tableColumnRows] = await Promise.all([
            tableIds.length > 0
                ? db
                    .select({ id: tables.id, displayName: tables.displayName })
                    .from(tables)
                    .where(sql`${tables.id} IN (${sql.join(tableIds.map((id) => sql`${id}`), sql`, `)})`)
                : Promise.resolve([] as Array<{ id: string; displayName: string | null }>),
            projectIds.length > 0
                ? db
                    .select({ id: projects.id, name: projects.name })
                    .from(projects)
                    .where(sql`${projects.id} IN (${sql.join(projectIds.map((id) => sql`${id}`), sql`, `)})`)
                : Promise.resolve([] as Array<{ id: string; name: string }>),
            tableIds.length > 0
                ? db
                    .select({
                        id: tableColumns.id,
                        tableId: tableColumns.tableId,
                        columnName: tableColumns.columnName,
                        displayName: tableColumns.displayName,
                    })
                    .from(tableColumns)
                    .where(sql`${tableColumns.tableId} IN (${sql.join(tableIds.map((id) => sql`${id}`), sql`, `)})`)
                : Promise.resolve([] as Array<{ id: string; tableId: string | null; columnName: string; displayName: string | null }>),
        ]);

        const tableInfoMap: Record<string, string> = {};
        const projectInfoMap: Record<string, string> = {};
        const tableColumnNameMap = new Map<string, string>();
        const tableColumnLabelMap = new Map<string, string>();
        tableInfoRows.forEach((row) => {
            tableInfoMap[row.id] = row.displayName || '';
        });
        projectInfoRows.forEach((row) => {
            projectInfoMap[row.id] = row.name;
        });
        tableColumnRows.forEach((row) => {
            if (row.tableId) {
                tableColumnNameMap.set(`${row.tableId}:${row.id}`, row.columnName);
                tableColumnLabelMap.set(`${row.tableId}:${row.id}`, row.displayName || row.columnName);
            }
        });

        for (const workflow of targetWorkflows) {
            if (!workflow.tableId) continue;

            const config = workflow.formConfig as Record<string, any> | null;
            const previewFieldKeys = Array.isArray(config?.fields)
                ? config.fields
                    .map((field: Record<string, unknown>) => {
                        const fieldId = typeof field?.columnId === 'string'
                            ? field.columnId
                            : typeof field?.id === 'string'
                                ? field.id
                                : null;
                        return fieldId ? tableColumnNameMap.get(`${workflow.tableId}:${fieldId}`) || null : null;
                    })
                    .filter((fieldKey): fieldKey is string => typeof fieldKey === 'string' && fieldKey.length > 0)
                : [];
            workflowMeta[workflow.id] = {
                workflowId: workflow.id,
                workflowName: workflow.name,
                workflowDescription: workflow.description,
                stageNumber: workflow.stageNumber,
                tableId: workflow.tableId,
                tableName: tableInfoMap[workflow.tableId] || '',
                projectId: workflow.projectId,
                projectName: workflow.projectId ? (projectInfoMap[workflow.projectId] || '') : '',
                allowEditAfterSubmit: config?.allowEditAfterSubmit ?? false,
                allowTeamMemberEdit: config?.allowTeamMemberEdit ?? false,
                formConfig: workflow.formConfig,
                previewFieldKeys,
            };
        }

        const summaryWorkflowIds = projectScopedWorkflows
            .map((workflow) => workflow.id)
            .filter((id): id is string => typeof id === 'string' && id.length > 0);
        const summaryTableIds = Array.from(new Set(
            projectScopedWorkflows
                .map((workflow) => workflow.tableId)
                .filter((id): id is string => typeof id === 'string' && id.length > 0)
        ));
        const summaryWorkflowIdArraySql = buildUuidArraySql(summaryWorkflowIds);

        const summaryConditions = (summaryWorkflowIds.length > 0 && summaryTableIds.length > 0)
            ? [
                sql`${tableRows.tableId} IN (${sql.join(summaryTableIds.map((id) => sql`${id}`), sql`, `)})`,
                buildHasCellsCondition(),
                sql`${tableRows.submittedWorkflowIds} && ${summaryWorkflowIdArraySql}`,
            ]
            : [];

        const [workflowSummaryCounts, summaryTotal] = (summaryConditions.length > 0)
            ? await Promise.all([
                db.execute(sql`
                    SELECT wid.value::text AS "workflowId", COUNT(*)::int AS "count"
                    FROM ${tableRows}
                    CROSS JOIN LATERAL unnest(${tableRows.submittedWorkflowIds}) AS wid(value)
                    WHERE ${and(...summaryConditions)}
                      AND wid.value IN (${sql.join(summaryWorkflowIds.map((id) => sql`${id}::uuid`), sql`, `)})
                    GROUP BY wid.value
                `).then((result) => toDbRows<{ workflowId: string; count: number | string }>(result)),
                db
                    .select({ total: count() })
                    .from(tableRows)
                    .where(and(...summaryConditions))
                    .then((result) => Number(result[0]?.total || 0)),
            ])
            : [[], 0];

        const workflowSummaryCountMap = new Map(
            workflowSummaryCounts.map((row) => [row.workflowId, Number(row.count) || 0])
        );

        const actionsInTriggerOrder = sortActionsByTriggerStep(projectScopedWorkflows);
        const workflowRank = new Map(actionsInTriggerOrder.map((workflow, index) => [workflow.id, index]));
        const workflowSummaries = actionsInTriggerOrder
            .map((workflow) => ({
                workflowId: workflow.id,
                workflowName: workflow.name,
                count: workflowSummaryCountMap.get(workflow.id) || 0,
            }))
            .filter((workflow) => workflow.count > 0);

        const filterActions = actionsInTriggerOrder
            .filter(({ id, tableId }) => tableId && (workflowSummaryCountMap.get(id) ?? 0) > 0)
            .map(({ id, name, projectId, tableId, formConfig }) => ({
                id,
                name,
                projectName: projectId ? projectInfoMap[projectId] ?? null : null,
                fields: getActionSearchFields(formConfig, (columnId) => tableColumnLabelMap.get(`${tableId}:${columnId}`)),
            }));

        const workflowMetaRows = Object.values(workflowMeta);
        if (workflowMetaRows.length === 0) {
            return NextResponse.json({
                success: true,
                data: {
                    entries: [],
                    pagination: buildEmptyPagination(limit),
                    summaryTotal,
                    workflows: workflowSummaries,
                    ...(includeFilterActions && { filterActions }),
                },
            });
        }

        const workflowIdToMetaMap: Record<string, WorkflowMeta> = workflowMeta;
        const tableIdToWorkflowMap: Record<string, string[]> = {};
        for (const meta of workflowMetaRows) {
            if (!tableIdToWorkflowMap[meta.tableId]) {
                tableIdToWorkflowMap[meta.tableId] = [];
            }
            tableIdToWorkflowMap[meta.tableId].push(meta.workflowId);
        }

        const allTableIds = Object.keys(tableIdToWorkflowMap);
        const targetWorkflowIds = targetWorkflows.map((workflow) => workflow.id);
        const targetWorkflowIdArraySql = buildUuidArraySql(targetWorkflowIds);
        const filterActionsById = new Map(filterActions.map((action) => [action.id, action]));
        const restrictActions = filters.length > 0;
        const textSearchCondition = hasSearch
            ? or(
                buildRowSearchCondition(loweredLikePattern, dateRange),
                ...(dateRange ? [
                    buildSearchDateCondition(tableRows.submittedAtLatest, dateRange, timeZone),
                    buildSearchDateCondition(tableRows.createdAt, dateRange, timeZone),
                ] : []),
            )
            : undefined;
        const actionMatches = filters.flatMap(({ actionId, fields }) => {
            const workflow = workflowMeta[actionId];
            const action = filterActionsById.get(actionId);
            if (!workflow || !action) return [];

            return [{ actionId, condition: and(
                eq(tableRows.tableId, workflow.tableId),
                sql`${tableRows.submittedWorkflowIds} @> ARRAY[${actionId}::uuid]`,
                buildActionFieldSearch(fields, action, { term: searchTerm, dateRange, fallback: textSearchCondition }),
            ) }];
        });
        const matchedActionIds = actionMatches.length > 0
            ? sql<string[]>`array_remove(ARRAY[${sql.join(actionMatches.map(({ actionId, condition }) =>
                sql`CASE WHEN ${condition} THEN ${actionId}::uuid END`), sql`, `)}], NULL)`
            : sql<string[]>`ARRAY[]::uuid[]`;

        const filterConditions = [
            sql`${tableRows.tableId} IN (${sql.join(allTableIds.map((id) => sql`${id}`), sql`, `)})`,
            buildHasCellsCondition(),
            sql`${tableRows.submittedWorkflowIds} && ${targetWorkflowIdArraySql}`,
            restrictActions ? or(...actionMatches.map(({ condition }) => condition)) ?? sql`false` : textSearchCondition,
        ];

        const sortColumn = sortKey === 'row_order_asc' || sortKey === 'row_order_desc'
            ? rowOrderExpression
            : sortKey === 'created_desc' || sortKey === 'created_asc'
                ? tableRows.createdAt
                : tableRows.submittedAtLatest;
        const sortDirection = sortKey === 'submitted_asc' || sortKey === 'created_asc' || sortKey === 'row_order_asc'
            ? 'asc'
            : 'desc';

        const cursorCondition = cursor
            ? sortDirection === 'asc'
                ? sql`(
                ${sortColumn} > ${cursor.sortValue}
                OR (
                    ${sortColumn} = ${cursor.sortValue}
                    AND ${tableRows.id} > ${cursor.rowId}::uuid
                )
            )`
                : sql`(
                ${sortColumn} < ${cursor.sortValue}
                OR (
                    ${sortColumn} = ${cursor.sortValue}
                    AND ${tableRows.id} < ${cursor.rowId}::uuid
                )
            )`
            : undefined;

        const [totalResult, rows] = await Promise.all([
            hasSearch
                ? Promise.resolve(null)
                : db
                    .select({ total: count() })
                    .from(tableRows)
                    .where(and(...filterConditions))
                    .then((result) => result[0] ?? null),
            db
                .select({
                    rowId: tableRows.id,
                    tableId: tableRows.tableId,
                    submittedWorkflowIds: tableRows.submittedWorkflowIds,
                    submittedAtLatest: tableRows.submittedAtLatest,
                    submittedByLatest: tableRows.submittedByLatest,
                    submittedAt: tableRows.submittedAtLatest,
                    sheetRowOrder: rowOrderExpression,
                    createdAt: tableRows.createdAt,
                    updatedAt: tableRows.updatedAt,
                    matchedActionIds: restrictActions ? matchedActionIds : sql<null>`null`,
                })
                .from(tableRows)
                .where(and(...filterConditions, ...(cursorCondition ? [cursorCondition] : [])))
                .orderBy(
                    sortDirection === 'asc' ? asc(sortColumn) : desc(sortColumn),
                    sortDirection === 'asc' ? asc(tableRows.id) : desc(tableRows.id)
                )
                .limit(limit + 1),
        ]);

        const total = totalResult?.total !== undefined && totalResult?.total !== null
            ? Number(totalResult.total)
            : null;
        const totalPages = total === null ? null : Math.ceil(total / limit);
        const hasNextPage = rows.length > limit;
        const pageRows = hasNextPage ? rows.slice(0, limit) : rows;
        const hydratedPageRows = await hydrateRowsAcrossTablesFromSparseCells({
            db,
            rows: pageRows.map((row) => ({
                tableId: row.tableId,
                ...buildSheetRowShell({
                    id: row.rowId,
                    rowIndex: typeof row.sheetRowOrder === 'number'
                        ? row.sheetRowOrder
                        : FALLBACK_ROW_INDEX,
                    submittedWorkflowIds: row.submittedWorkflowIds,
                    submittedAtLatest: row.submittedAtLatest,
                    submittedByLatest: row.submittedByLatest,
                }),
            })),
        });
        const nextCursor = hasNextPage && pageRows.length > 0
            ? encodeSubmissionCursor({
                sortKey,
                sortValue: sortKey === 'row_order_asc' || sortKey === 'row_order_desc'
                    ? Number(pageRows[pageRows.length - 1].sheetRowOrder ?? FALLBACK_ROW_INDEX)
                    : new Date(
                        (sortKey === 'created_desc' || sortKey === 'created_asc')
                            ? pageRows[pageRows.length - 1].createdAt
                            : pageRows[pageRows.length - 1].submittedAt
                    ).toISOString(),
                rowId: pageRows[pageRows.length - 1].rowId,
            })
            : null;

        const entries = pageRows
            .map((row) => {
                const rowDataObj = hydratedPageRows.get(row.rowId)
                    ?? {};

                const workflowIdsFromArray: string[] = Array.isArray(rowDataObj._submittedWorkflowIds)
                    ? rowDataObj._submittedWorkflowIds.map((value: unknown) => String(value))
                    : [];
                const referencedWorkflowIds = Array.from(new Set(row.matchedActionIds ?? workflowIdsFromArray));

                let workflowIds = referencedWorkflowIds.filter((id) => {
                    const meta = workflowIdToMetaMap[id];
                    return !!meta && meta.tableId === row.tableId;
                });

                if (workflowIds.length === 0) {
                    const candidateWorkflowIds = tableIdToWorkflowMap[row.tableId] || [];
                    const recovered = referencedWorkflowIds
                        .map((sourceWorkflowId) => {
                            const sourceWorkflow = allWorkflowsById.get(sourceWorkflowId);
                            if (!sourceWorkflow) return null;

                            return candidateWorkflowIds.find((candidateId) => {
                                const candidate = workflowIdToMetaMap[candidateId];
                                if (!candidate) return false;

                                const sameName = candidate.workflowName === sourceWorkflow.name;
                                const sourceStage = sourceWorkflow.stageNumber ?? null;
                                const sameStage = candidate.stageNumber === sourceStage;
                                return sameName && sameStage;
                            }) || null;
                        })
                        .filter((id): id is string => typeof id === 'string' && id.length > 0);

                    workflowIds = Array.from(new Set(recovered));
                }

                if (workflowIds.length === 0) {
                    return null;
                }

                const workflowDetails = workflowIds
                    .map((id) => {
                        const detail = workflowIdToMetaMap[id];
                        if (!detail) {
                            return null;
                        }

                        return {
                            workflowId: detail.workflowId,
                            workflowName: detail.workflowName,
                            workflowDescription: detail.workflowDescription,
                            stageNumber: detail.stageNumber,
                            allowEditAfterSubmit: detail.allowEditAfterSubmit,
                            formConfig: detail.formConfig,
                            previewFieldKeys: detail.previewFieldKeys,
                        } satisfies SubmissionWorkflowDetail;
                    })
                    .filter((detail): detail is SubmissionWorkflowDetail => !!detail)
                    .sort((left, right) => {
                        const leftStage = left.stageNumber ?? Number.MAX_SAFE_INTEGER;
                        const rightStage = right.stageNumber ?? Number.MAX_SAFE_INTEGER;

                        if (leftStage !== rightStage) {
                            return leftStage - rightStage;
                        }

                        return left.workflowName.localeCompare(right.workflowName);
                    });

                if (workflowDetails.length === 0) {
                    return null;
                }

                const latestWorkflowId = workflowDetails[workflowDetails.length - 1].workflowId;
                const chosenWorkflowId = filterWorkflowId || latestWorkflowId;
                const meta = workflowIdToMetaMap[chosenWorkflowId];
                if (!meta) {
                    return null;
                }

                const workflowSpecificData = rowDataObj;

                const workflowPills = workflowDetails
                    .map((detail) => ({ id: detail.workflowId, name: detail.workflowName }))
                    .sort((left, right) => (workflowRank.get(left.id) ?? Infinity) - (workflowRank.get(right.id) ?? Infinity));

                const processedData = preprocessRowDataForDisplay(
                    workflowSpecificData as Record<string, unknown>
                );

                return {
                    rowId: row.rowId,
                    data: processedData,
                    submittedAt: row.submittedAt,
                    sheetRowOrder: row.sheetRowOrder,
                    createdAt: row.createdAt,
                    updatedAt: row.updatedAt,
                    tableId: row.tableId,
                    workflowId: chosenWorkflowId,
                    workflowName: meta.workflowName || '',
                    workflowPills,
                    workflowDetails,
                    previewFieldKeys: meta.previewFieldKeys,
                    projectName: meta.projectName || '',
                    projectId: meta.projectId || '',
                    allowEditAfterSubmit: isAdmin || meta.allowEditAfterSubmit || false,
                    allowTeamMemberEdit: meta.allowTeamMemberEdit || false,
                    formConfig: meta.formConfig || null,
                    workflowDescription: meta.workflowDescription || null,
                    tableName: meta.tableName || '',
                };
            })
            .filter((entry): entry is NonNullable<typeof entry> => !!entry);

        return NextResponse.json({
            success: true,
            data: {
                entries,
                    pagination: {
                        limit,
                        total,
                        totalPages,
                        hasNextPage,
                        hasPreviousPage: !!cursor,
                        nextCursor,
                        exactTotal: total !== null,
                    },
                summaryTotal,
                workflows: workflowSummaries,
                ...(includeFilterActions && { filterActions }),
            },
        });
    } catch (error) {
        console.error('Failed to fetch user submissions:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch submissions' },
            { status: 500 }
        );
    }
}
