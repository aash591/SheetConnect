import { and, asc, eq } from 'drizzle-orm';
import { ObjectScope, UnitAction, UnitObject, UnitRole } from '@univerjs/protocol';
import { getDrizzleDB } from '@/lib/drizzle/db';
import {
    sheetPermissionState,
    tableColumns,
    tableRows,
    type StoredSheetPermissionObject,
} from '@/lib/drizzle/schema';
import type { CurrentUser } from '@/lib/shared/get-current-user';
import { resolveProjectAccessContext } from '@/lib/shared/project-access';

interface ProtectionRange {
    startRow: number;
    endRow: number;
    startColumn: number;
    endColumn: number;
}

interface ProtectionRule {
    permissionId: string;
    ranges: ProtectionRange[];
}

interface WorkbookResource {
    name?: string;
    data?: string;
}

const RANGE_RESOURCE = 'SHEET_RANGE_PROTECTION_PLUGIN';
const WORKSHEET_RESOURCE = 'SHEET_WORKSHEET_PROTECTION_PLUGIN';

function parseResource(resources: unknown[], resourceName: string): Record<string, unknown> {
    const resource = resources.find((candidate) => {
        return Boolean(candidate && typeof candidate === 'object' && (candidate as WorkbookResource).name === resourceName);
    }) as WorkbookResource | undefined;

    if (!resource?.data) return {};
    try {
        const parsed = JSON.parse(resource.data);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? parsed as Record<string, unknown>
            : {};
    } catch {
        return {};
    }
}

function normalizeRange(value: unknown): ProtectionRange | null {
    if (!value || typeof value !== 'object') return null;
    const range = value as Partial<ProtectionRange>;
    if (![range.startRow, range.endRow, range.startColumn, range.endColumn].every(Number.isFinite)) return null;
    return {
        startRow: Number(range.startRow),
        endRow: Number(range.endRow),
        startColumn: Number(range.startColumn),
        endColumn: Number(range.endColumn),
    };
}

function normalizeRule(value: unknown): ProtectionRule | null {
    if (!value || typeof value !== 'object') return null;
    const rule = value as { permissionId?: unknown; ranges?: unknown };
    if (typeof rule.permissionId !== 'string') return null;
    return {
        permissionId: rule.permissionId,
        ranges: Array.isArray(rule.ranges)
            ? rule.ranges.map(normalizeRange).filter((range): range is ProtectionRange => range !== null)
            : [],
    };
}

function getRangeRulesBySheet(resources: unknown[]): Map<string, ProtectionRule[]> {
    const parsed = parseResource(resources, RANGE_RESOURCE);
    const result = new Map<string, ProtectionRule[]>();
    Object.entries(parsed).forEach(([sheetId, value]) => {
        const rules = Array.isArray(value)
            ? value.map(normalizeRule).filter((rule): rule is ProtectionRule => rule !== null)
            : [];
        result.set(sheetId, rules);
    });
    return result;
}

function getWorksheetPermissionIds(resources: unknown[]): Map<string, string> {
    const parsed = parseResource(resources, WORKSHEET_RESOURCE);
    const result = new Map<string, string>();
    Object.entries(parsed).forEach(([sheetId, value]) => {
        if (!value || typeof value !== 'object') return;
        const permissionId = (value as { permissionId?: unknown }).permissionId;
        if (typeof permissionId === 'string') result.set(sheetId, permissionId);
    });
    return result;
}

function collaboratorRole(permission: StoredSheetPermissionObject, userId: string): number | null {
    const collaborator = permission.collaborators?.find((candidate) => {
        return candidate.id === userId || candidate.subject?.userID === userId;
    });
    return collaborator ? Number(collaborator.role) : null;
}

function canPerform(
    permission: StoredSheetPermissionObject | undefined,
    action: UnitAction,
    userId: string,
    isPrivileged: boolean
): boolean {
    if (!permission) return false;
    if (isPrivileged || permission.creator?.userID === userId) return true;

    const role = collaboratorRole(permission, userId);
    const scope = action === UnitAction.View ? permission.scope?.read : permission.scope?.edit;
    if (scope === ObjectScope.OneSelf) return false;
    if (scope === ObjectScope.SomeCollaborator && role === null) return false;

    const effectiveRole = role ?? UnitRole.Reader;
    const requiredRole = permission.strategies?.find((strategy) => Number(strategy.action) === action)?.role
        ?? (action === UnitAction.View ? UnitRole.Reader : UnitRole.Editor);
    return effectiveRole >= Number(requiredRole);
}

export interface SheetProtectionEvaluator {
    hasRules: boolean;
    canEditCell: (tableId: string, row: number, column: number) => boolean;
    canViewCell: (tableId: string, row: number, column: number) => boolean;
    canEditWorksheet: (tableId: string, action?: UnitAction) => boolean;
}

