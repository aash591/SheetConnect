/**
 * Sheet Data API
 * Loads all data for a project's spreadsheet view (all tables, columns, and rows)
 * Used by UniverSheet component to populate the workbook
 */

import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tables, tableColumns } from '@/lib/drizzle/schema';
import { eq, asc } from 'drizzle-orm';
import { hasTeamPermission } from '@/lib/shared/permission-model';
import { requireProjectPermission } from '@/lib/shared/project-access';
import {
    getAllSheetTableRows,
    getSheetTableRowCount,
    getSheetTableRowsPage,
} from '@/lib/services/sheet-row-read-service';
import {
    createSheetProtectionEvaluator,
    maskProtectedSheetRows,
} from '@/lib/services/sheet-protection-service';

export interface SheetColumn {
    id: string;
    columnName: string;
    displayName: string | null;
    dataType: string;
    order: number | null;
    // Relation fields
    relationTableId: string | null;
    relationColumnName: string | null;
    isNullable: boolean | null;
    data?: unknown | null; // Raw Univer cell data for header cell
}

export interface SheetTable {
    id: string;
    tableName: string;
    displayName: string;
    tabColor?: string | null;
    layout?: {
        columnWidths?: Record<number, number>;
        rowHeights?: Record<number, number>;
    } | null;
    columns: SheetColumn[];
    rows: Record<string, unknown>[];
    totalRows: number;
    loadedRows: number;
    hasExactTotalRows: boolean;
    nextRowCursor: number | null;
    hasMoreRows: boolean;
}

export interface SheetData {
    projectId: string;
    tables: SheetTable[];
}

/**
 * GET /api/admin/sheet/[projectId]
 * Load all sheet data for a project
 */
export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ projectId: string }> }
) {
    try {
        const { projectId } = await params;
        const permission = await requireProjectPermission(request, projectId, 'sheets', 'read');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();
        const sheetProtection = await createSheetProtectionEvaluator(projectId, permission.user);
        const initialRowLimitParam = Number(request.nextUrl.searchParams.get('initialRowLimit') || 0);
        const initialRowLimit = Number.isFinite(initialRowLimitParam) && initialRowLimitParam > 0
            ? Math.min(initialRowLimitParam, 1000)
            : null;
        const preferredTableIdParam = request.nextUrl.searchParams.get('preferredTableId');

        // 1. Get all tables for this project
        let projectTables = await db
            .select()
            .from(tables)
            .where(eq(tables.projectId, projectId))
            .orderBy(asc(tables.createdAt));

        // If no tables exist, create a default "Sheet1"
        if (projectTables.length === 0) {
            if (!hasTeamPermission(permission.access.permissions, 'sheets', 'create')) {
                return NextResponse.json({
                    success: true,
                    data: {
                        projectId,
                        tables: []
                    } as SheetData
                });
            }

            try {
                // Create the table
                const [newTable] = await db
                    .insert(tables)
                    .values({
                        projectId,
                        tableName: `sheet1_${Date.now()}`, // Unique table name
                        displayName: 'Sheet1', // No space
                        description: 'Default sheet',
                    })
                    .returning();

                // Don't create default columns - let user add their own
                // Re-fetch tables to include the newly created one
                projectTables = await db
                    .select()
                    .from(tables)
                    .where(eq(tables.projectId, projectId))
                    .orderBy(asc(tables.createdAt));

            } catch (error) {
                console.error('[Sheet API] Failed to create default sheet:', error);
                // If creation fails, return empty data
                return NextResponse.json({
                    success: true,
                    data: {
                        projectId,
                        tables: []
                    } as SheetData
                });
            }
        }

        const effectivePreferredTableId = preferredTableIdParam
            && projectTables.some((table) => table.id === preferredTableIdParam)
            ? preferredTableIdParam
            : (projectTables[0]?.id ?? null);

        // 2. Load columns and rows for each table
        const sheetTables: SheetTable[] = await Promise.all(
            projectTables.map(async (table) => {
                const shouldWarmTable = initialRowLimit !== null && table.id === effectivePreferredTableId;
                const [columns, initialPage, countedRows] = await Promise.all([
                    db
                        .select()
                        .from(tableColumns)
                        .where(eq(tableColumns.tableId, table.id))
                        .orderBy(asc(tableColumns.order)),
                    shouldWarmTable
                        ? getSheetTableRowsPage(table.id, { limit: initialRowLimit ?? undefined })
                        : initialRowLimit !== null
                            ? Promise.resolve({
                                rows: [] as Record<string, unknown>[],
                                nextCursor: null,
                                hasMore: false,
                                loadedRows: 0,
                                totalRows: 0,
                                progress: 0,
                            })
                            : getAllSheetTableRows(table.id).then((rows) => ({
                                rows,
                                nextCursor: null,
                                hasMore: false,
                                loadedRows: rows.length,
                                totalRows: rows.length,
                                progress: 100,
                            })),
                    shouldWarmTable
                        ? Promise.resolve<number | null>(null)
                        : getSheetTableRowCount(table.id),
                ]);
                const exactTotalRows = shouldWarmTable
                    ? initialPage.totalRows
                    : Number(countedRows ?? 0);

                const rows = initialPage.rows;
                const hasMoreRows = initialRowLimit !== null
                    ? (shouldWarmTable ? initialPage.hasMore : exactTotalRows > 0)
                    : false;
                const hasExactTotalRows = initialRowLimit === null
                    || exactTotalRows === 0
                    || (shouldWarmTable && !initialPage.hasMore);
                const totalRows = initialRowLimit !== null
                    ? exactTotalRows
                    : rows.length;
                const loadedRows = shouldWarmTable ? initialPage.loadedRows : rows.length;

                return {
                    id: table.id,
                    tableName: table.tableName,
                    displayName: table.displayName,
                    tabColor: table.tabColor || null,
                    layout: (table as any).layout || null, // Include layout metadata (column widths, row heights)
                    columns: columns.map(col => ({
                        id: col.id,
                        columnName: col.columnName,
                        displayName: col.displayName,
                        dataType: col.dataType,
                        order: col.order,
                        relationTableId: col.relationTableId,
                        relationColumnName: col.relationColumnName,
                        isNullable: col.isNullable,
                        data: (col as any).data || null, // Include raw Univer cell data
                    })),
                    rows: maskProtectedSheetRows(sheetProtection, table.id, columns, rows),
                    totalRows,
                    loadedRows,
                    hasExactTotalRows,
                    nextRowCursor: shouldWarmTable ? initialPage.nextCursor : null,
                    hasMoreRows,
                };
            })
        );

        const response: SheetData = {
            projectId,
            tables: sheetTables
        };

        return NextResponse.json({ success: true, data: response });

    } catch (error) {
        console.error('Error loading sheet data:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to load sheet data' },
            { status: 500 }
        );
    }
}
