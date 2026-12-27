export interface TaskFilterAction {
    id: string;
    name: string;
    projectName: string | null;
    fields: { id: string; label: string }[];
}

export interface TaskSearchFilter {
    actionId: string;
    fields: { columnId: string }[];
}

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function isId(value: unknown): value is string {
    return typeof value === 'string' && UUID.test(value);
}

export function parseTaskFilters(raw: string | null): TaskSearchFilter[] | null {
    if (!raw) return [];
    try {
        const input: unknown = JSON.parse(raw);
        if (!Array.isArray(input)) return null;
        const filters: TaskSearchFilter[] = [];
        for (const action of input) {
            if (!isId(action?.actionId) || !Array.isArray(action.fields)) return null;
            const fields: TaskSearchFilter['fields'] = [];
            for (const field of action.fields) {
                if (!isId(field?.columnId)) return null;
                fields.push({ columnId: field.columnId });
            }
            filters.push({ actionId: action.actionId, fields });
        }
        return filters;
    } catch {
        return null;
    }
}
