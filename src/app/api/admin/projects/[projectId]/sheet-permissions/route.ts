import { NextRequest, NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { ObjectScope, UnitAction, UnitRole } from '@univerjs/protocol';
import { getDrizzleDB } from '@/lib/drizzle/db';
import {
    adminUsers,
    projects,
    sheetPermissionState,
    teamMembers,
    teams,
    type StoredSheetPermissionObject,
} from '@/lib/drizzle/schema';
import { resolveProjectAccessContext } from '@/lib/shared/project-access';
import { getCurrentUser } from '@/lib/shared/get-current-user';

type RouteContext = { params: Promise<{ projectId: string }> };

interface SheetPermissionUser {
    id: string;
    name: string;
    email: string | null;
}

interface AuthorizationRequest {
    operation?: string;
    payload?: Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
}

function normalizeObjects(value: unknown): StoredSheetPermissionObject[] {
    return Array.isArray(value)
        ? value.filter((item): item is StoredSheetPermissionObject => {
            return Boolean(item && typeof item === 'object' && typeof (item as StoredSheetPermissionObject).objectID === 'string');
        })
        : [];
}

async function getProjectUsers(projectId: string): Promise<SheetPermissionUser[]> {
    const db = getDrizzleDB();
    const [project, members] = await Promise.all([
        db
            .select({
                id: adminUsers.id,
                name: adminUsers.name,
                email: adminUsers.email,
            })
            .from(projects)
            .leftJoin(adminUsers, eq(projects.ownerId, adminUsers.id))
            .where(eq(projects.id, projectId))
            .limit(1),
        db
            .selectDistinct({
                id: adminUsers.id,
                name: adminUsers.name,
                email: adminUsers.email,
            })
            .from(teamMembers)
            .innerJoin(teams, eq(teamMembers.teamId, teams.id))
            .innerJoin(adminUsers, eq(teamMembers.userId, adminUsers.id))
            .where(eq(teams.projectId, projectId)),
    ]);

    const users = new Map<string, SheetPermissionUser>();
    [...project, ...members].forEach((user) => {
        if (!user.id) return;
        users.set(user.id, {
            id: user.id,
            name: user.name || user.email || 'User',
            email: user.email || null,
        });
    });

    return Array.from(users.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function findCollaboratorRole(permission: StoredSheetPermissionObject, userId: string): number | null {
    const collaborator = permission.collaborators?.find((candidate) => {
        return candidate.id === userId || candidate.subject?.userID === userId;
    });
    return collaborator ? Number(collaborator.role) : null;
}

function projectUserToCollaborator(user: SheetPermissionUser) {
    return {
        id: user.id,
        role: UnitRole.Editor,
        subject: {
            userID: user.id,
            name: user.name,
            avatar: '',
        },
    };
}

function isActionAllowed(
    permission: StoredSheetPermissionObject,
    action: number,
    userId: string,
    isPrivileged: boolean
): boolean {
    const isCreator = permission.creator?.userID === userId;
    if (isPrivileged || isCreator) return true;

    const collaboratorRole = findCollaboratorRole(permission, userId);
    const isViewAction = action === UnitAction.View;
    const scope = isViewAction ? permission.scope?.read : permission.scope?.edit;

    if (scope === ObjectScope.OneSelf) return false;
    if (scope === ObjectScope.SomeCollaborator && collaboratorRole === null) return false;

    const effectiveRole = collaboratorRole ?? UnitRole.Reader;
    const requiredRole = permission.strategies?.find((strategy) => Number(strategy.action) === action)?.role
        ?? (isViewAction ? UnitRole.Reader : UnitRole.Editor);

    return effectiveRole >= Number(requiredRole);
}

function withAllowedActions(
    permission: StoredSheetPermissionObject,
    requestedActions: number[],
    userId: string,
    isPrivileged: boolean
): StoredSheetPermissionObject {
    return {
        ...permission,
        actions: requestedActions.map((action) => ({
            action,
            allowed: isActionAllowed(permission, action, userId, isPrivileged),
        })),
    };
}

async function readState(projectId: string) {
    const db = getDrizzleDB();
    const [state] = await db
        .select()
        .from(sheetPermissionState)
        .where(eq(sheetPermissionState.projectId, projectId))
        .limit(1);

    return {
        resources: Array.isArray(state?.resources) ? state.resources : [],
        objects: normalizeObjects(state?.objects),
    };
}

async function writeState(
    projectId: string,
    state: { resources?: unknown[]; objects?: StoredSheetPermissionObject[] }
) {
    const db = getDrizzleDB();
    const existing = await readState(projectId);
    const resources = state.resources ?? existing.resources;
    const objects = state.objects ?? existing.objects;

    await db
        .insert(sheetPermissionState)
        .values({ projectId, resources, objects, updatedAt: new Date() })
        .onConflictDoUpdate({
            target: sheetPermissionState.projectId,
            set: { resources, objects, updatedAt: new Date() },
        });
}

export async function GET(request: NextRequest, context: RouteContext) {
    const { projectId } = await context.params;
    const user = await getCurrentUser(request);
    if (!user) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const access = await resolveProjectAccessContext(projectId, user);
    if (!access?.canAccess || !access.permissions.sheets.read) {
        return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
    }

    const [state, users] = await Promise.all([readState(projectId), getProjectUsers(projectId)]);

    return NextResponse.json({
        success: true,
        data: {
            resources: state.resources,
            hasProtection: state.resources.length > 0 || state.objects.length > 0,
            users,
            currentUser: {
                id: user.id,
                name: user.name || user.email || 'User',
                email: user.email || null,
            },
            canManage: access.isOwner || access.isSuperAdmin,
        },
    });
}

export async function POST(request: NextRequest, context: RouteContext) {
    const { projectId } = await context.params;
    const user = await getCurrentUser(request);
    if (!user) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const access = await resolveProjectAccessContext(projectId, user);
    if (!access?.canAccess || !access.permissions.sheets.read) {
        return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({})) as AuthorizationRequest;
    const operation = String(body.operation || '');
    const payload = asRecord(body.payload);
    const canManage = access.isOwner || access.isSuperAdmin;
    const readOperations = new Set(['allowed', 'batchAllowed', 'list', 'listRoles', 'listCollaborators']);

    if (!readOperations.has(operation) && !canManage) {
        return NextResponse.json({ success: false, error: 'Only the project owner can manage sheet protection' }, { status: 403 });
    }

    const state = await readState(projectId);
    let objects = [...state.objects];

    if (operation === 'saveResources') {
        const resources = Array.isArray(payload.resources) ? payload.resources : [];
        await writeState(projectId, { resources });
        return NextResponse.json({ success: true, data: null });
    }

    if (operation === 'create') {
        const config = asRecord(payload.config);
        const rangeConfig = asRecord(config.selectRangeObject);
        const worksheetConfig = asRecord(config.worksheetObject);
        const objectConfig = Object.keys(rangeConfig).length > 0 ? rangeConfig : worksheetConfig;
        const objectID = crypto.randomUUID();
        const collaborators = Array.isArray(objectConfig.collaborators) ? objectConfig.collaborators : [];
        const permission: StoredSheetPermissionObject = {
            objectID,
            unitID: String(objectConfig.unitID || config.unitID || `workbook-${projectId}`),
            objectType: Number(config.objectType ?? 0),
            name: String(objectConfig.name || 'Protected range'),
            shareOn: false,
            shareRole: UnitRole.Owner,
            shareScope: -1,
            scope: asRecord(objectConfig.scope) as { read?: number; edit?: number },
            creator: {
                userID: user.id,
                name: user.name || user.email || 'User',
                avatar: '',
            },
            strategies: Array.isArray(objectConfig.strategies)
                ? objectConfig.strategies as Array<{ action: number; role: number }>
                : [],
            collaborators: collaborators as StoredSheetPermissionObject['collaborators'],
        };
        objects.push(permission);
        await writeState(projectId, { objects });
        return NextResponse.json({ success: true, data: objectID });
    }

    if (operation === 'update') {
        const config = asRecord(payload.config);
        const objectID = String(config.objectID || '');
        objects = objects.map((permission) => permission.objectID === objectID
            ? {
                ...permission,
                ...config,
                objectID: permission.objectID,
                collaborators: Array.isArray(asRecord(config.collaborators).collaborators)
                    ? asRecord(config.collaborators).collaborators as StoredSheetPermissionObject['collaborators']
                    : permission.collaborators,
            }
            : permission);
        await writeState(projectId, { objects });
        return NextResponse.json({ success: true, data: null });
    }

    if (operation === 'deleteCollaborator' || operation === 'updateCollaborator' || operation === 'createCollaborator' || operation === 'putCollaborators') {
        const config = asRecord(payload.config);
        const objectID = String(config.objectID || '');
        objects = objects.map((permission) => {
            if (permission.objectID !== objectID) return permission;
            const current = [...(permission.collaborators || [])];
            if (operation === 'putCollaborators') {
                return { ...permission, collaborators: Array.isArray(config.collaborators) ? config.collaborators as StoredSheetPermissionObject['collaborators'] : [] };
            }
            if (operation === 'deleteCollaborator') {
                const collaboratorID = String(config.collaboratorID || '');
                return { ...permission, collaborators: current.filter((item) => item.id !== collaboratorID && item.subject?.userID !== collaboratorID) };
            }

            if (operation === 'createCollaborator') {
                const additions = Array.isArray(config.collaborators)
                    ? config.collaborators as NonNullable<StoredSheetPermissionObject['collaborators']>
                    : [];
                const additionIDs = new Set(additions.map((item) => item.id || item.subject?.userID).filter(Boolean));
                return {
                    ...permission,
                    collaborators: [
                        ...current.filter((item) => !additionIDs.has(item.id || item.subject?.userID)),
                        ...additions,
                    ],
                };
            }

            const collaborator = asRecord(config.collaborator) as unknown as NonNullable<StoredSheetPermissionObject['collaborators']>[number];
            if (!collaborator || (!collaborator.id && !collaborator.subject?.userID)) return permission;
            const collaboratorID = collaborator.id || collaborator.subject?.userID;
            const next = current.filter((item) => item.id !== collaboratorID && item.subject?.userID !== collaboratorID);
            next.push(collaborator);
            return { ...permission, collaborators: next };
        });
        await writeState(projectId, { objects });
        return NextResponse.json({ success: true, data: null });
    }

    if (operation === 'listCollaborators') {
        const config = asRecord(payload.config);
        const objectID = String(config.objectID || '');

        // Univer uses the workbook itself as a directory lookup when the
        // "Add person" dialog opens. Return all users who belong to this
        // project; the UI filters out the current user on its side.
        if (objectID === `workbook-${projectId}`) {
            const projectUsers = await getProjectUsers(projectId);
            return NextResponse.json({
                success: true,
                data: projectUsers.map(projectUserToCollaborator),
            });
        }

        const permission = objects.find((candidate) => candidate.objectID === objectID);
        return NextResponse.json({ success: true, data: permission?.collaborators || [] });
    }

    if (operation === 'listRoles') {
        return NextResponse.json({
            success: true,
            data: {
                roles: [
                    { role: UnitRole.Reader, name: 'Reader' },
                    { role: UnitRole.Editor, name: 'Editor' },
                    { role: UnitRole.Owner, name: 'Owner' },
                ],
                actions: Object.values(UnitAction).filter((value): value is number => typeof value === 'number' && value >= 0),
            },
        });
    }

    if (operation === 'list') {
        const config = asRecord(payload.config);
        const objectIDs = Array.isArray(config.objectIDs) ? config.objectIDs.map(String) : [];
        const actions = Array.isArray(config.actions) ? config.actions.map(Number) : [];
        const data = objects
            .filter((permission) => objectIDs.includes(permission.objectID))
            .map((permission) => withAllowedActions(permission, actions, user.id, canManage));
        return NextResponse.json({ success: true, data });
    }

    if (operation === 'allowed') {
        const config = asRecord(payload.config);
        const permission = objects.find((candidate) => candidate.objectID === String(config.objectID || ''));
        const actions = Array.isArray(config.actions) ? config.actions.map(Number) : [];
        const data = actions.map((action) => ({
            action,
            allowed: permission ? isActionAllowed(permission, action, user.id, canManage) : true,
        }));
        return NextResponse.json({ success: true, data });
    }

    if (operation === 'batchAllowed') {
        const configs = Array.isArray(payload.configs) ? payload.configs.map(asRecord) : [];
        const data = configs.map((config) => {
            const permission = objects.find((candidate) => candidate.objectID === String(config.objectID || ''));
            const actions = Array.isArray(config.actions) ? config.actions.map(Number) : [];
            return {
                objectID: String(config.objectID || ''),
                unitID: String(config.unitID || ''),
                actions: actions.map((action) => ({
                    action,
                    allowed: permission ? isActionAllowed(permission, action, user.id, canManage) : true,
                })),
            };
        });
        return NextResponse.json({ success: true, data });
    }

    return NextResponse.json({ success: false, error: 'Unsupported authorization operation' }, { status: 400 });
}
