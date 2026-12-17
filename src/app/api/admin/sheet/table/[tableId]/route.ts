/**
 * Table Update/Delete API
 * Updates or deletes table metadata
 * Used when sheet name is changed or sheet is deleted in UniverSheet
 */

import { NextRequest, NextResponse } from 'next/server';
import { updateTableService } from '@/lib/services/tables-service';
import { deleteTable } from '@/lib/services/data-service';
import { getProjectIdFromTableId, requireProjectPermission } from '@/lib/shared/project-access';
import { sanitizeTableName } from '@/lib/shared/identifier-utils';

/**
 * PATCH /api/admin/sheet/table/[tableId]
 * Update table metadata (sheet name, description)
 */
export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ tableId: string }> }
) {
    try {
        const { tableId } = await params;
        const body = await request.json();
        const { displayName, description } = body;

        if (!tableId) {
            return NextResponse.json(
                { success: false, error: 'Missing tableId' },
                { status: 400 }
            );
        }

        if (!displayName && description === undefined) {
            return NextResponse.json(
                { success: false, error: 'At least one field (displayName or description) must be provided' },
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

        // If displayName is provided, also update tableName to match (sanitized)
        let tableName: string | undefined;
        if (displayName) {
            tableName = sanitizeTableName(displayName);
        }

        const updatedTable = await updateTableService(tableId, {
            displayName,
            description,
            tableName,
        });

        return NextResponse.json({
            success: true,
            data: updatedTable
        });

    } catch (error) {
        console.error('Error updating table:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to update table' },
            { status: 500 }
        );
    }
}

/**
 * DELETE /api/admin/sheet/table/[tableId]
 * Delete a table/sheet
 */
export async function DELETE(
    request: NextRequest,
    { params }: { params: Promise<{ tableId: string }> }
) {
    try {
        const { tableId } = await params;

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

        const permission = await requireProjectPermission(request, projectId, 'sheets', 'delete');
        if (!permission.ok) {
            return permission.response;
        }

        await deleteTable(tableId);

        return NextResponse.json({
            success: true,
            message: 'Table deleted successfully'
        });

    } catch (error) {
        console.error('Error deleting table:', error);
        const errorMessage = error instanceof Error ? error.message : 'Failed to delete table';
        return NextResponse.json(
            { success: false, error: errorMessage },
            { status: 500 }
        );
    }
}
