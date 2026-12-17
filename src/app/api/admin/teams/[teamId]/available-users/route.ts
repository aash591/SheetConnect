import { NextRequest, NextResponse } from 'next/server';
import { and, asc, eq, ilike, notInArray, or } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { adminUsers } from '@/lib/drizzle/schema/admin';
import { teamMembers } from '@/lib/drizzle/schema/teams';
import { applyAPISecurityHeaders } from '@/lib/shared/security/security-headers';
import { getProjectIdFromTeamId, requireProjectPermission } from '@/lib/shared/project-access';

type RouteParams = { params: Promise<{ teamId: string }> };

export async function GET(request: NextRequest, context: RouteParams) {
    try {
        const { teamId } = await context.params;
        const projectId = await getProjectIdFromTeamId(teamId);
        if (!projectId) {
            return NextResponse.json(
                { success: false, error: 'Team not found' },
                { status: 404 }
            );
        }

        const permission = await requireProjectPermission(request, projectId, 'teams', 'manageMembers');
        if (!permission.ok) {
            return permission.response;
        }

        const { searchParams } = new URL(request.url);
        const searchQuery = searchParams.get('search')?.trim() || '';
        const searchPattern = `%${searchQuery}%`;

        const db = getDrizzleDB();
        const existingMembers = await db
            .select({ userId: teamMembers.userId })
            .from(teamMembers)
            .where(eq(teamMembers.teamId, teamId));

        const existingUserIds = existingMembers.map((member) => member.userId);
        const conditions = [eq(adminUsers.isActive, true)];

        if (existingUserIds.length > 0) {
            conditions.push(notInArray(adminUsers.id, existingUserIds));
        }

        if (searchQuery) {
            conditions.push(or(
                ilike(adminUsers.name, searchPattern),
                ilike(adminUsers.email, searchPattern),
                ilike(adminUsers.phone, searchPattern)
            )!);
        }

        const users = await db
            .select({
                id: adminUsers.id,
                name: adminUsers.name,
                email: adminUsers.email,
                phone: adminUsers.phone,
            })
            .from(adminUsers)
            .where(and(...conditions))
            .orderBy(asc(adminUsers.name))
            .limit(100);

        return applyAPISecurityHeaders(NextResponse.json({
            success: true,
            data: users,
        }));
    } catch (error) {
        console.error('Failed to fetch available users for team:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch available users' },
            { status: 500 }
        );
    }
}
