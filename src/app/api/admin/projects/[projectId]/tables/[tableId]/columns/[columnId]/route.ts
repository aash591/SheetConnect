import { NextRequest, NextResponse } from 'next/server';
import { updateColumn, deleteColumn } from '@/lib/services/columns-service';
import {
    getProjectIdFromTableId,
    getTableIdFromColumnId,
    requireProjectPermission,
} from '@/lib/shared/project-access';

/**
 * Build config object from request body
 * Extracts all non-core fields and flattens nested objects
 */
function buildConfigFromBody(body: Record<string, unknown>): Record<string, unknown> {
    const config: Record<string, unknown> = {};
    const coreFields = ['columnName', 'displayName', 'dataType', 'isNullable', 'relationTableId'];

    for (const [key, value] of Object.entries(body)) {
        if (!coreFields.includes(key) && value !== undefined) {
            // Handle nested objects like dateValidation, textValidation
            if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
                // Flatten nested objects into config
                for (const [nestedKey, nestedValue] of Object.entries(value as Record<string, unknown>)) {
                    if (nestedValue !== undefined) {
                        config[nestedKey] = nestedValue;
                    }
                }
            } else {
                config[key] = value;
            }
        }
    }

    return config;
}

export async function PUT(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; tableId: string; columnId: string }> }
) {
    try {
        const { projectId, tableId, columnId } = await params;
        if (
            await getProjectIdFromTableId(tableId) !== projectId
            || await getTableIdFromColumnId(columnId) !== tableId
        ) {
            return NextResponse.json({ success: false, error: 'Column not found' }, { status: 404 });
        }
        const permission = await requireProjectPermission(req, projectId, 'sheets', 'edit');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await req.json();
        if (
            typeof body.relationTableId === 'string'
            && body.relationTableId
            && await getProjectIdFromTableId(body.relationTableId) !== projectId
        ) {
            return NextResponse.json({ success: false, error: 'Related table not found' }, { status: 404 });
        }
        const config = buildConfigFromBody(body);

        const updated = await updateColumn(columnId, {
            columnName: body.columnName,
            displayName: body.displayName,
            dataType: body.dataType,
            isNullable: body.isNullable,
            relationTableId: body.relationTableId,
            config: Object.keys(config).length > 0 ? config : undefined,
        });

        if (!updated) {
            return NextResponse.json({ success: false, error: 'Column not found' }, { status: 404 });
        }

        return NextResponse.json({ success: true, data: updated });
    } catch (error) {
        console.error('Update Column Error:', error);
        return NextResponse.json(
            { success: false, error: error instanceof Error ? error.message : 'Failed to update column' },
            { status: 500 }
        );
    }
}

export async function PATCH(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; tableId: string; columnId: string }> }
) {
    try {
        const { projectId, tableId, columnId } = await params;
        if (
            await getProjectIdFromTableId(tableId) !== projectId
            || await getTableIdFromColumnId(columnId) !== tableId
        ) {
            return NextResponse.json({ success: false, error: 'Column not found' }, { status: 404 });
        }
        const permission = await requireProjectPermission(req, projectId, 'sheets', 'edit');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await req.json();
        if (
            typeof body.relationTableId === 'string'
            && body.relationTableId
            && await getProjectIdFromTableId(body.relationTableId) !== projectId
        ) {
            return NextResponse.json({ success: false, error: 'Related table not found' }, { status: 404 });
        }
        const config = buildConfigFromBody(body);

        const updated = await updateColumn(columnId, {
            columnName: body.columnName,
            displayName: body.displayName,
            dataType: body.dataType,
            isNullable: body.isNullable,
            relationTableId: body.relationTableId,
            config: Object.keys(config).length > 0 ? config : undefined,
        });

        if (!updated) {
            return NextResponse.json({ success: false, error: 'Column not found' }, { status: 404 });
        }

        return NextResponse.json({ success: true, data: updated });
    } catch (error) {
        console.error('Update Column Error:', error);
        return NextResponse.json(
            { success: false, error: error instanceof Error ? error.message : 'Failed to update column' },
            { status: 500 }
        );
    }
}

export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; tableId: string; columnId: string }> }
) {
    try {
        const { projectId, tableId, columnId } = await params;
        if (
            await getProjectIdFromTableId(tableId) !== projectId
            || await getTableIdFromColumnId(columnId) !== tableId
        ) {
            return NextResponse.json({ success: false, error: 'Column not found' }, { status: 404 });
        }
        const permission = await requireProjectPermission(req, projectId, 'sheets', 'delete');
        if (!permission.ok) {
            return permission.response;
        }

        const deleted = await deleteColumn(columnId);

        if (!deleted) {
            return NextResponse.json({ success: false, error: 'Column not found' }, { status: 404 });
        }

        return NextResponse.json({ success: true, data: deleted });
    } catch (error) {
        console.error('Delete Column Error:', error);
        return NextResponse.json({ success: false, error: 'Failed to delete column' }, { status: 500 });
    }
}
