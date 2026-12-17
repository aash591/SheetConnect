import { NextRequest, NextResponse } from 'next/server';
import { bulkWriteRows } from '@/lib/services/row-write-service';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { getProjectIdFromTableId, requireProjectPermission } from '@/lib/shared/project-access';
import { canWriteSheetCells } from '@/lib/services/sheet-protection-service';

interface LargePasteImportRequest {
    tableId: string;
    existingRows?: Array<{
        rowId: string;
        updates: Record<string, unknown>;
    }>;
    newRows?: Array<{
        rowIndex: number;
        data: Record<string, unknown>;
    }>;
    pasteSessionId?: string;
    deferWorkflowActions?: boolean;
}

const MAX_IMPORT_ROWS = 1000;
const MAX_IMPORT_CELLS = 25000;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json() as LargePasteImportRequest;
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

        const existingRows = Array.isArray(body.existingRows) ? body.existingRows : [];
        const newRows = Array.isArray(body.newRows) ? body.newRows : [];
        const hasInvalidRows = existingRows.some((row) => (
            typeof row?.rowId !== 'string'
            || row.rowId.trim() === ''
            || !isPlainRecord(row.updates)
        )) || newRows.some((row) => (
            !Number.isInteger(row?.rowIndex)
            || row.rowIndex < 1
            || !isPlainRecord(row.data)
        ));
        const cellCount = existingRows.reduce(
            (total, row) => total + (isPlainRecord(row.updates) ? Object.keys(row.updates).length : 0),
            0
        ) + newRows.reduce(
            (total, row) => total + (isPlainRecord(row.data) ? Object.keys(row.data).length : 0),
            0
        );

        if (
            hasInvalidRows
            || existingRows.length + newRows.length > MAX_IMPORT_ROWS
            || cellCount > MAX_IMPORT_CELLS
        ) {
            return NextResponse.json(
                { success: false, error: 'Invalid or oversized import payload' },
                { status: 400 }
            );
        }

        const canWriteProtectedCells = await canWriteSheetCells({
            projectId,
            user: permission.user,
            tableId,
            rows: [
                ...existingRows.map((row) => ({ rowId: row.rowId, columnNames: Object.keys(row.updates) })),
                ...newRows.map((row) => ({
                    rowIndex: row.rowIndex,
                    columnNames: Object.keys(row.data).filter((columnName) => !columnName.startsWith('_')),
                })),
            ],
        });
        if (!canWriteProtectedCells) {
            return NextResponse.json(
                { success: false, error: 'One or more imported cells are protected in the spreadsheet' },
                { status: 403 }
            );
        }

        let user: { id: string } | null = null;
        try { user = await getCurrentUser(request); } catch { /* auth not available */ }

        const result = await bulkWriteRows({
            tableId,
            existingRows,
            newRows,
            userId: user?.id,
            pasteSessionId: typeof body.pasteSessionId === 'string' ? body.pasteSessionId : undefined,
            deferWorkflowActions: body.deferWorkflowActions === true,
        });

        return NextResponse.json({
            success: true,
            data: result,
        });
    } catch (error) {
        console.error('Error importing pasted sheet data:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to import pasted sheet data' },
            { status: 500 }
        );
    }
}
