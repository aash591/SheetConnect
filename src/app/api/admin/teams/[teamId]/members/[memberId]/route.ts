import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { teamMembers } from '@/lib/drizzle/schema/teams';
import { adminUsers } from '@/lib/drizzle/schema/admin';
import { eq, and } from 'drizzle-orm';
import { getProjectIdFromTeamId, requireProjectPermission } from '@/lib/shared/project-access';
import { syncOpenTeamTasksForMember } from '@/lib/services/workflow-trigger-service';

type RouteParams = { params: Promise<{ teamId: string; memberId: string }> };

export async function GET(request: NextRequest, context: RouteParams) {
    try {
        const { teamId, memberId } = await context.params;
        const projectId = await getProjectIdFromTeamId(teamId);
        if (!projectId) {
            return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
        }

        const permission = await requireProjectPermission(request, projectId, 'teams', 'read');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();

        const [member] = await db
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
            .where(and(
                eq(teamMembers.id, memberId),
                eq(teamMembers.teamId, teamId)
            ))
            .limit(1);

        if (!member) {
            return NextResponse.json({ success: false, error: 'Team member not found' }, { status: 404 });
        }

        return NextResponse.json({
            success: true,
            data: member,
        });
    } catch (error) {
        console.error('Failed to fetch team member:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch team member' },
            { status: 500 }
        );
    }
}

export async function PUT(request: NextRequest, context: RouteParams) {
    try {
        const { teamId, memberId } = await context.params;
        const projectId = await getProjectIdFromTeamId(teamId);
        if (!projectId) {
            return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
        }

        const permission = await requireProjectPermission(request, projectId, 'teams', 'manageMembers');
        if (!permission.ok) {
            return permission.response;
        }
        const { user, access } = permission;


        const body = await request.json();
        const db = getDrizzleDB();

        const [member] = await db
            .select({
                id: teamMembers.id,
                userId: teamMembers.userId
            })
            .from(teamMembers)
            .where(and(
                eq(teamMembers.id, memberId),
                eq(teamMembers.teamId, teamId)
            ))
            .limit(1);

        if (!member) {
            return NextResponse.json({ success: false, error: 'Team member not found' }, { status: 404 });
        }

        // Prevent users from editing themselves (but allow super_admin and project owner to edit anyone)
        if (member.userId === user.id && user.role !== 'super_admin' && !access.isOwner) {
            return NextResponse.json({
                success: false,
                error: 'You cannot edit your own team membership. Another admin must edit it.'
            }, { status: 400 });
        }

        const syncedTasks = await db.transaction(async (tx) => {
            const [updated] = await tx.update(teamMembers)
                .set({ role: body.role || 'member' })
                .where(and(eq(teamMembers.id, memberId), eq(teamMembers.teamId, teamId)))
                .returning({ userId: teamMembers.userId });
            if (!updated) return null;
            const [activeUser] = await tx.select({ id: adminUsers.id }).from(adminUsers)
                .where(and(eq(adminUsers.id, updated.userId), eq(adminUsers.isActive, true)));
            return activeUser ? syncOpenTeamTasksForMember({ projectId, teamId, userId: activeUser.id }, tx) : 0;
        });

        if (syncedTasks === null) {
            return NextResponse.json({ success: false, error: 'Team member not found' }, { status: 404 });
        }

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
            .where(eq(teamMembers.id, memberId))
            .limit(1);

        return NextResponse.json({
            success: true,
            data: memberWithUser,
            syncedTasks,
        });
    } catch (error) {
        console.error('Failed to update team member:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to update team member' },
            { status: 500 }
        );
    }
}

export async function DELETE(request: NextRequest, context: RouteParams) {
    try {
        const { teamId, memberId } = await context.params;
        const projectId = await getProjectIdFromTeamId(teamId);
        if (!projectId) {
            return NextResponse.json({ success: false, error: 'Team not found' }, { status: 404 });
        }

        const permission = await requireProjectPermission(request, projectId, 'teams', 'manageMembers');
        if (!permission.ok) {
            return permission.response;
        }
        const { user, access } = permission;

        const db = getDrizzleDB();

        const [member] = await db
            .select({
                id: teamMembers.id,
                userId: teamMembers.userId
            })
            .from(teamMembers)
            .where(and(
                eq(teamMembers.id, memberId),
                eq(teamMembers.teamId, teamId)
            ))
            .limit(1);

        if (!member) {
            return NextResponse.json({ success: false, error: 'Team member not found' }, { status: 404 });
        }

        // Prevent users from removing themselves (but allow super_admin and project owner to remove anyone)
        if (member.userId === user.id && user.role !== 'super_admin' && !access.isOwner) {
            return NextResponse.json({
                success: false,
                error: 'You cannot remove yourself from the team. Another admin must remove you.'
            }, { status: 400 });
        }

        await db.delete(teamMembers).where(eq(teamMembers.id, memberId));

        return NextResponse.json({
            success: true,
            message: 'Team member removed successfully',
        });
    } catch (error) {
        console.error('Failed to remove team member:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to remove team member' },
            { status: 500 }
        );
    }
}
