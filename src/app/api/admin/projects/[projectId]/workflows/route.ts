import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { workflows } from '@/lib/drizzle/schema/workflows';
import { tables } from '@/lib/drizzle/schema/tables';
import { teams } from '@/lib/drizzle/schema/teams';
import { eq } from 'drizzle-orm';
import { requireProjectPermission } from '@/lib/shared/project-access';

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string }> }
) {
    try {
        const { projectId } = await params;
        const permission = await requireProjectPermission(req, projectId, 'actions', 'read');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();

        // Fetch workflows with related table and team data
        const workflowsList = await db
            .select({
                id: workflows.id,
                name: workflows.name,
                description: workflows.description,
                stageNumber: workflows.stageNumber,
                tableId: workflows.tableId,
                tableName: tables.displayName,
                assignedTeamId: workflows.assignedTeamId,
                teamName: teams.name,
                canCreate: workflows.canCreate,
                canRead: workflows.canRead,
                canUpdate: workflows.canUpdate,
                canDelete: workflows.canDelete,
                formConfig: workflows.formConfig,
                isActive: workflows.isActive,
                createdAt: workflows.createdAt,
                updatedAt: workflows.updatedAt,
            })
            .from(workflows)
            .leftJoin(tables, eq(workflows.tableId, tables.id))
            .leftJoin(teams, eq(workflows.assignedTeamId, teams.id))
            .where(eq(workflows.projectId, projectId))
            // A final ID tie-breaker keeps the API response deterministic when
            // actions share the same step and creation timestamp.
            .orderBy(workflows.stageNumber, workflows.createdAt, workflows.id);

        return NextResponse.json({
            success: true,
            data: workflowsList,
        });
    } catch (error) {
        console.error('Failed to fetch workflows:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch workflows' },
            { status: 500 }
        );
    }
}

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string }> }
) {
    try {
        const { projectId } = await params;
        const permission = await requireProjectPermission(req, projectId, 'actions', 'create');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await req.json();
        const db = getDrizzleDB();

        const newWorkflow = await db
            .insert(workflows)
            .values({
                projectId,
                tableId: body.tableId,
                assignedTeamId: body.assignedTeamId,
                name: body.name,
                description: body.description,
                stageNumber: body.stageNumber || 1,
                canCreate: body.canCreate || false,
                canRead: body.canRead !== undefined ? body.canRead : true,
                canUpdate: body.canUpdate || false,
                canDelete: body.canDelete || false,
                formConfig: body.formConfig || null,
                isActive: body.isActive !== undefined ? body.isActive : true,
            })
            .returning();

        return NextResponse.json({
            success: true,
            data: newWorkflow[0],
        });
    } catch (error) {
        console.error('Failed to create workflow:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to create workflow' },
            { status: 500 }
        );
    }
}
