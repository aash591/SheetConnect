import type { IAuthzIoService } from '@univerjs/core';
import type {
    IActionInfo,
    IAllowedRequest,
    IBatchAllowedResponse,
    ICollaborator,
    ICreateCollaboratorRequest,
    ICreateRequest,
    IDeleteCollaboratorRequest,
    IListCollaboratorRequest,
    IListCollaboratorResponse,
    IListPermPointRequest,
    IListPermPointResponse,
    IListRolesRequest,
    IListRolesResponse,
    IPutCollaboratorsRequest,
    IUpdateCollaboratorRequest,
    IUpdatePermPointRequest,
} from '@univerjs/protocol';

interface SheetPermissionApiResponse<T> {
    success?: boolean;
    data?: T;
    error?: string;
}

export interface SheetPermissionBootstrap {
    resources: unknown[];
    hasProtection: boolean;
    users: Array<{ id: string; name: string; email: string | null }>;
    currentUser: { id: string; name: string; email: string | null };
    canManage: boolean;
}

export async function loadSheetPermissionBootstrap(projectId: string): Promise<SheetPermissionBootstrap> {
    const response = await fetch(`/api/admin/projects/${projectId}/sheet-permissions`, {
        credentials: 'include',
    });
    const result = await response.json().catch(() => null) as SheetPermissionApiResponse<SheetPermissionBootstrap> | null;

    if (!response.ok || !result?.success || !result.data) {
        throw new Error(result?.error || 'Unable to load sheet protection');
    }

    return result.data;
}

async function callSheetPermissionApi<T>(
    projectId: string,
    operation: string,
    payload: Record<string, unknown>
): Promise<T> {
    const response = await fetch(`/api/admin/projects/${projectId}/sheet-permissions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ operation, payload }),
    });
    const result = await response.json().catch(() => null) as SheetPermissionApiResponse<T> | null;

    if (!response.ok || !result?.success) {
        throw new Error(result?.error || 'Unable to update sheet protection');
    }

    return result.data as T;
}

/** API-backed replacement for Univer's non-persistent local authorization mock. */
export class ProjectSheetAuthzService implements IAuthzIoService {
    constructor(private readonly projectId: string) { }

    create(config: ICreateRequest): Promise<string> {
        return callSheetPermissionApi<string>(this.projectId, 'create', { config });
    }

    allowed(config: IAllowedRequest): Promise<IActionInfo[]> {
        return callSheetPermissionApi<IActionInfo[]>(this.projectId, 'allowed', { config });
    }

    batchAllowed(configs: IAllowedRequest[]): Promise<IBatchAllowedResponse['objectActions']> {
        return callSheetPermissionApi<IBatchAllowedResponse['objectActions']>(this.projectId, 'batchAllowed', { configs });
    }

    list(config: IListPermPointRequest): Promise<IListPermPointResponse['objects']> {
        return callSheetPermissionApi<IListPermPointResponse['objects']>(this.projectId, 'list', { config });
    }

    listRoles(config: IListRolesRequest): Promise<{
        roles: IListRolesResponse['roles'];
        actions: IListRolesResponse['actions'];
    }> {
        return callSheetPermissionApi(this.projectId, 'listRoles', { config });
    }

    update(config: IUpdatePermPointRequest): Promise<void> {
        return callSheetPermissionApi<void>(this.projectId, 'update', { config });
    }

    listCollaborators(config: IListCollaboratorRequest): Promise<IListCollaboratorResponse['collaborators']> {
        return callSheetPermissionApi<IListCollaboratorResponse['collaborators']>(this.projectId, 'listCollaborators', { config });
    }

    updateCollaborator(config: IUpdateCollaboratorRequest): Promise<void> {
        return callSheetPermissionApi<void>(this.projectId, 'updateCollaborator', { config });
    }

    deleteCollaborator(config: IDeleteCollaboratorRequest): Promise<void> {
        return callSheetPermissionApi<void>(this.projectId, 'deleteCollaborator', { config });
    }

    createCollaborator(config: ICreateCollaboratorRequest): Promise<void> {
        return callSheetPermissionApi<void>(this.projectId, 'createCollaborator', { config });
    }

    putCollaborators(config: IPutCollaboratorsRequest): Promise<void> {
        return callSheetPermissionApi<void>(this.projectId, 'putCollaborators', { config });
    }
}

export async function saveSheetPermissionResources(projectId: string, resources: unknown[]): Promise<void> {
    await callSheetPermissionApi<void>(projectId, 'saveResources', { resources });
}

export function toUniverCollaborator(user: { id: string; name: string }): ICollaborator {
    return {
        id: user.id,
        role: 1,
        subject: {
            userID: user.id,
            name: user.name,
            avatar: '',
        },
    };
}
