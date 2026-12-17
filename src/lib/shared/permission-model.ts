export interface ProjectPermissions {
    read: boolean;
    create: boolean;
    update: boolean;
    delete: boolean;
}

export interface SheetPermissions {
    read: boolean;
    create: boolean;
    edit: boolean;
    delete: boolean;
}

export interface ChartPermissions {
    read: boolean;
    create: boolean;
    edit: boolean;
    delete: boolean;
}

export interface ActionPermissions {
    read: boolean;
    create: boolean;
    edit: boolean;
    delete: boolean;
}

export interface TeamManagementPermissions {
    read: boolean;
    create: boolean;
    edit: boolean;
    delete: boolean;
    manageMembers: boolean;
}

export interface TeamPermissions {
    projects: ProjectPermissions;
    sheets: SheetPermissions;
    charts: ChartPermissions;
    actions: ActionPermissions;
    teams: TeamManagementPermissions;
}

export type PermissionScope = keyof TeamPermissions;
export type PermissionAction<TScope extends PermissionScope> = keyof TeamPermissions[TScope];

export const TEAM_PERMISSION_DEFAULTS: TeamPermissions = {
    projects: {
        read: true,
        create: false,
        update: false,
        delete: false,
    },
    sheets: {
        read: true,
        create: false,
        edit: false,
        delete: false,
    },
    charts: {
        read: true,
        create: false,
        edit: false,
        delete: false,
    },
    actions: {
        read: true,
        create: false,
        edit: false,
        delete: false,
    },
    teams: {
        read: true,
        create: false,
        edit: false,
        delete: false,
        manageMembers: false,
    },
};

export const TEAM_PERMISSION_EMPTY: TeamPermissions = {
    projects: {
        read: false,
        create: false,
        update: false,
        delete: false,
    },
    sheets: {
        read: false,
        create: false,
        edit: false,
        delete: false,
    },
    charts: {
        read: false,
        create: false,
        edit: false,
        delete: false,
    },
    actions: {
        read: false,
        create: false,
        edit: false,
        delete: false,
    },
    teams: {
        read: false,
        create: false,
        edit: false,
        delete: false,
        manageMembers: false,
    },
};

export const TEAM_PERMISSION_FULL: TeamPermissions = {
    projects: {
        read: true,
        create: true,
        update: true,
        delete: true,
    },
    sheets: {
        read: true,
        create: true,
        edit: true,
        delete: true,
    },
    charts: {
        read: true,
        create: true,
        edit: true,
        delete: true,
    },
    actions: {
        read: true,
        create: true,
        edit: true,
        delete: true,
    },
    teams: {
        read: true,
        create: true,
        edit: true,
        delete: true,
        manageMembers: true,
    },
};

function parseObject(value: unknown): Record<string, unknown> | null {
    if (!value) return null;

    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value);
            return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : null;
        } catch {
            return null;
        }
    }

    return typeof value === 'object' ? value as Record<string, unknown> : null;
}

function booleanOrDefault(value: unknown, fallback: boolean): boolean {
    if (typeof value === 'boolean') return value;
    return fallback;
}

export function cloneTeamPermissions(source: TeamPermissions = TEAM_PERMISSION_DEFAULTS): TeamPermissions {
    return {
        projects: { ...source.projects },
        sheets: { ...source.sheets },
        charts: { ...source.charts },
        actions: { ...source.actions },
        teams: { ...source.teams },
    };
}

export function normalizeTeamPermissions(
    rawPermissions: unknown,
    options?: { isDefaultTeam?: boolean }
): TeamPermissions {
    if (options?.isDefaultTeam) {
        return cloneTeamPermissions(TEAM_PERMISSION_FULL);
    }

    const normalized = cloneTeamPermissions(TEAM_PERMISSION_EMPTY);
    const permissionsObject = parseObject(rawPermissions);

    if (!permissionsObject) {
        return normalized;
    }

    const projects = parseObject(permissionsObject.projects);
    if (projects) {
        normalized.projects.read = booleanOrDefault(projects.read, normalized.projects.read);
        normalized.projects.create = booleanOrDefault(projects.create, normalized.projects.create);
        normalized.projects.update = booleanOrDefault(projects.update, normalized.projects.update);
        normalized.projects.delete = booleanOrDefault(projects.delete, normalized.projects.delete);
    }

    const sheets = parseObject(permissionsObject.sheets);
    if (sheets) {
        normalized.sheets.read = booleanOrDefault(sheets.read, normalized.sheets.read);
        normalized.sheets.create = booleanOrDefault(sheets.create, normalized.sheets.create);
        normalized.sheets.edit = booleanOrDefault(sheets.edit, normalized.sheets.edit);
        normalized.sheets.delete = booleanOrDefault(sheets.delete, normalized.sheets.delete);
    }

    const charts = parseObject(permissionsObject.charts);
    if (charts) {
        normalized.charts.read = booleanOrDefault(charts.read, normalized.charts.read);
        normalized.charts.create = booleanOrDefault(charts.create, normalized.charts.create);
        normalized.charts.edit = booleanOrDefault(charts.edit, normalized.charts.edit);
        normalized.charts.delete = booleanOrDefault(charts.delete, normalized.charts.delete);
    }

    const actions = parseObject(permissionsObject.actions);
    if (actions) {
        normalized.actions.read = booleanOrDefault(actions.read, normalized.actions.read);
        normalized.actions.create = booleanOrDefault(actions.create, normalized.actions.create);
        normalized.actions.edit = booleanOrDefault(actions.edit, normalized.actions.edit);
        normalized.actions.delete = booleanOrDefault(actions.delete, normalized.actions.delete);
    }

    const teams = parseObject(permissionsObject.teams);
    if (teams) {
        normalized.teams.read = booleanOrDefault(teams.read, normalized.teams.read);
        normalized.teams.create = booleanOrDefault(teams.create, normalized.teams.create);
        normalized.teams.edit = booleanOrDefault(teams.edit, normalized.teams.edit);
        normalized.teams.delete = booleanOrDefault(teams.delete, normalized.teams.delete);
        normalized.teams.manageMembers = booleanOrDefault(teams.manageMembers, normalized.teams.manageMembers);
    }

    return normalized;
}

export function mergeTeamPermissions(permissionSets: TeamPermissions[]): TeamPermissions {
    const merged = cloneTeamPermissions(TEAM_PERMISSION_DEFAULTS);
    for (const scope of Object.keys(merged) as PermissionScope[]) {
        const mergedScope = merged[scope] as unknown as Record<string, boolean>;
        for (const action of Object.keys(mergedScope)) {
            mergedScope[action] = permissionSets.some(
                (permissionSet) => Boolean((permissionSet[scope] as unknown as Record<string, boolean>)[action])
            );
        }
    }

    return merged;
}

export function hasTeamPermission<TScope extends PermissionScope>(
    permissions: TeamPermissions,
    scope: TScope,
    action: PermissionAction<TScope>
): boolean {
    const scopedPermissions = permissions[scope] as unknown as Record<string, boolean>;
    return Boolean(scopedPermissions[String(action)]);
}