export async function createSheetProtectionEvaluator(
    projectId: string,
    user: CurrentUser
): Promise<SheetProtectionEvaluator> {
    const db = getDrizzleDB();
    const [state, access] = await Promise.all([
        db
            .select({ resources: sheetPermissionState.resources, objects: sheetPermissionState.objects })
            .from(sheetPermissionState)
            .where(eq(sheetPermissionState.projectId, projectId))
            .limit(1),
        resolveProjectAccessContext(projectId, user),
    ]);
    const resources = Array.isArray(state[0]?.resources) ? state[0].resources : [];
    const objects = Array.isArray(state[0]?.objects) ? state[0].objects : [];
    const objectMap = new Map(objects.map((object) => [object.objectID, object]));
    const rangeRules = getRangeRulesBySheet(resources);
    const worksheetPermissionIds = getWorksheetPermissionIds(resources);
    const isPrivileged = Boolean(access?.isOwner || access?.isSuperAdmin);
    const workbookPermissions = objects.filter((object) => object.objectType === UnitObject.Workbook);

    const canUseWorksheet = (tableId: string, action: UnitAction): boolean => {
        if (isPrivileged) return true;
        if (workbookPermissions.some((permission) => !canPerform(permission, action, user.id, false))) return false;
        const permissionId = worksheetPermissionIds.get(tableId);
        return !permissionId || canPerform(objectMap.get(permissionId), action, user.id, false);
    };

    const canUseCell = (tableId: string, row: number, column: number, action: UnitAction): boolean => {
        if (!canUseWorksheet(tableId, action)) return false;
        const matchingRules = (rangeRules.get(tableId) || []).filter((rule) => {
            return rule.ranges.some((range) => (
                row >= range.startRow
                && row <= range.endRow
                && column >= range.startColumn
                && column <= range.endColumn
            ));
        });
        return matchingRules.every((rule) => canPerform(objectMap.get(rule.permissionId), action, user.id, isPrivileged));
    };

    return {
        hasRules: resources.length > 0 || objects.length > 0,
        canEditCell: (tableId, row, column) => canUseCell(tableId, row, column, UnitAction.Edit),
        canViewCell: (tableId, row, column) => canUseCell(tableId, row, column, UnitAction.View),
        canEditWorksheet: (tableId, action = UnitAction.Edit) => canUseWorksheet(tableId, action),
    };
}

export async function getSheetCellCoordinates(
    tableId: string,
    rowIds: string[],
    columnNames: string[]
): Promise<{
    rowIndexById: Map<string, number>;
    columnIndexByName: Map<string, number>;
}> {
    const db = getDrizzleDB();
    const [rows, columns] = await Promise.all([
        db
            .select({
                id: tableRows.id,
                sortKey: tableRows.sortKey,
            })
            .from(tableRows)
            .where(eq(tableRows.tableId, tableId))
            .orderBy(asc(tableRows.sortKey), asc(tableRows.id)),
        db
            .select({ columnName: tableColumns.columnName })
            .from(tableColumns)
            .where(and(eq(tableColumns.tableId, tableId)))
            .orderBy(asc(tableColumns.order), asc(tableColumns.id)),
    ]);
    const requestedRows = new Set(rowIds);
    const requestedColumns = new Set(columnNames);
    const rowIndexById = new Map<string, number>();
    const columnIndexByName = new Map<string, number>();

    rows.forEach((row) => {
        const rowIndex = Number(row.sortKey);
        if (requestedRows.has(row.id) && Number.isSafeInteger(rowIndex) && rowIndex > 0) {
            rowIndexById.set(row.id, rowIndex);
        }
    });
    columns.forEach((column, index) => {
        if (requestedColumns.has(column.columnName)) columnIndexByName.set(column.columnName, index);
    });

    return { rowIndexById, columnIndexByName };
}

export async function canWriteSheetCells(params: {
    projectId: string;
    user: CurrentUser;
    tableId: string;
    rows: Array<{ rowId?: string; rowIndex?: number; columnNames: string[] }>;
}): Promise<boolean> {
    const evaluator = await createSheetProtectionEvaluator(params.projectId, params.user);
    if (!evaluator.hasRules) return true;
    const rowIds = params.rows.map((row) => row.rowId).filter((id): id is string => Boolean(id));
    const columnNames = params.rows.flatMap((row) => row.columnNames);
    const coordinates = await getSheetCellCoordinates(params.tableId, rowIds, columnNames);

    return params.rows.every((row) => {
        const rowIndex = row.rowIndex ?? (row.rowId ? coordinates.rowIndexById.get(row.rowId) : undefined);
        if (typeof rowIndex !== 'number') return false;
        return row.columnNames.every((columnName) => {
            const columnIndex = coordinates.columnIndexByName.get(columnName);
            return typeof columnIndex === 'number'
                && evaluator.canEditCell(params.tableId, rowIndex, columnIndex);
        });
    });
}

/** Masks protected values only for spreadsheet payloads. Action/submission reads never call this helper. */
export function maskProtectedSheetRows(
    evaluator: SheetProtectionEvaluator,
    tableId: string,
    columns: Array<{ columnName: string }>,
    rows: Record<string, unknown>[]
): Record<string, unknown>[] {
    if (!evaluator.hasRules) return rows;

    return rows.map((row, arrayIndex) => {
        const storedIndex = Number(row._rowIndex ?? (row.data as Record<string, unknown> | undefined)?._rowIndex);
        const rowIndex = Number.isInteger(storedIndex) && storedIndex > 0 ? storedIndex : arrayIndex + 1;
        let nextRow: Record<string, unknown> | null = null;

        columns.forEach((column, columnIndex) => {
            if (evaluator.canViewCell(tableId, rowIndex, columnIndex)) return;
            nextRow ||= { ...row };
            nextRow[column.columnName] = null;
            if (nextRow.data && typeof nextRow.data === 'object' && !Array.isArray(nextRow.data)) {
                nextRow.data = {
                    ...(nextRow.data as Record<string, unknown>),
                    [column.columnName]: null,
                };
            }
        });

        return nextRow || row;
    });
}
