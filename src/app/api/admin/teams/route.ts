import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { teams, teamMembers } from '@/lib/drizzle/schema/teams';
import { projects } from '@/lib/drizzle/schema/projects';
import { desc, sql, eq } from 'drizzle-orm';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { normalizeTeamPermissions } from '@/lib/shared/permission-model';

/**
 * GET /api/admin/teams
 * Lists all teams across all projects (super_admin only)
 * For project-specific teams, use: GET /api/admin/projects/[projectId]/teams
 */
export async function GET(request: NextRequest) {
    try {
        const user = await getCurrentUser(request);

        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        // Only super_admin can list all teams globally
        if (user.role !== 'super_admin') {
            return NextResponse.json(
                { success: false, error: 'Use /api/admin/projects/[projectId]/teams for project teams' },
                { status: 403 }
            );
        }

        const db = getDrizzleDB();

        // Fetch all teams with project info
        const teamsList = await db
            .select({
                id: teams.id,
                projectId: teams.projectId,
                projectName: projects.name,
                name: teams.name,
                description: teams.description,
                permissions: teams.permissions,
                isDefault: teams.isDefault,
                createdAt: teams.createdAt,
                updatedAt: teams.updatedAt,
            })
            .from(teams)
            .leftJoin(projects, eq(teams.projectId, projects.id))
            .orderBy(desc(teams.createdAt));

        // Fetch member counts for each team
        const memberCounts = await db
            .select({
                teamId: teamMembers.teamId,
                count: sql<number>`COUNT(*)::int`.as('count'),
            })
            .from(teamMembers)
            .groupBy(teamMembers.teamId);

        // Create a map of teamId -> count
        const countMap = new Map(
            memberCounts.map(mc => [mc.teamId, mc.count])
        );

        // Add member count to each team
        const teamsWithCounts = teamsList.map(team => ({
            ...team,
            permissions: normalizeTeamPermissions(team.permissions, { isDefaultTeam: Boolean(team.isDefault) }),
            memberCount: countMap.get(team.id) || 0,
        }));

        return NextResponse.json({
            success: true,
            data: teamsWithCounts,
        });
    } catch (error) {
        console.error('Failed to fetch teams:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch teams' },
            { status: 500 }
        );
    }
}

/**
 * POST /api/admin/teams
 * Teams now require a projectId. Use the project-specific endpoint instead.
 * POST /api/admin/projects/[projectId]/teams
 */
export async function POST() {
    return NextResponse.json(
        {
            success: false,
            error: 'Teams require a projectId. Use POST /api/admin/projects/[projectId]/teams instead.'
        },
        { status: 400 }
    );
}
