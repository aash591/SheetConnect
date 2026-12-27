import { or, sql, type SQL } from 'drizzle-orm';
import { sheetCells } from '@/lib/drizzle/schema/sheet-cells';
import { tableRows } from '@/lib/drizzle/schema/table-rows';
import { buildSearchDateCondition, type SearchDateRange } from '@/lib/utils/search-date';
import type { TaskFilterAction, TaskSearchFilter } from '@/lib/utils/task-search-filters';

export function buildRowSearchCondition(pattern: string, dateRange: SearchDateRange | null, columnId?: string) {
    return sql`EXISTS (
        SELECT 1 FROM ${sheetCells}
        WHERE ${sheetCells.rowId} = ${tableRows.id}
          ${columnId ? sql`AND ${sheetCells.columnId} = ${columnId}` : sql``}
          AND (LOWER(COALESCE(${sheetCells.textValue}, '')) LIKE ${pattern}
            ${dateRange ? sql`OR ${buildSearchDateCondition(sheetCells.dateValue, dateRange)}` : sql``})
    )`;
}

export function buildActionFieldSearch(
    fields: TaskSearchFilter['fields'],
    action: TaskFilterAction,
    search: { term: string; dateRange: SearchDateRange | null; fallback: SQL | undefined },
) {
    if (!fields.every(({ columnId }) => action.fields.some(({ id }) => id === columnId))) return sql`false`;
    if (!search.term || !fields.length) return search.fallback;
    const pattern = `%${search.term.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
    return or(...fields.map(({ columnId }) => buildRowSearchCondition(pattern, search.dateRange, columnId)));
}

export function getActionSearchFields(formConfig: unknown, getColumnLabel: (id: string) => string | undefined) {
    const fields = (formConfig as { fields?: unknown } | null)?.fields;
    const options = new Map<string, { id: string; label: string }>();
    for (const field of Array.isArray(fields) ? fields : []) {
        const id = field?.columnId || field?.id;
        if (typeof id !== 'string') continue;
        const columnLabel = getColumnLabel(id);
        if (!columnLabel) continue;
        const label = typeof field.label === 'string' ? field.label.trim() : '';
        options.set(id, { id, label: label || columnLabel });
    }
    return Array.from(options.values());
}
