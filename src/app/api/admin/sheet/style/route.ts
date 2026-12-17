import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { syncSheetCellsForRowsPartialData } from '@/lib/services/sheet-row-storage';
import { touchTable } from '@/lib/services/table-version-service';
import {
    getProjectIdFromTableId,
    requireProjectPermission,
} from '@/lib/shared/project-access';
import { canWriteSheetCells } from '@/lib/services/sheet-protection-service';

interface BulkStyleUpdateRequest {
    tableId: string;
    styleUpdates?: {
        existingRows?: Array<{
            rowId: string;
            updates: Record<string, unknown>;
        }>;
    };
}

const MAX_STYLE_UPDATE_ROWS = 1000;
const MAX_STYLE_UPDATE_CELLS = 25000;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json() as BulkStyleUpdateRequest;
        const { tableId } = body;

        if (!tableId) {
            return NextResponse.json(
                { success: false, error: 'Missing tableId' },
                { status: 400 }
            );
        }

        const projectId = await getProjectIdFromTableId(tableId);
        if (!projectId) {
            return NextResponse.json(
                { success: false, error: 'Table not found' },
                { status: 404 }
            );
        }

        const permission = await requireProjectPermission(request, projectId, 'sheets', 'edit');
        if (!permission.ok) {
            return permission.response;
        }

        const existingRows = Array.isArray(body.styleUpdates?.existingRows)
            ? body.styleUpdates?.existingRows
            : [];

        const styleCellCount = existingRows.reduce(
            (total, row) => total + (isPlainRecord(row?.updates) ? Object.keys(row.updates).length : 0),
            0
        );
        if (
            existingRows.length > MAX_STYLE_UPDATE_ROWS
            || styleCellCount > MAX_STYLE_UPDATE_CELLS
            || existingRows.some((row) => (
                typeof row?.rowId !== 'string'
                || row.rowId.trim() === ''
                || !isPlainRecord(row.updates)
            ))
        ) {
            return NextResponse.json(
                { success: false, error: 'Invalid or oversized style update payload' },
                { status: 400 }
            );
        }

        const rows = existingRows
            .filter((row) => typeof row?.rowId === 'string' && row.rowId.trim() !== '')
            .map((row) => ({
                rowId: row.rowId,
                rowData: row.updates && typeof row.updates === 'object'
                    ? row.updates
                    : {},
            }))
            .filter((row) => Object.keys(row.rowData).length > 0);

        if (rows.length === 0) {
            return NextResponse.json({
                success: true,
                data: {
                    updatedRowIds: [],
                    createdRows: [],
                },
            });
        }

        const canWriteProtectedCells = await canWriteSheetCells({
            projectId,
            user: permission.user,
            tableId,
            rows: existingRows.map((row) => ({
                rowId: row.rowId,
                columnNames: Object.keys(row.updates),
            })),
        });
        if (!canWriteProtectedCells) {
            return NextResponse.json(
                { success: false, error: 'One or more styled cells are protected in the spreadsheet' },
                { status: 403 }
            );
        }

        const db = getDrizzleDB();
        await db.transaction(async (tx) => {
            await syncSheetCellsForRowsPartialData({
                db: tx,
                tableId,
                rows,
            });

            await touchTable(tableId, tx);
        });

        return NextResponse.json({
            success: true,
            data: {
                updatedRowIds: Array.from(new Set(rows.map((row) => row.rowId))),
                createdRows: [],
            },
        });
    } catch (error) {
        console.error('Error saving bulk style updates:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to save bulk style updates' },
            { status: 500 }
        );
    }
}
