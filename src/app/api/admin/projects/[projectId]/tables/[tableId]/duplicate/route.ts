import { NextRequest, NextResponse } from 'next/server';
import { duplicateTable } from '@/lib/services/data-service';
import { getProjectIdFromTableId, requireProjectPermission } from '@/lib/shared/project-access';

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; tableId: string }> }
) {
    try {
        const { projectId, tableId } = await params;
        if (await getProjectIdFromTableId(tableId) !== projectId) {
            return NextResponse.json({ success: false, error: 'Table not found' }, { status: 404 });
        }
        const permission = await requireProjectPermission(req, projectId, 'sheets', 'create');
        if (!permission.ok) {
            return permission.response;
        }

        const newTable = await duplicateTable(tableId);
        return NextResponse.json({ success: true, data: newTable });
    } catch (e) {
        console.error('[Duplicate Route Error]', e);
        const message = e instanceof Error ? e.message : 'Duplicate failed';
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
