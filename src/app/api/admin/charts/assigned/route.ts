import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { charts } from '@/lib/drizzle/schema/charts';
import { tables } from '@/lib/drizzle/schema/tables';
import { teamMembers } from '@/lib/drizzle/schema/teams';
import { projects } from '@/lib/drizzle/schema/projects';
import { and, eq, sql } from 'drizzle-orm';
import { getCurrentUser } from '@/lib/shared/get-current-user';

/**
 * GET /api/admin/charts/assigned
 * Returns all charts assigned to the current user (via config.assignments)
 * Optional query param: ?projectId=<uuid> to scope results to a single project
 */
export async function GET(request: NextRequest) {
    try {
        const user = await getCurrentUser(request);

        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const db = getDrizzleDB();
        const requestedProjectId = request.nextUrl.searchParams.get('projectId')?.trim();
        const chartFilter = requestedProjectId
            ? and(eq(charts.isActive, true), eq(charts.projectId, requestedProjectId))
            : eq(charts.isActive, true);

        // Get all teams the user is a member of
        const userTeams = await db
            .select({ teamId: teamMembers.teamId })
            .from(teamMembers)
            .where(eq(teamMembers.userId, user.id));

        const userTeamIds = userTeams.map(t => t.teamId);
        const memberAssignmentCondition = sql<boolean>`
            EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(COALESCE(${charts.config} -> 'assignments' -> 'memberIds', '[]'::jsonb)) AS member_id(value)
                WHERE member_id.value = ${user.id}
            )
        `;
        const teamAssignmentCondition = userTeamIds.length > 0
            ? sql<boolean>`
                EXISTS (
                    SELECT 1
                    FROM jsonb_array_elements_text(COALESCE(${charts.config} -> 'assignments' -> 'teamIds', '[]'::jsonb)) AS team_id(value)
                    WHERE team_id.value IN (${sql.join(userTeamIds.map((teamId) => sql`${teamId}`), sql`, `)})
                )
            `
            : sql<boolean>`FALSE`;
        const assignmentFilter = sql<boolean>`(${memberAssignmentCondition} OR ${teamAssignmentCondition})`;

        // Fetch only charts assigned to this user/team from the database.
        const assignedCharts = await db
            .select({
                id: charts.id,
                name: charts.name,
                chartType: charts.chartType,
                tableId: charts.tableId,
                tableName: tables.displayName,
                config: charts.config,
                sortOrder: charts.sortOrder,
                isActive: charts.isActive,
                createdAt: charts.createdAt,
                updatedAt: charts.updatedAt,
                projectId: charts.projectId,
                projectName: projects.name,
            })
            .from(charts)
            .leftJoin(tables, eq(charts.tableId, tables.id))
            .leftJoin(projects, eq(charts.projectId, projects.id))
            .where(and(chartFilter, assignmentFilter))
            .orderBy(charts.sortOrder, charts.createdAt, charts.id);

        // Sort by project name, then by sort order, then by creation date
        assignedCharts.sort((a, b) => {
            const projectNameA = (a.projectName as string | null) || '';
            const projectNameB = (b.projectName as string | null) || '';
            if (projectNameA !== projectNameB) {
                return projectNameA.localeCompare(projectNameB);
            }
            if ((a.sortOrder ?? 0) !== (b.sortOrder ?? 0)) {
                return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
            }
            const createdAtOrder = new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
            return createdAtOrder || String(a.id).localeCompare(String(b.id));
        });

        return NextResponse.json({
            success: true,
            data: assignedCharts,
        });
    } catch (error) {
        console.error('Failed to fetch assigned charts:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch assigned charts' },
            { status: 500 }
        );
    }
}
