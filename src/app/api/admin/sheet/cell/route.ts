/**
 * Cell Update API
 * Used for real-time sheet sync operations only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tableRows } from '@/lib/drizzle/schema';
import { eq } from 'drizzle-orm';
import { UnitAction } from '@univerjs/protocol';
import {
    bulkWriteRows,
    createRowWithPlacement,
    flushDeferredPasteWorkflowEffects,
    updateRowCells,
} from '@/lib/services/row-write-service';
import {
    cleanupOrphanedSheetSharedFormulaRecords,
    cleanupOrphanedSheetStyleRecords,
    deleteTableRowsByOrderRange,
    insertBlankTableRowsAtIndex,
} from '@/lib/services/sheet-row-storage';
import { touchTable } from '@/lib/services/table-version-service';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import {
    getProjectIdFromRowId,
    getProjectIdFromTableId,
    requireProjectPermission,
} from '@/lib/shared/project-access';
import {
    canWriteSheetCells,
    createSheetProtectionEvaluator,
} from '@/lib/services/sheet-protection-service';

export interface CellUpdateRequest {
    tableId: string;
    rowId: string;
    columnName: string;
    value: unknown;
    pasteSessionId?: string;
    deferWorkflowActions?: boolean;
}

export interface BatchCellUpdateRequest {
    tableId: string;
    rowId: string;
    updates: Record<string, unknown>;
    pasteSessionId?: string;
    deferWorkflowActions?: boolean;
}

export interface BulkPasteRequest {
    tableId: string;
    bulkPaste: {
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
    };
}

const MAX_CELL_UPDATES_PER_ROW = 1000;
const MAX_BULK_WRITE_ROWS = 1000;
const MAX_BULK_WRITE_CELLS = 25000;
const MAX_ROW_POSITION_MUTATION_COUNT = 5000;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * PATCH /api/admin/sheet/cell
 * Update a single cell value OR batch update multiple cells in a row.
 */
