'use client';

import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { TeamPermissions, PermissionScope, PermissionAction } from '@/lib/shared/permission-model';
import { TEAM_PERMISSION_EMPTY } from '@/lib/shared/permission-model';

interface ProjectPermissionsData {
    canAccess: boolean;
    isSuperAdmin: boolean;
    isOwner: boolean;
    permissions: TeamPermissions;
}

interface UseProjectPermissionsReturn {
    /** Whether the permissions have been loaded yet */
    loading: boolean;
    /** The resolved permissions object */
    permissions: TeamPermissions;
    /** Whether the user can access this project at all */
    canAccess: boolean;
    /** Whether the user is the project owner or super admin (full override) */
    isPrivileged: boolean;
    /** Check a single permission: can('charts', 'create') */
    can: <T extends PermissionScope>(scope: T, action: PermissionAction<T>) => boolean;
    /** Refresh the permissions from the server */
    refresh: () => void;
}

export const ProjectPermissionsContext = createContext<{
    projectId: string;
    access: UseProjectPermissionsReturn;
} | null>(null);

export function useProjectPermissions(projectId?: string): UseProjectPermissionsReturn {
    const project = useContext(ProjectPermissionsContext);
    const sharedAccess = project && project.projectId === projectId ? project.access : null;
    const localAccess = useFetchedProjectPermissions(sharedAccess ? undefined : projectId);
    return sharedAccess ?? localAccess;
}

/**
 * Hook to retrieve the current user's resolved permissions for a specific project.
 * Returns helper utilities to check individual permissions.
 *
 * @example
 * const { can, loading, isPrivileged } = useProjectPermissions(projectId);
 * if (can('charts', 'create')) { showCreateButton(); }
 */
function useFetchedProjectPermissions(projectId?: string): UseProjectPermissionsReturn {
    const [result, setResult] = useState<{ projectId: string; data: ProjectPermissionsData } | null>(null);
    const current = result?.projectId === projectId ? result : null;
    const loading = Boolean(projectId) && current === null;
    const data = current?.data ?? emptyProjectAccess;
    const fetchPermissions = useCallback(() => {
        if (!projectId) return;
        const controller = new AbortController();
        void requestPermissions(projectId, controller.signal).then(next => {
            if (!controller.signal.aborted) setResult({ projectId, data: next });
        });
        return () => controller.abort();
    }, [projectId]);

    useEffect(fetchPermissions, [fetchPermissions]);

    const isPrivileged = data.isSuperAdmin || data.isOwner;
    const can = useCallback(<T extends PermissionScope>(scope: T, action: PermissionAction<T>): boolean => {
        const scopePermissions = data.permissions[scope] as unknown as Record<string, boolean>;
        return data.canAccess && (isPrivileged || Boolean(scopePermissions?.[String(action)]));
    }, [data.canAccess, data.permissions, isPrivileged]);

    return {
        loading,
        permissions: data.permissions,
        canAccess: data.canAccess,
        isPrivileged,
        can,
        refresh: fetchPermissions,
    };
}

const emptyProjectAccess: ProjectPermissionsData = {
    canAccess: false,
    isSuperAdmin: false,
    isOwner: false,
    permissions: TEAM_PERMISSION_EMPTY,
};

async function requestPermissions(projectId: string, signal: AbortSignal): Promise<ProjectPermissionsData> {
    try {
        const response = await fetch(`/api/admin/projects/${projectId}/permissions`, { credentials: 'include', signal });
        const { success, data } = await response.json();
        if (response.ok && success && data) {
            return {
                canAccess: data.canAccess,
                isSuperAdmin: data.isSuperAdmin,
                isOwner: data.isOwner,
                permissions: data.permissions || TEAM_PERMISSION_EMPTY,
            };
        }
    } catch (error) {
        if (!signal.aborted) console.error('Failed to fetch project permissions:', error);
    }
    return emptyProjectAccess;
}
