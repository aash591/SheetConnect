import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { workflows } from '@/lib/drizzle/schema/workflows';
import { tables } from '@/lib/drizzle/schema/tables';
import { teams } from '@/lib/drizzle/schema/teams';
import { teamMembers } from '@/lib/drizzle/schema/teams';
import { projects } from '@/lib/drizzle/schema/projects';
import { eq } from 'drizzle-orm';
import { getCurrentUser } from '@/lib/shared/get-current-user';

export async function GET(request: NextRequest) {
    try {
        const user = await getCurrentUser(request);

        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const db = getDrizzleDB();

        // Get all teams the user is a member of
        const userTeams = await db
            .select({ teamId: teamMembers.teamId })
            .from(teamMembers)
            .where(eq(teamMembers.userId, user.id));

        const userTeamIds = userTeams.map(t => t.teamId);

        // Get all workflows - we'll filter in JavaScript since formConfig is JSONB
        const allWorkflows = await db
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
                projectId: workflows.projectId,
                projectName: projects.name,
            })
            .from(workflows)
            .leftJoin(tables, eq(workflows.tableId, tables.id))
            .leftJoin(teams, eq(workflows.assignedTeamId, teams.id))
            .leftJoin(projects, eq(workflows.projectId, projects.id))
            .where(eq(workflows.isActive, true));

        // Filter workflows where the user is assigned via formConfig.assignments
        const assignedWorkflows = allWorkflows.filter((workflow) => {
            const formConfig = workflow.formConfig as any;
            if (!formConfig || !formConfig.assignments) {
                // Backward compatibility: check assignedTeamId if no assignments in formConfig
                if (workflow.assignedTeamId && userTeamIds.includes(workflow.assignedTeamId)) {
                    return true;
                }
                return false;
            }

            const assignments = formConfig.assignments;
            const assignedTeamIds = assignments.teamIds || [];
            const assignedMemberIds = assignments.memberIds || [];

            // Check if user's teams are in assignedTeamIds
            const hasTeamAssignment = userTeamIds.some(teamId => assignedTeamIds.includes(teamId));

            // Check if user ID is in assignedMemberIds
            const hasMemberAssignment = assignedMemberIds.includes(user.id);

            return hasTeamAssignment || hasMemberAssignment;
        });

        // Sort by project name, then by stage number, then by creation date
        assignedWorkflows.sort((a, b) => {
            const projectNameA = (a.projectName as string | null) || '';
            const projectNameB = (b.projectName as string | null) || '';
            if (projectNameA !== projectNameB) {
                return projectNameA.localeCompare(projectNameB);
            }
            if (a.stageNumber !== b.stageNumber) {
                return (a.stageNumber || 0) - (b.stageNumber || 0);
            }
            return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
        });

        return NextResponse.json({
            success: true,
            data: assignedWorkflows,
        });
    } catch (error) {
        console.error('Failed to fetch assigned workflows:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch assigned workflows' },
            { status: 500 }
        );
    }
}