export async function PATCH(request: NextRequest) {
    try {
        const body: CellUpdateRequest | BatchCellUpdateRequest = await request.json();
        const { tableId, rowId } = body;
        const isBatchUpdate = 'updates' in body && isPlainRecord(body.updates);

        if (!tableId || !rowId) {
            return NextResponse.json(
                { success: false, error: 'Missing required fields: tableId and rowId' },
                { status: 400 }
            );
        }

        if (!isBatchUpdate && !('columnName' in body) && !('value' in body)) {
            return NextResponse.json(
                { success: false, error: 'Missing required fields: columnName and value (or updates for batch)' },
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

        const updates = isBatchUpdate
            ? (body as BatchCellUpdateRequest).updates
            : { [(body as CellUpdateRequest).columnName]: (body as CellUpdateRequest).value };

        if (Object.keys(updates).length === 0 || Object.keys(updates).length > MAX_CELL_UPDATES_PER_ROW) {
            return NextResponse.json(
                { success: false, error: 'Invalid number of cell updates' },
                { status: 400 }
            );
        }

        const canWriteProtectedCells = await canWriteSheetCells({
            projectId,
            user: permission.user,
            tableId,
            rows: [{ rowId, columnNames: Object.keys(updates) }],
        });
        if (!canWriteProtectedCells) {
            return NextResponse.json(
                { success: false, error: 'This cell is protected in the spreadsheet' },
                { status: 403 }
            );
        }

        // Get current user for auto-submission detection (best-effort, don't block cell save)
        let user: { id: string } | null = null;
        try { user = await getCurrentUser(request); } catch { /* auth not available */ }

        const updatedRow = await updateRowCells({
            tableId,
            rowId,
            updates,
            userId: user?.id,
            pasteSessionId: 'pasteSessionId' in body ? body.pasteSessionId : undefined,
            deferWorkflowActions: 'deferWorkflowActions' in body ? body.deferWorkflowActions : undefined,
        });
        if (!updatedRow) {
            return NextResponse.json(
                { success: false, error: 'Row not found' },
                { status: 404 }
            );
        }

        return NextResponse.json({
            success: true,
            data: updatedRow
        });
    } catch (error) {
        console.error('Error updating cell:', error);
        const errorMessage = error instanceof Error
            ? error.message
            : 'Failed to update cell';
        const normalizedMessage = errorMessage.toLowerCase();
        const schemaMismatch = (
            normalizedMessage.includes('column')
            && normalizedMessage.includes('does not exist')
        ) || (
            normalizedMessage.includes('relation')
            && normalizedMessage.includes('does not exist')
        );

        return NextResponse.json(
            {
                success: false,
                error: schemaMismatch
                    ? `Failed to update cell: database schema is behind the current code (${errorMessage}). Run the Drizzle migration steps: npm run db:generate, then npm run db:migrate.`
                    : `Failed to update cell: ${errorMessage}`,
            },
            { status: 500 }
        );
    }
}

/**
 * POST /api/admin/sheet/cell
 * Add a row OR insert/delete rows at a specific position.
 */
export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { tableId, data, insertRows } = body;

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

        // Keep this route independent from submissions.
        if (body.workflowId || body.submissionWorkflowId || body.taskId) {
            return NextResponse.json(
                { success: false, error: 'Use /api/admin/submissions for form submissions' },
                { status: 400 }
            );
        }

        const db = getDrizzleDB();

        if (body.finalizePasteActions) {
            const { pasteSessionId } = body.finalizePasteActions;

            if (typeof pasteSessionId !== 'string' || pasteSessionId.trim() === '') {
                return NextResponse.json(
                    { success: false, error: 'Invalid paste session id' },
                    { status: 400 }
                );
            }

            // Get current user for workflow/action finalization (best-effort)
            let user: { id: string } | null = null;
            try { user = await getCurrentUser(request); } catch { /* auth not available */ }

            const result = await flushDeferredPasteWorkflowEffects({
                tableId,
                pasteSessionId,
                userId: user?.id,
            });

            return NextResponse.json({
                success: true,
                data: result,
            });
        }

        if (body.bulkPaste) {
            const existingRows = Array.isArray(body.bulkPaste.existingRows)
                ? body.bulkPaste.existingRows
                : [];
            const newRows = Array.isArray(body.bulkPaste.newRows)
                ? body.bulkPaste.newRows
                : [];

            const hasInvalidRows = existingRows.some((row: unknown) => {
                if (!isPlainRecord(row)) return true;
                return typeof row.rowId !== 'string' || !isPlainRecord(row.updates);
            }) || newRows.some((row: unknown) => {
                if (!isPlainRecord(row)) return true;
                return !Number.isInteger(row.rowIndex) || Number(row.rowIndex) < 1 || !isPlainRecord(row.data);
            });
            const cellCount = existingRows.reduce(
                (total: number, row: { updates?: unknown }) => total + (isPlainRecord(row.updates) ? Object.keys(row.updates).length : 0),
                0
            ) + newRows.reduce(
                (total: number, row: { data?: unknown }) => total + (isPlainRecord(row.data) ? Object.keys(row.data).length : 0),
                0
            );

            if (
                hasInvalidRows
                || existingRows.length + newRows.length > MAX_BULK_WRITE_ROWS
                || cellCount > MAX_BULK_WRITE_CELLS
            ) {
                return NextResponse.json(
                    { success: false, error: 'Invalid or oversized bulk paste payload' },
                    { status: 400 }
                );
            }


            const canWriteProtectedCells = await canWriteSheetCells({
                projectId,
                user: permission.user,
                tableId,
                rows: [
                    ...existingRows.map((row: { rowId: string; updates: Record<string, unknown> }) => ({
                        rowId: row.rowId,
                        columnNames: Object.keys(row.updates),
                    })),
                    ...newRows.map((row: { rowIndex: number; data: Record<string, unknown> }) => ({
                        rowIndex: row.rowIndex,
                        columnNames: Object.keys(row.data).filter((columnName) => !columnName.startsWith('_')),
                    })),
                ],
            });
            if (!canWriteProtectedCells) {
                return NextResponse.json(
                    { success: false, error: 'One or more pasted cells are protected in the spreadsheet' },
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
                pasteSessionId: typeof body.bulkPaste.pasteSessionId === 'string'
                    ? body.bulkPaste.pasteSessionId
                    : undefined,
                deferWorkflowActions: body.bulkPaste.deferWorkflowActions === true,
            });

            return NextResponse.json({
                success: true,
                data: result,
            });
        }

        if (body.deleteRows) {
            const { startIndex, count } = body.deleteRows;

            if (
                !Number.isInteger(startIndex)
                || startIndex < 1
                || !Number.isInteger(count)
                || count < 1
                || count > MAX_ROW_POSITION_MUTATION_COUNT
            ) {
                return NextResponse.json(
                    { success: false, error: 'Invalid deleteRows parameters' },
                    { status: 400 }
                );
            }

            const protection = await createSheetProtectionEvaluator(projectId, permission.user);
            if (!protection.canEditWorksheet(tableId, UnitAction.DeleteRow)) {
                return NextResponse.json({ success: false, error: 'This worksheet is protected' }, { status: 403 });
            }

            await db.transaction(async (tx) => {
                await deleteTableRowsByOrderRange({
                    db: tx,
                    tableId,
                    startIndex,
                    count,
                });

                await touchTable(tableId, tx);
            });

            return NextResponse.json({ success: true });
        }

        if (body.deleteAllRows === true) {
            const protection = await createSheetProtectionEvaluator(projectId, permission.user);
            if (!protection.canEditWorksheet(tableId, UnitAction.DeleteRow)) {
                return NextResponse.json({ success: false, error: 'This worksheet is protected' }, { status: 403 });
            }

            await db.transaction(async (tx) => {
                await tx
                    .delete(tableRows)
                    .where(eq(tableRows.tableId, tableId));

                await cleanupOrphanedSheetStyleRecords({ db: tx });
                await cleanupOrphanedSheetSharedFormulaRecords({ db: tx });
                await touchTable(tableId, tx);
            });

            return NextResponse.json({ success: true });
        }

        if (insertRows) {
            const { startIndex, count } = insertRows;

            const ids = Array.isArray(insertRows.ids) ? insertRows.ids : undefined;
            if (
                !Number.isInteger(startIndex)
                || startIndex < 1
                || !Number.isInteger(count)
                || count < 1
                || count > MAX_ROW_POSITION_MUTATION_COUNT
                || (ids !== undefined && (
                    ids.length !== count
                    || ids.some((id: unknown) => id !== null && (typeof id !== 'string' || id.trim() === ''))
                ))
            ) {
                return NextResponse.json(
                    { success: false, error: 'Invalid insertRows parameters' },
                    { status: 400 }
                );
            }

            const protection = await createSheetProtectionEvaluator(projectId, permission.user);
            if (!protection.canEditWorksheet(tableId, UnitAction.InsertRow)) {
                return NextResponse.json({ success: false, error: 'This worksheet is protected' }, { status: 403 });
            }

            const result = await db.transaction(async (tx) => {
                const insertedRows = await insertBlankTableRowsAtIndex({
                    db: tx,
                    tableId,
                    startIndex,
                    count,
                    ids,
                });

                await touchTable(tableId, tx);

                return insertedRows;
            });

            return NextResponse.json({
                success: true,
                data: {
                    insertedRows: result,
                    shiftedCount: 'unknown'
                }
            });
        }

        // Get current user for auto-submission detection (best-effort, don't block cell save)
        let user: { id: string } | null = null;
        try { user = await getCurrentUser(request); } catch { /* auth not available */ }

        const rowIndex = Number((data as Record<string, unknown> | undefined)?._rowIndex);
        const protectedColumnNames = Object.keys((data as Record<string, unknown>) || {})
            .filter((columnName) => !columnName.startsWith('_'));
        const canWriteProtectedCells = await canWriteSheetCells({
            projectId,
            user: permission.user,
            tableId,
            rows: [{
                rowIndex: Number.isInteger(rowIndex) && rowIndex > 0 ? rowIndex : 1,
                columnNames: protectedColumnNames,
            }],
        });
        if (!canWriteProtectedCells) {
            return NextResponse.json(
                { success: false, error: 'This row contains protected spreadsheet cells' },
                { status: 403 }
            );
        }

        const resultRow = await createRowWithPlacement({
            tableId,
            data: (data as Record<string, unknown>) || {},
            userId: user?.id,
            pasteSessionId: typeof body.pasteSessionId === 'string' ? body.pasteSessionId : undefined,
            deferWorkflowActions: body.deferWorkflowActions === true,
        });

        return NextResponse.json({
            success: true,
            data: resultRow
        });
    } catch (error) {
        console.error('Error adding row:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to add row' },
            { status: 500 }
        );
    }
}

/**
 * DELETE /api/admin/sheet/cell
 * Delete a row.
 */
export async function DELETE(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const rowId = searchParams.get('rowId');

        if (!rowId) {
            return NextResponse.json(
                { success: false, error: 'Missing rowId' },
                { status: 400 }
            );
        }

        const projectId = await getProjectIdFromRowId(rowId);
        if (!projectId) {
            return NextResponse.json(
                { success: false, error: 'Row not found' },
                { status: 404 }
            );
        }

        const permission = await requireProjectPermission(request, projectId, 'sheets', 'delete');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();

        const deletedRow = await db.transaction(async (tx) => {
            const [row] = await tx
                .delete(tableRows)
                .where(eq(tableRows.id, rowId))
                .returning();

            if (row?.tableId) {
                await cleanupOrphanedSheetStyleRecords({ db: tx });
                await cleanupOrphanedSheetSharedFormulaRecords({ db: tx });
                await touchTable(row.tableId, tx);
            }

            return row;
        });

        return NextResponse.json({
            success: true,
            deleted: deletedRow
        });
    } catch (error) {
        console.error('Error deleting row:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to delete row' },
            { status: 500 }
        );
    }
}
