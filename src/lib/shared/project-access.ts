import { NextRequest, NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { projects, tableColumns, tableRows, tables, teamMembers, teams, workflows } from '@/lib/drizzle/schema';
import { getCurrentUser, type CurrentUser } from '@/lib/shared/get-current-user';
import {
    cloneTeamPermissions,
    hasTeamPermission,
    mergeTeamPermissions,
    normalizeTeamPermissions,
    PermissionAction,
    PermissionScope,
    TeamPermissions,
    TEAM_PERMISSION_EMPTY,
    TEAM_PERMISSION_FULL,
} from '@/lib/shared/permission-model';

export interface ProjectAccessContext {
    projectId: string;
    ownerId: string | null;
    isSuperAdmin: boolean;
    isOwner: boolean;
    teamIds: string[];
    permissions: TeamPermissions;
    canAccess: boolean;
}

export type ProjectPermissionResult =
    | { ok: true; user: CurrentUser; access: ProjectAccessContext }
    | { ok: false; response: NextResponse };

export function forbiddenResponse(error: string): NextResponse {
    return NextResponse.json({ success: false, error }, { status: 403 });
}

export async function resolveProjectAccessContext(
    projectId: string,
    user: CurrentUser
): Promise<ProjectAccessContext | null> {
    const db = getDrizzleDB();

    const [project] = await db
        .select({
            id: projects.id,
            ownerId: projects.ownerId,
        })
        .from(projects)
        .where(eq(projects.id, projectId))
        .limit(1);

    if (!project) {
        return null;
    }

    if (user.role === 'super_admin') {
        return {
            projectId,
            ownerId: project.ownerId,
            isSuperAdmin: true,
            isOwner: true,
            teamIds: [],
            permissions: cloneTeamPermissions(TEAM_PERMISSION_FULL),
            canAccess: true,
        };
    }

    if (project.ownerId === user.id) {
        return {
            projectId,
            ownerId: project.ownerId,
            isSuperAdmin: false,
            isOwner: true,
            teamIds: [],
            permissions: cloneTeamPermissions(TEAM_PERMISSION_FULL),
            canAccess: true,
        };
    }

    const membershipRows = await db
        .select({
            teamId: teams.id,
            isDefault: teams.isDefault,
            permissions: teams.permissions,
        })
        .from(teamMembers)
        .innerJoin(teams, eq(teamMembers.teamId, teams.id))
        .where(and(
            eq(teamMembers.userId, user.id),
            eq(teams.projectId, projectId),
        ));

    const canAccess = membershipRows.length > 0;
    const mergedPermissions = canAccess
        ? mergeTeamPermissions(
            membershipRows.map((membership) =>
                normalizeTeamPermissions(membership.permissions, {
                    isDefaultTeam: Boolean(membership.isDefault),
                })
            )
        )
        : cloneTeamPermissions(TEAM_PERMISSION_EMPTY);

    return {
        projectId,
        ownerId: project.ownerId,
        isSuperAdmin: false,
        isOwner: false,
        teamIds: membershipRows.map((membership) => membership.teamId),
        permissions: mergedPermissions,
        canAccess,
    };
}

export async function requireProjectPermission<TScope extends PermissionScope>(
    request: NextRequest,
    projectId: string,
    scope: TScope,
    action: PermissionAction<TScope>
): Promise<ProjectPermissionResult> {
    const user = await getCurrentUser(request);
    if (!user) {
        return {
            ok: false,
            response: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }),
        };
    }

    const access = await resolveProjectAccessContext(projectId, user);
    if (!access) {
        return {
            ok: false,
            response: NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 }),
        };
    }

    if (!access.canAccess) {
        return {
            ok: false,
            response: forbiddenResponse('Access denied'),
        };
    }

    if (!hasTeamPermission(access.permissions, scope, action)) {
        return {
            ok: false,
            response: forbiddenResponse(`Missing permission: ${scope}.${String(action)}`),
        };
    }

    return { ok: true, user, access };
}

export async function canUserCreateProjects(user: CurrentUser): Promise<boolean> {
    // Super admins can always create projects
    if (user.role === 'super_admin') {
        return true;
    }

    // For admin and member roles, check team-based permissions
    const db = getDrizzleDB();
    const membershipRows = await db
        .select({
            isDefault: teams.isDefault,
            permissions: teams.permissions,
        })
        .from(teamMembers)
        .innerJoin(teams, eq(teamMembers.teamId, teams.id))
        .where(eq(teamMembers.userId, user.id));

    // If user is in any team that grants projects.create, allow it
    const hasPermissionFromTeams = membershipRows.some((membership) =>
        normalizeTeamPermissions(membership.permissions, {
            isDefaultTeam: Boolean(membership.isDefault),
        }).projects.create
    );

    // Admins can also create projects if they own any existing project
    // (backward compatibility — they could always create before)
    if (!hasPermissionFromTeams && user.role === 'admin') {
        return true;
    }

    return hasPermissionFromTeams;
}

export async function getProjectIdFromTableId(tableId: string): Promise<string | null> {
    const db = getDrizzleDB();
    const [table] = await db
        .select({
            projectId: tables.projectId,
        })
        .from(tables)
        .where(eq(tables.id, tableId))
        .limit(1);

    return table?.projectId || null;
}

export async function getTableIdFromColumnId(columnId: string): Promise<string | null> {
    const db = getDrizzleDB();
    const [column] = await db
        .select({
            tableId: tableColumns.tableId,
        })
        .from(tableColumns)
        .where(eq(tableColumns.id, columnId))
        .limit(1);

    return column?.tableId || null;
}

export async function getProjectIdFromRowId(rowId: string): Promise<string | null> {
    const db = getDrizzleDB();
    const [row] = await db
        .select({
            projectId: tables.projectId,
        })
        .from(tableRows)
        .innerJoin(tables, eq(tableRows.tableId, tables.id))
        .where(eq(tableRows.id, rowId))
        .limit(1);

    return row?.projectId || null;
}

export async function getProjectIdFromTeamId(teamId: string): Promise<string | null> {
    const db = getDrizzleDB();
    const [team] = await db
        .select({
            projectId: teams.projectId,
        })
        .from(teams)
        .where(eq(teams.id, teamId))
        .limit(1);

    return team?.projectId || null;
}

export async function getProjectIdFromWorkflowId(workflowId: string): Promise<string | null> {
    const db = getDrizzleDB();
    const [workflow] = await db
        .select({
            projectId: workflows.projectId,
        })
        .from(workflows)
        .where(eq(workflows.id, workflowId))
        .limit(1);

    return workflow?.projectId || null;
}
