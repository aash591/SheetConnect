import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { teams } from '@/lib/drizzle/schema/teams';
import { eq } from 'drizzle-orm';
import { normalizeTeamPermissions } from '@/lib/shared/permission-model';
import { getProjectIdFromTeamId, requireProjectPermission } from '@/lib/shared/project-access';
import { workflows } from '@/lib/drizzle/schema/workflows';
import {
    getWorkflowAssignments,
    reconcileWorkflowAssignmentTasks,
    removeTeamFromWorkflowAssignments,
} from '@/lib/services/workflow-assignment-service';

type RouteParams = { params: Promise<{ teamId: string }> };

export async function GET(request: NextRequest, context: RouteParams) {
    try {
        const { teamId } = await context.params;
        const projectId = await getProjectIdFromTeamId(teamId);
        if (!projectId) {
            return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
        }

        const permission = await requireProjectPermission(request, projectId, 'teams', 'read');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();
        const [team] = await db
            .select({
                id: teams.id,
                projectId: teams.projectId,
                name: teams.name,
                description: teams.description,
                permissions: teams.permissions,
                isDefault: teams.isDefault,
                createdAt: teams.createdAt,
                updatedAt: teams.updatedAt,
            })
            .from(teams)
            .where(eq(teams.id, teamId))
            .limit(1);

        if (!team) {
            return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
        }

        return NextResponse.json({
            success: true,
            data: {
                id: team.id,
                projectId: team.projectId,
                name: team.name,
                description: team.description,
                permissions: normalizeTeamPermissions(team.permissions, { isDefaultTeam: Boolean(team.isDefault) }),
                isDefault: team.isDefault,
                createdAt: team.createdAt,
                updatedAt: team.updatedAt,
            },
        });
    } catch (error) {
        console.error('Failed to fetch team:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch team' },
            { status: 500 }
        );
    }
}

export async function PUT(request: NextRequest, context: RouteParams) {
    try {
        const { teamId } = await context.params;
        const projectId = await getProjectIdFromTeamId(teamId);
        if (!projectId) {
            return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
        }

        const permission = await requireProjectPermission(request, projectId, 'teams', 'edit');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await request.json();
        const db = getDrizzleDB();

        const [existingTeam] = await db
            .select({
                id: teams.id,
                isDefault: teams.isDefault,
                permissions: teams.permissions,
            })
            .from(teams)
            .where(eq(teams.id, teamId))
            .limit(1);

        if (!existingTeam) {
            return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
        }

        const normalizedPermissions = normalizeTeamPermissions(
            body.permissions !== undefined ? body.permissions : existingTeam.permissions,
            { isDefaultTeam: Boolean(existingTeam.isDefault) }
        );

        if (body.name !== undefined && !String(body.name).trim()) {
            return NextResponse.json({ success: false, error: 'Team name is required' }, { status: 400 });
        }

        const [updatedTeam] = await db
            .update(teams)
            .set({
                ...(body.name !== undefined ? { name: String(body.name).trim() } : {}),
                ...(body.description !== undefined ? { description: body.description || null } : {}),
                permissions: normalizedPermissions,
                updatedAt: new Date(),
            })
            .where(eq(teams.id, teamId))
            .returning();

        return NextResponse.json({
            success: true,
            data: updatedTeam,
        });
    } catch (error: unknown) {
        console.error('Failed to update team:', error);
        const err = error as { code?: string; message?: string };
        if (err.code === '23505' || err.message?.includes('unique')) {
            return NextResponse.json(
                { success: false, error: 'Team name already exists in this project' },
                { status: 400 }
            );
        }
        return NextResponse.json(
            { success: false, error: 'Failed to update team' },
            { status: 500 }
        );
    }
}

export async function DELETE(request: NextRequest, context: RouteParams) {
    try {
        const { teamId } = await context.params;
        const projectId = await getProjectIdFromTeamId(teamId);
        if (!projectId) {
            return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
        }

        const permission = await requireProjectPermission(request, projectId, 'teams', 'delete');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();
        const [team] = await db
            .select({
                id: teams.id,
                isDefault: teams.isDefault,
            })
            .from(teams)
            .where(eq(teams.id, teamId))
            .limit(1);

        if (!team) {
            return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
        }

        // Prevent deleting the default team
        if (team.isDefault) {
            return NextResponse.json(
                { success: false, error: 'Cannot delete the default Admins team' },
                { status: 400 }
            );
        }

        await db.transaction(async (tx) => {
            const projectWorkflows = await tx
                .select({
                    id: workflows.id,
                    assignedTeamId: workflows.assignedTeamId,
                    formConfig: workflows.formConfig,
                })
                .from(workflows)
                .where(eq(workflows.projectId, projectId));

            for (const workflow of projectWorkflows) {
                const previousAssignments = getWorkflowAssignments({
                    formConfig: workflow.formConfig,
                    fallbackAssignedTeamId: workflow.assignedTeamId,
                });

                const referencesDeletedTeam =
                    workflow.assignedTeamId === teamId || previousAssignments.teamIds.includes(teamId);

                if (!referencesDeletedTeam) {
                    continue;
                }

                const nextFormConfig = removeTeamFromWorkflowAssignments(workflow.formConfig, teamId);
                const nextAssignments = getWorkflowAssignments({
                    formConfig: nextFormConfig,
                    fallbackAssignedTeamId: workflow.assignedTeamId === teamId ? null : workflow.assignedTeamId,
                });
                const nextAssignedTeamId =
                    workflow.assignedTeamId === teamId
                        ? nextAssignments.teamIds[0] ?? null
                        : workflow.assignedTeamId;

                await tx
                    .update(workflows)
                    .set({
                        assignedTeamId: nextAssignedTeamId,
                        formConfig: nextFormConfig,
                        updatedAt: new Date(),
                    })
                    .where(eq(workflows.id, workflow.id));

                await reconcileWorkflowAssignmentTasks({
                    db: tx,
                    workflowId: workflow.id,
                    previousAssignments,
                    nextAssignments,
                    resolvedVia: 'team_deleted',
                });
            }

            await tx.delete(teams).where(eq(teams.id, teamId));
        });

        return NextResponse.json({
            success: true,
            message: 'Team deleted successfully',
        });
    } catch (error) {
        console.error('Failed to delete team:', error);
        const err = error as { code?: string; message?: string };
        // FK violation (still referenced somewhere)
        if (err.code === '23503') {
            return NextResponse.json(
                { success: false, error: 'Cannot delete team because it is still referenced by other records' },
                { status: 409 }
            );
        }
        return NextResponse.json(
            { success: false, error: 'Failed to delete team' },
            { status: 500 }
        );
    }
}
