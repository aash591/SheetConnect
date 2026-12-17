import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { teams, teamMembers } from '@/lib/drizzle/schema/teams';
import { desc, sql, eq } from 'drizzle-orm';
import { normalizeTeamPermissions } from '@/lib/shared/permission-model';
import { requireProjectPermission } from '@/lib/shared/project-access';

type RouteParams = { params: Promise<{ projectId: string }> };

// GET /api/admin/projects/[projectId]/teams - Get all teams for a project
export async function GET(request: NextRequest, context: RouteParams) {
    try {
        const { projectId } = await context.params;
        const permission = await requireProjectPermission(request, projectId, 'teams', 'read');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();

        // Fetch all teams for this project
        const teamsList = await db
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
            .where(eq(teams.projectId, projectId))
            .orderBy(desc(teams.isDefault), desc(teams.createdAt)); // Default team first

        // Fetch member counts for each team
        const memberCounts = await db
            .select({
                teamId: teamMembers.teamId,
                count: sql<number>`COUNT(*)::int`.as('count'),
            })
            .from(teamMembers)
            .innerJoin(teams, eq(teamMembers.teamId, teams.id))
            .where(eq(teams.projectId, projectId))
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
        console.error('Failed to fetch project teams:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch teams' },
            { status: 500 }
        );
    }
}

// POST /api/admin/projects/[projectId]/teams - Create a new team in a project
export async function POST(request: NextRequest, context: RouteParams) {
    try {
        const { projectId } = await context.params;
        const permission = await requireProjectPermission(request, projectId, 'teams', 'create');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await request.json();
        const db = getDrizzleDB();

        // Validate input
        if (!body.name?.trim()) {
            return NextResponse.json({ success: false, error: 'Team name is required' }, { status: 400 });
        }

        const normalizedPermissions = normalizeTeamPermissions(body.permissions);

        const [newTeam] = await db
            .insert(teams)
            .values({
                projectId: projectId,
                name: body.name.trim(),
                description: body.description?.trim() || null,
                permissions: normalizedPermissions,
                isDefault: false, // Only auto-created Admins team is default
            })
            .returning();

        return NextResponse.json({
            success: true,
            data: newTeam,
        });
    } catch (error: unknown) {
        console.error('Failed to create team:', error);
        // Handle unique constraint violation
        const err = error as { code?: string; message?: string };
        if (err.code === '23505' || err.message?.includes('unique')) {
            return NextResponse.json(
                { success: false, error: 'Team name already exists in this project' },
                { status: 400 }
            );
        }
        return NextResponse.json(
            { success: false, error: 'Failed to create team' },
            { status: 500 }
        );
    }
}
