import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { workflows } from '@/lib/drizzle/schema/workflows';
import { tables } from '@/lib/drizzle/schema/tables';
import { teams } from '@/lib/drizzle/schema/teams';
import { eq, and } from 'drizzle-orm';
import { requireProjectPermission } from '@/lib/shared/project-access';
import {
    getWorkflowAssignments,
    reconcileWorkflowAssignmentTasks,
} from '@/lib/services/workflow-assignment-service';

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; workflowId: string }> }
) {
    try {
        const { projectId, workflowId } = await params;
        const permission = await requireProjectPermission(req, projectId, 'actions', 'read');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();

        // Fetch workflow with related table and team data (same structure as list endpoint)
        const [workflow] = await db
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
            .where(and(
                eq(workflows.id, workflowId),
                eq(workflows.projectId, projectId)
            ))
            .limit(1);

        if (!workflow) {
            return NextResponse.json(
                { success: false, error: 'Workflow not found' },
                { status: 404 }
            );
        }

        return NextResponse.json({
            success: true,
            data: workflow,
        });
    } catch (error) {
        console.error('Failed to fetch workflow:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch workflow' },
            { status: 500 }
        );
    }
}

export async function PUT(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; workflowId: string }> }
) {
    try {
        const { projectId, workflowId } = await params;
        const permission = await requireProjectPermission(req, projectId, 'actions', 'edit');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await req.json();
        const db = getDrizzleDB();

        // Verify workflow belongs to project
        const [existing] = await db
            .select()
            .from(workflows)
            .where(and(
                eq(workflows.id, workflowId),
                eq(workflows.projectId, projectId)
            ))
            .limit(1);

        if (!existing) {
            return NextResponse.json(
                { success: false, error: 'Workflow not found' },
                { status: 404 }
            );
        }

        const previousAssignments = getWorkflowAssignments({
            formConfig: existing.formConfig,
            fallbackAssignedTeamId: existing.assignedTeamId,
        });

        // Update workflow (only update provided fields)
        const updateData: any = {
            updatedAt: new Date(),
        };

        if (body.name !== undefined) updateData.name = body.name;
        if (body.description !== undefined) updateData.description = body.description;
        if (body.tableId !== undefined) updateData.tableId = body.tableId;
        if (body.assignedTeamId !== undefined) updateData.assignedTeamId = body.assignedTeamId;
        if (body.stageNumber !== undefined) updateData.stageNumber = body.stageNumber;
        if (body.canCreate !== undefined) updateData.canCreate = body.canCreate;
        if (body.canRead !== undefined) updateData.canRead = body.canRead;
        if (body.canUpdate !== undefined) updateData.canUpdate = body.canUpdate;
        if (body.canDelete !== undefined) updateData.canDelete = body.canDelete;
        if (body.formConfig !== undefined) updateData.formConfig = body.formConfig;
        if (body.isActive !== undefined) updateData.isActive = body.isActive;

        const nextAssignments = getWorkflowAssignments({
            formConfig: body.formConfig !== undefined ? body.formConfig : existing.formConfig,
            fallbackAssignedTeamId: body.assignedTeamId !== undefined ? body.assignedTeamId : existing.assignedTeamId,
        });

        const updated = await db.transaction(async (tx) => {
            const updatedRows = await tx
                .update(workflows)
                .set(updateData)
                .where(eq(workflows.id, workflowId))
                .returning();

            await reconcileWorkflowAssignmentTasks({
                db: tx,
                workflowId,
                previousAssignments,
                nextAssignments,
                resolvedVia: 'workflow_assignment_update',
            });

            return updatedRows;
        });

        return NextResponse.json({
            success: true,
            data: updated[0],
        });
    } catch (error) {
        console.error('Failed to update workflow:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to update workflow' },
            { status: 500 }
        );
    }
}

export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; workflowId: string }> }
) {
    try {
        const { projectId, workflowId } = await params;
        const permission = await requireProjectPermission(req, projectId, 'actions', 'delete');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();

        // Verify workflow belongs to project
        const [existing] = await db
            .select()
            .from(workflows)
            .where(and(
                eq(workflows.id, workflowId),
                eq(workflows.projectId, projectId)
            ))
            .limit(1);

        if (!existing) {
            return NextResponse.json(
                { success: false, error: 'Workflow not found' },
                { status: 404 }
            );
        }

        await db
            .delete(workflows)
            .where(eq(workflows.id, workflowId));

        return NextResponse.json({
            success: true,
        });
    } catch (error) {
        console.error('Failed to delete workflow:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to delete workflow' },
            { status: 500 }
        );
    }
}
