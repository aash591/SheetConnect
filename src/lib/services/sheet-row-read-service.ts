import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tableRows } from '@/lib/drizzle/schema';
import {
    buildSheetRowShell,
    buildTableRowOrderExpression,
    FALLBACK_SHEET_ROW_INDEX,
    hydrateSheetRowsFromSparseCells,
} from '@/lib/services/sheet-row-storage';

export interface SheetRowPageOptions {
    afterRowIndex?: number | null;
    limit?: number;
    loadedRowsBefore?: number | null;
    knownTotalRows?: number | null;
}

export interface SheetRowPageResult {
    rows: Record<string, unknown>[];
    nextCursor: number | null;
    hasMore: boolean;
    loadedRows: number;
    totalRows: number;
    progress: number;
}

export interface SheetRowListOptions {
    createdAtGte?: Date;
    createdAtLte?: Date;
}

const DEFAULT_ROW_PAGE_LIMIT = 200;
const MAX_ROW_PAGE_LIMIT = 5000;
const rowIndexExpression = buildTableRowOrderExpression(FALLBACK_SHEET_ROW_INDEX);

export async function getSheetTableRowCount(tableId: string): Promise<number> {
    const db = getDrizzleDB();
    const [result] = await db
        .select({
            count: sql<number>`COUNT(*)::int`,
        })
        .from(tableRows)
        .where(eq(tableRows.tableId, tableId));

    return Number(result?.count ?? 0);
}

export async function getSheetTableRowsPage(
    tableId: string,
    options: SheetRowPageOptions = {}
): Promise<SheetRowPageResult> {
    const db = getDrizzleDB();
    const requestedLimit = typeof options.limit === 'number' && Number.isFinite(options.limit)
        ? options.limit
        : DEFAULT_ROW_PAGE_LIMIT;
    const limit = Math.max(1, Math.min(requestedLimit, MAX_ROW_PAGE_LIMIT));
    const afterRowIndex = typeof options.afterRowIndex === 'number' && Number.isFinite(options.afterRowIndex)
        ? options.afterRowIndex
        : null;
    const knownTotalRows = typeof options.knownTotalRows === 'number'
        && Number.isFinite(options.knownTotalRows)
        && options.knownTotalRows >= 0
        ? Math.floor(options.knownTotalRows)
        : null;
    const knownLoadedRows = typeof options.loadedRowsBefore === 'number'
        && Number.isFinite(options.loadedRowsBefore)
        && options.loadedRowsBefore >= 0
        ? Math.floor(options.loadedRowsBefore)
        : null;

    const [rows, totalRows, loadedBeforePage] = await Promise.all([
        db
            .select({
                id: tableRows.id,
                rowIndex: rowIndexExpression,
                submittedWorkflowIds: tableRows.submittedWorkflowIds,
                submittedAtLatest: tableRows.submittedAtLatest,
                submittedByLatest: tableRows.submittedByLatest,
                defaultStyleId: tableRows.defaultStyleId,
            })
            .from(tableRows)
            .where(
                afterRowIndex === null
                    ? eq(tableRows.tableId, tableId)
                    : and(
                        eq(tableRows.tableId, tableId),
                        sql`${rowIndexExpression} > ${afterRowIndex}`
                    )
            )
            .orderBy(rowIndexExpression, asc(tableRows.createdAt), asc(tableRows.id))
            .limit(limit + 1),
        knownTotalRows === null
            ? getSheetTableRowCount(tableId)
            : Promise.resolve(knownTotalRows),
        afterRowIndex === null
            ? Promise.resolve(0)
            : knownLoadedRows !== null
                ? Promise.resolve(knownLoadedRows)
            : db
                .select({
                    count: sql<number>`COUNT(*)::int`,
                })
                .from(tableRows)
                .where(and(
                    eq(tableRows.tableId, tableId),
                    lte(rowIndexExpression, afterRowIndex),
                ))
                .then(([result]) => Number(result?.count ?? 0)),
    ]);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const normalizedRows = await hydrateSheetRowsFromSparseCells({
        db,
        tableId,
        rows: pageRows.map((row) => buildSheetRowShell({
            id: row.id,
            rowIndex: Number(row.rowIndex ?? FALLBACK_SHEET_ROW_INDEX),
            submittedWorkflowIds: row.submittedWorkflowIds,
            submittedAtLatest: row.submittedAtLatest,
            submittedByLatest: row.submittedByLatest,
            defaultStyleId: row.defaultStyleId,
        })),
    });

    const lastPageRowIndex = pageRows.length > 0
        ? Number(pageRows[pageRows.length - 1]?.rowIndex)
        : null;
    const nextCursor = hasMore && lastPageRowIndex !== null && Number.isFinite(lastPageRowIndex)
        ? lastPageRowIndex
        : null;
    const loadedRows = loadedBeforePage + normalizedRows.length;
    const resolvedTotalRows = Math.max(totalRows, loadedRows);
    const progress = resolvedTotalRows > 0 ? (loadedRows / resolvedTotalRows) * 100 : 100;

    return {
        rows: normalizedRows,
        nextCursor,
        hasMore,
        loadedRows,
        totalRows: resolvedTotalRows,
        progress,
    };
}

export async function getAllSheetTableRows(
    tableId: string,
    options: SheetRowListOptions = {}
): Promise<Record<string, unknown>[]> {
    const db = getDrizzleDB();
    const conditions = [eq(tableRows.tableId, tableId)];

    if (options.createdAtGte instanceof Date && !Number.isNaN(options.createdAtGte.getTime())) {
        conditions.push(gte(tableRows.createdAt, options.createdAtGte));
    }

    if (options.createdAtLte instanceof Date && !Number.isNaN(options.createdAtLte.getTime())) {
        conditions.push(lte(tableRows.createdAt, options.createdAtLte));
    }

    const rows = await db
        .select({
            id: tableRows.id,
            rowIndex: rowIndexExpression,
            submittedWorkflowIds: tableRows.submittedWorkflowIds,
            submittedAtLatest: tableRows.submittedAtLatest,
            submittedByLatest: tableRows.submittedByLatest,
            defaultStyleId: tableRows.defaultStyleId,
        })
        .from(tableRows)
        .where(and(...conditions))
        .orderBy(rowIndexExpression, asc(tableRows.createdAt), asc(tableRows.id));

    return hydrateSheetRowsFromSparseCells({
        db,
        tableId,
        rows: rows.map((row) => buildSheetRowShell({
            id: row.id,
            rowIndex: Number(row.rowIndex ?? FALLBACK_SHEET_ROW_INDEX),
            submittedWorkflowIds: row.submittedWorkflowIds,
            submittedAtLatest: row.submittedAtLatest,
            submittedByLatest: row.submittedByLatest,
            defaultStyleId: row.defaultStyleId,
        })),
    });
}
