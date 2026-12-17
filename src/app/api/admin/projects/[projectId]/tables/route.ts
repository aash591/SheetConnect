import { NextRequest, NextResponse } from 'next/server';
import { getTablesByProject, createTableService } from '@/lib/services/tables-service';
import { requireProjectPermission } from '@/lib/shared/project-access';
import { sanitizeTableName } from '@/lib/shared/identifier-utils';

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string }> }
) {
    try {
        const { projectId } = await params;
        const permission = await requireProjectPermission(req, projectId, 'sheets', 'read');
        if (!permission.ok) {
            return permission.response;
        }

        const tables = await getTablesByProject(projectId);
        return NextResponse.json({ success: true, data: tables });
    } catch (error) {
        return NextResponse.json({ success: false, error: 'Failed to fetch tables' }, { status: 500 });
    }
}

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string }> }
) {
    try {
        const { projectId } = await params;
        const permission = await requireProjectPermission(req, projectId, 'sheets', 'create');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await req.json();
        const requestedTableName = typeof body.tableName === 'string' && body.tableName.trim()
            ? body.tableName
            : body.displayName;
        const tableName = sanitizeTableName(requestedTableName, {
            uniqueSuffix: typeof body.tableName === 'string' && body.tableName.trim()
                ? undefined
                : Date.now().toString(36),
        });

        const table = await createTableService({
            projectId: projectId,
            tableName,
            displayName: body.displayName,
            description: body.description
        });

        return NextResponse.json({ success: true, data: table });
    } catch (error) {
        console.error(error);
        const message = error instanceof Error ? error.message : 'Failed to create table';
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
