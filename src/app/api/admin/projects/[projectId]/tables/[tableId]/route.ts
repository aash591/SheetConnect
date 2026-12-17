import { NextRequest, NextResponse } from 'next/server';
import { updateTable, deleteTable } from '@/lib/services/data-service';
import { getProjectIdFromTableId, requireProjectPermission } from '@/lib/shared/project-access';
import { sanitizeTableName } from '@/lib/shared/identifier-utils';

export async function PUT(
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
        const updateBody = { ...body };
        if (typeof body.tableName === 'string' && body.tableName.trim()) {
            updateBody.tableName = sanitizeTableName(body.tableName);
        } else if (typeof body.displayName === 'string' && body.displayName.trim()) {
            updateBody.tableName = sanitizeTableName(body.displayName);
        }
        await updateTable(tableId, updateBody);
        return NextResponse.json({ success: true });
    } catch (e) {
        console.error(e);
        return NextResponse.json({ success: false }, { status: 500 });
    }
}

export async function PATCH(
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
        const updateBody = { ...body };
        if (typeof body.tableName === 'string' && body.tableName.trim()) {
            updateBody.tableName = sanitizeTableName(body.tableName);
        } else if (typeof body.displayName === 'string' && body.displayName.trim()) {
            updateBody.tableName = sanitizeTableName(body.displayName);
        }
        await updateTable(tableId, updateBody);
        return NextResponse.json({ success: true });
    } catch (e) {
        console.error(e);
        return NextResponse.json({ success: false, error: e instanceof Error ? e.message : 'Update failed' }, { status: 500 });
    }
}

export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; tableId: string }> }
) {
    try {
        const { projectId, tableId } = await params;
        if (await getProjectIdFromTableId(tableId) !== projectId) {
            return NextResponse.json({ success: false, error: 'Table not found' }, { status: 404 });
        }
        const permission = await requireProjectPermission(req, projectId, 'sheets', 'delete');
        if (!permission.ok) {
            return permission.response;
        }

        await deleteTable(tableId);
        return NextResponse.json({ success: true });
    } catch (e) {
        console.error(e);
        return NextResponse.json({ success: false }, { status: 500 });
    }
}
