'use client';

import { useState, useEffect, useCallback } from 'react';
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

/**
 * Hook to retrieve the current user's resolved permissions for a specific project.
 * Returns helper utilities to check individual permissions.
 *
 * @example
 * const { can, loading, isPrivileged } = useProjectPermissions(projectId);
 * if (can('charts', 'create')) { showCreateButton(); }
 */
export function useProjectPermissions(projectId?: string): UseProjectPermissionsReturn {
    const [loading, setLoading] = useState(true);
    const [data, setData] = useState<ProjectPermissionsData>({
        canAccess: false,
        isSuperAdmin: false,
        isOwner: false,
        permissions: { ...TEAM_PERMISSION_EMPTY },
    });

    const fetchPermissions = useCallback(async () => {
        if (!projectId) {
            setLoading(false);
            return;
        }

        setLoading(true);
        try {
            const res = await fetch(`/api/admin/projects/${projectId}/permissions`, {
                credentials: 'include',
            });
            const json = await res.json();
            if (json.success && json.data) {
                setData({
                    canAccess: json.data.canAccess,
                    isSuperAdmin: json.data.isSuperAdmin,
                    isOwner: json.data.isOwner,
                    permissions: json.data.permissions || TEAM_PERMISSION_EMPTY,
                });
            }
        } catch (err) {
            console.error('Failed to fetch project permissions:', err);
        } finally {
            setLoading(false);
        }
    }, [projectId]);

    useEffect(() => {
        fetchPermissions();
    }, [fetchPermissions]);

    const isPrivileged = data.isSuperAdmin || data.isOwner;

    const can = useCallback(<T extends PermissionScope>(
        scope: T,
        action: PermissionAction<T>
    ): boolean => {
        // While loading, default to hiding restricted items
        if (loading) return false;
        // If the user cannot access this project, deny all
        if (!data.canAccess) return false;
        // Privileged users (super_admin / owner) can do everything
        if (isPrivileged) return true;
        // Check from the merged team permissions
        const scopePerms = data.permissions[scope] as unknown as Record<string, boolean>;
        return Boolean(scopePerms?.[String(action)]);
    }, [loading, isPrivileged, data.permissions]);

    return {
        loading,
        permissions: data.permissions,
        canAccess: data.canAccess,
        isPrivileged,
        can,
        refresh: fetchPermissions,
    };
}
