/**
 * Table Management API
 * Create, rename, and delete sheets (tables)
 */

import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tables, tableColumns } from '@/lib/drizzle/schema';
import { eq } from 'drizzle-orm';
import { getProjectIdFromTableId, requireProjectPermission } from '@/lib/shared/project-access';

/**
 * POST /api/admin/sheet/[projectId]/table
 * Create a new table (sheet)
 */
export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ projectId: string }> }
) {
    try {
        const { projectId } = await params;
        const permission = await requireProjectPermission(request, projectId, 'sheets', 'create');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await request.json();
        const { displayName } = body;

        if (!displayName) {
            return NextResponse.json(
                { success: false, error: 'Display name is required' },
                { status: 400 }
            );
        }

        const db = getDrizzleDB();

        // Create unique table name
        const tableName = `sheet_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

        // Create the table
        const [newTable] = await db
            .insert(tables)
            .values({
                projectId,
                tableName,
                displayName,
                description: 'New sheet',
            })
            .returning();

        // Don't create default columns - let user add their own columns
        console.log(`[Table API] Created new table: ${newTable.displayName} (${newTable.id})`);

        return NextResponse.json({
            success: true,
            data: newTable
        });

    } catch (error) {
        console.error('Error creating table:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to create table' },
            { status: 500 }
        );
    }
}

/**
 * PATCH /api/admin/sheet/[projectId]/table
 * Rename a table (sheet)
 */
export async function PATCH(request: NextRequest) {
    try {
        const body = await request.json();
        const { tableId, displayName } = body;

        if (!tableId || !displayName) {
            return NextResponse.json(
                { success: false, error: 'Table ID and display name are required' },
                { status: 400 }
            );
        }

        const db = getDrizzleDB();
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

        const [updatedTable] = await db
            .update(tables)
            .set({
                displayName,
                updatedAt: new Date()
            })
            .where(eq(tables.id, tableId))
            .returning();

        if (!updatedTable) {
            return NextResponse.json(
                { success: false, error: 'Table not found' },
                { status: 404 }
            );
        }

        console.log(`[Table API] Renamed table ${tableId} to: ${displayName}`);

        return NextResponse.json({
            success: true,
            data: updatedTable
        });

    } catch (error) {
        console.error('Error renaming table:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to rename table' },
            { status: 500 }
        );
    }
}

/**
 * DELETE /api/admin/sheet/[projectId]/table
 * Delete a table (sheet)
 */
export async function DELETE(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const tableId = searchParams.get('tableId');

        if (!tableId) {
            return NextResponse.json(
                { success: false, error: 'Table ID is required' },
                { status: 400 }
            );
        }

        const db = getDrizzleDB();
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

        // Delete the table (cascade will delete columns and rows)
        const [deletedTable] = await db
            .delete(tables)
            .where(eq(tables.id, tableId))
            .returning();

        if (!deletedTable) {
            return NextResponse.json(
                { success: false, error: 'Table not found' },
                { status: 404 }
            );
        }

        console.log(`[Table API] Deleted table: ${deletedTable.displayName} (${tableId})`);

        return NextResponse.json({
            success: true,
            data: deletedTable
        });

    } catch (error) {
        console.error('Error deleting table:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to delete table' },
            { status: 500 }
        );
    }
}
