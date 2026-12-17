import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { teamMembers } from '@/lib/drizzle/schema/teams';
import { adminUsers } from '@/lib/drizzle/schema/admin';
import { eq, and } from 'drizzle-orm';
import { getProjectIdFromTeamId, requireProjectPermission } from '@/lib/shared/project-access';
import { syncOpenTeamTasksForMember } from '@/lib/services/workflow-trigger-service';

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

        // Fetch team members with user details
        const members = await db
            .select({
                id: teamMembers.id,
                userId: teamMembers.userId,
                userName: adminUsers.name,
                userEmail: adminUsers.email,
                role: teamMembers.role,
                joinedAt: teamMembers.joinedAt,
            })
            .from(teamMembers)
            .innerJoin(adminUsers, eq(teamMembers.userId, adminUsers.id))
            .where(eq(teamMembers.teamId, teamId));

        return NextResponse.json({
            success: true,
            data: members,
        });
    } catch (error) {
        console.error('Failed to fetch team members:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch team members' },
            { status: 500 }
        );
    }
}

export async function POST(request: NextRequest, context: RouteParams) {
    try {
        const { teamId } = await context.params;
        const projectId = await getProjectIdFromTeamId(teamId);
        if (!projectId) {
            return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
        }

        const permission = await requireProjectPermission(request, projectId, 'teams', 'manageMembers');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await request.json();
        const db = getDrizzleDB();

        // Verify user to add exists
        const [targetUser] = await db
            .select({ id: adminUsers.id })
            .from(adminUsers)
            .where(and(eq(adminUsers.id, body.userId), eq(adminUsers.isActive, true)))
            .limit(1);

        if (!targetUser) {
            return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
        }

        // Check if user is already in team
        const [existingMember] = await db
            .select({ id: teamMembers.id })
            .from(teamMembers)
            .where(and(
                eq(teamMembers.teamId, teamId),
                eq(teamMembers.userId, body.userId)
            ))
            .limit(1);

        if (existingMember) {
            return NextResponse.json(
                { success: false, error: 'User is already a member of this team' },
                { status: 400 }
            );
        }

        // Save membership and inherited tasks together so a failed sync can be retried.
        const { newMember, syncedTasks } = await db.transaction(async (tx) => {
            const [newMember] = await tx.insert(teamMembers).values({
                teamId,
                userId: body.userId,
                role: body.role || 'member',
            }).returning();
            const syncedTasks = await syncOpenTeamTasksForMember({
                projectId,
                teamId,
                userId: body.userId,
            }, tx);
            return { newMember, syncedTasks };
        });

        // Fetch member with user details
        const [memberWithUser] = await db
            .select({
                id: teamMembers.id,
                userId: teamMembers.userId,
                userName: adminUsers.name,
                userEmail: adminUsers.email,
                role: teamMembers.role,
                joinedAt: teamMembers.joinedAt,
            })
            .from(teamMembers)
            .innerJoin(adminUsers, eq(teamMembers.userId, adminUsers.id))
            .where(eq(teamMembers.id, newMember.id))
            .limit(1);

        return NextResponse.json({
            success: true,
            data: memberWithUser,
            syncedTasks,
        });
    } catch (error: unknown) {
        console.error('Failed to add team member:', error);
        const err = error as { code?: string; message?: string };
        if (err.code === '23505' || err.message?.includes('unique')) {
            return NextResponse.json(
                { success: false, error: 'User is already a member of this team' },
                { status: 400 }
            );
        }
        return NextResponse.json(
            { success: false, error: 'Failed to add team member' },
            { status: 500 }
        );
    }
}
