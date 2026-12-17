import { NextRequest, NextResponse } from 'next/server';
import { updateRow, deleteRow } from '@/lib/services/data-service';
import { getProjectIdFromTableId, requireProjectPermission } from '@/lib/shared/project-access';

export async function PUT(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; tableId: string; rowId: string }> }
) {
    try {
        const { projectId, tableId, rowId } = await params;
        if (await getProjectIdFromTableId(tableId) !== projectId) {
            return NextResponse.json({ success: false, error: 'Table not found' }, { status: 404 });
        }
        const permission = await requireProjectPermission(req, projectId, 'sheets', 'edit');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await req.json();
        const row = await updateRow(tableId, rowId, body);
        return NextResponse.json({ success: true, data: row });
    } catch (error) {
        console.error(error);
        return NextResponse.json({ success: false, error: 'Failed to update row' }, { status: 500 });
    }
}

export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; tableId: string; rowId: string }> }
) {
    try {
        const { projectId, tableId, rowId } = await params;
        if (await getProjectIdFromTableId(tableId) !== projectId) {
            return NextResponse.json({ success: false, error: 'Table not found' }, { status: 404 });
        }
        const permission = await requireProjectPermission(req, projectId, 'sheets', 'delete');
        if (!permission.ok) {
            return permission.response;
        }

        await deleteRow(tableId, rowId);
        return NextResponse.json({ success: true });
    } catch (error) {
        console.error(error);
        return NextResponse.json({ success: false, error: 'Failed to delete row' }, { status: 500 });
    }
}
