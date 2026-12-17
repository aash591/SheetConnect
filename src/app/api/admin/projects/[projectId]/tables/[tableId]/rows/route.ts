import { NextRequest, NextResponse } from 'next/server';
import { insertRow } from '@/lib/services/data-service';
import { getProjectIdFromTableId, requireProjectPermission } from '@/lib/shared/project-access';
import { getSheetTableRowsPage } from '@/lib/services/sheet-row-read-service';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tableColumns } from '@/lib/drizzle/schema';
import { asc, eq } from 'drizzle-orm';
import {
    canWriteSheetCells,
    createSheetProtectionEvaluator,
    maskProtectedSheetRows,
} from '@/lib/services/sheet-protection-service';

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; tableId: string }> }
) {
    try {
        const { projectId, tableId } = await params;
        if (await getProjectIdFromTableId(tableId) !== projectId) {
            return NextResponse.json({ success: false, error: 'Table not found' }, { status: 404 });
        }
        const permission = await requireProjectPermission(req, projectId, 'sheets', 'read');
        if (!permission.ok) {
            return permission.response;
        }

        const url = new URL(req.url);
        const rawAfterRowIndex = url.searchParams.get('afterRowIndex');
        const parsedAfterRowIndex = rawAfterRowIndex === null ? null : Number(rawAfterRowIndex);
        const requestedLimit = Number(url.searchParams.get('limit') || 200);
        const rawLoadedRows = url.searchParams.get('loadedRows');
        const rawTotalRows = url.searchParams.get('totalRows');
        const requestedLoadedRows = rawLoadedRows === null ? Number.NaN : Number(rawLoadedRows);
        const requestedTotalRows = rawTotalRows === null ? Number.NaN : Number(rawTotalRows);
        const limit = Math.max(
            1,
            Math.min(Number.isFinite(requestedLimit) ? Math.floor(requestedLimit) : 200, 5000)
        );
        const afterRowIndex = parsedAfterRowIndex !== null
            && Number.isFinite(parsedAfterRowIndex)
            && parsedAfterRowIndex >= 0
            ? Math.floor(parsedAfterRowIndex)
            : null;
        const loadedRowsBefore = Number.isFinite(requestedLoadedRows) && requestedLoadedRows >= 0
            ? Math.floor(requestedLoadedRows)
            : null;
        const knownTotalRows = Number.isFinite(requestedTotalRows) && requestedTotalRows >= 0
            ? Math.floor(requestedTotalRows)
            : null;

        const [result, columns, protection] = await Promise.all([
            getSheetTableRowsPage(tableId, {
                afterRowIndex,
                limit,
                loadedRowsBefore,
                knownTotalRows,
            }),
            getDrizzleDB()
                .select({ columnName: tableColumns.columnName })
                .from(tableColumns)
                .where(eq(tableColumns.tableId, tableId))
                .orderBy(asc(tableColumns.order), asc(tableColumns.id)),
            createSheetProtectionEvaluator(projectId, permission.user),
        ]);
        return NextResponse.json({
            success: true,
            data: maskProtectedSheetRows(protection, tableId, columns, result.rows),
            pagination: {
                limit,
                nextCursor: result.nextCursor,
                hasMore: result.hasMore,
                loadedRows: result.loadedRows,
                totalRows: result.totalRows,
                progress: result.progress,
            },
        });
    } catch (error) {
        console.error(error);
        return NextResponse.json({ success: false, error: 'Failed to fetch rows' }, { status: 500 });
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

        const rowIndex = Number(body?._rowIndex);
        const canWriteProtectedCells = await canWriteSheetCells({
            projectId,
            user: permission.user,
            tableId,
            rows: [{
                rowIndex: Number.isInteger(rowIndex) && rowIndex > 0 ? rowIndex : 1,
                columnNames: Object.keys(body || {}).filter((columnName) => !columnName.startsWith('_')),
            }],
        });
        if (!canWriteProtectedCells) {
            return NextResponse.json({ success: false, error: 'This row contains protected spreadsheet cells' }, { status: 403 });
        }

        const row = await insertRow(tableId, body);

        return NextResponse.json({ success: true, data: row });
    } catch (error) {
        console.error(error);
        return NextResponse.json({ success: false, error: 'Failed to insert row' }, { status: 500 });
    }
}
