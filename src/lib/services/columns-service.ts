import { createHash } from 'node:crypto';
import { eq, asc, and } from 'drizzle-orm';
import { getDrizzleDB } from '../drizzle/db';
import { tableColumns } from '../drizzle/schema/table-columns';
import { tables } from '../drizzle/schema/tables';
import { touchTable } from './table-version-service';

/**
 * Generic column configuration that can hold any data type-specific settings.
 * This allows new data types to be added without modifying the service interface.
 *
 * Common fields by data type:
 * - number: { min, max, showCommas }
 * - date: { dateFormat, startYear, endYear }
 * - text: { minLetters, maxLetters, minWords, maxWords }
 * - created_at: { createdAtDateFormat }
 * - updated_at: { updatedAtDateFormat }
 * - who_did: { whoDidType: 'created_by' | 'updated_by' }
 * - select/multiselect: { options }
 */
export type ColumnConfig = Record<string, unknown>;

interface AddColumnParams {
    tableId: string;
    columnName: string;
    dataType: string;
    isNullable?: boolean;
    relationTableId?: string;
    /** Generic configuration object - stores all type-specific settings */
    config?: ColumnConfig;
}

const MAX_COLUMN_NAME_LENGTH = 100;
const COLUMN_HASH_LENGTH = 12;

function hashColumnName(name: string): string {
    return createHash('sha256')
        .update(name)
        .digest('hex')
        .slice(0, COLUMN_HASH_LENGTH);
}

/**
 * Build a stable JSONB key from the display name.
 * This keeps non-Latin scripts intact, while still normalizing whitespace and ASCII punctuation.
 */
function sanitizeColumnName(name: string): string {
    const normalized = name.normalize('NFKC').trim().toLowerCase();
    const whitespaceCollapsed = normalized.replace(/\s+/g, '_');

    let cleaned = '';
    let lastWasUnderscore = false;

    for (const char of whitespaceCollapsed) {
        const code = char.charCodeAt(0);
        const isAsciiDigit = code >= 48 && code <= 57;
        const isAsciiLetter = code >= 97 && code <= 122;
        const isUnderscore = char === '_';
        const isControlChar = code < 32 || code === 127;
        const isAsciiPunctuation = code <= 0x7f && !isAsciiDigit && !isAsciiLetter && !isUnderscore;

        if (isControlChar || isAsciiPunctuation) {
            if (!lastWasUnderscore) {
                cleaned += '_';
                lastWasUnderscore = true;
            }
            continue;
        }

        cleaned += char;
        lastWasUnderscore = isUnderscore;
    }

    cleaned = cleaned
        .replace(/^[0-9_]+/, '')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '');

    const baseName = cleaned || `column_${hashColumnName(normalized || name)}`;
    if (baseName.length <= MAX_COLUMN_NAME_LENGTH) {
        return baseName;
    }

    const hashSuffix = `_${hashColumnName(baseName)}`;
    return `${baseName.slice(0, MAX_COLUMN_NAME_LENGTH - hashSuffix.length)}${hashSuffix}`;
}

export async function addColumnService(params: AddColumnParams) {
    const db = getDrizzleDB();

    // 1. Verify table exists
    const [table] = await db.select()
        .from(tables)
        .where(eq(tables.id, params.tableId))
        .limit(1);

    if (!table) throw new Error('Table not found');

    // 2. Get current column count for ordering
    const existingColumns = await db.select()
        .from(tableColumns)
        .where(eq(tableColumns.tableId, params.tableId));

    const nextOrder = existingColumns.length;

    // 3. Create sanitized column name (for JSONB key)
    const sanitizedName = sanitizeColumnName(params.columnName);

    // Check for duplicate column name
    const duplicate = existingColumns.find(c => c.columnName === sanitizedName);
    if (duplicate) {
        throw new Error(`Column "${duplicate.displayName || params.columnName.trim()}" already exists`);
    }

    // 4. Use the config directly - no need to map individual fields
    // The config object can contain any data type-specific settings
    // This allows new data types to be added without modifying this service
    const config = params.config || {};

    // 5. Structure data JSONB to preserve both Univer cell data and config
    // Format: { univerCell: {...}, config: {...} }
    // Only create dataField if we have actual config to save
    const dataField: Record<string, unknown> | null = Object.keys(config).length > 0
        ? { config }
        : null;

    // 6. Save column metadata (no DDL needed - data is stored in JSONB)
    const column = await db.transaction(async (tx) => {
        const [createdColumn] = await tx.insert(tableColumns).values({
            tableId: params.tableId,
            columnName: sanitizedName,
            displayName: params.columnName,
            dataType: params.dataType,
            relationTableId: params.relationTableId,
            relationColumnName: params.relationTableId ? 'id' : null,
            isNullable: params.isNullable ?? true,
            isIndexed: params.dataType === 'select' || params.dataType === 'relation',
            order: nextOrder,
            data: dataField,
        }).returning();

        await touchTable(params.tableId, tx);

        return createdColumn;
    });

    console.log(`Column created: ${column.displayName} (${column.columnName}) - type: ${column.dataType}`);
    if (dataField) {
        console.log('   Config saved:', JSON.stringify(dataField));
    }

    return column;
}

export async function getColumns(tableId: string) {
    const db = getDrizzleDB();
    return db.select()
        .from(tableColumns)
        .where(eq(tableColumns.tableId, tableId))
        .orderBy(asc(tableColumns.order), asc(tableColumns.createdAt));
}

export async function reorderColumns(tableId: string, orderedColumnIds: string[]) {
    const db = getDrizzleDB();

    const existingColumns = await db.select({
        id: tableColumns.id,
    })
        .from(tableColumns)
        .where(eq(tableColumns.tableId, tableId))
        .orderBy(asc(tableColumns.order), asc(tableColumns.createdAt));

    if (existingColumns.length === 0) {
        throw new Error('No columns found for table');
    }

    const existingColumnIds = existingColumns.map((column) => column.id);
    const orderedIdSet = new Set(orderedColumnIds);

    if (orderedColumnIds.length !== existingColumns.length || orderedIdSet.size !== orderedColumnIds.length) {
        throw new Error('Column reorder payload does not match existing columns');
    }

    const hasExactColumnSet = existingColumnIds.every((columnId) => orderedIdSet.has(columnId));
    if (!hasExactColumnSet) {
        throw new Error('Column reorder payload contains invalid column ids');
    }

    await db.transaction(async (tx) => {
        for (let order = 0; order < orderedColumnIds.length; order++) {
            const columnId = orderedColumnIds[order];
            await tx.update(tableColumns)
                .set({ order })
                .where(and(
                    eq(tableColumns.tableId, tableId),
                    eq(tableColumns.id, columnId)
                ));
        }

        await touchTable(tableId, tx);
    });

    return getColumns(tableId);
}

interface UpdateColumnParams {
    columnName?: string;
    displayName?: string;
    dataType?: string;
    isNullable?: boolean;
    relationTableId?: string | null;
    /** Generic configuration object - stores all type-specific settings */
    config?: ColumnConfig;
}

export async function updateColumn(columnId: string, params: UpdateColumnParams) {
    const db = getDrizzleDB();

    return db.transaction(async (tx) => {
        const [existingColumn] = await tx.select()
            .from(tableColumns)
            .where(eq(tableColumns.id, columnId))
            .limit(1);

        if (!existingColumn) return null;

        const updateData: Record<string, unknown> = {};

        if (params.columnName !== undefined) {
            const sanitizedName = sanitizeColumnName(params.columnName);
            const tableId = existingColumn.tableId;

            if (tableId) {
                const existingColumns = await tx.select()
                    .from(tableColumns)
                    .where(eq(tableColumns.tableId, tableId));

                const duplicate = existingColumns.find(c =>
                    c.columnName === sanitizedName && c.id !== columnId
                );

                if (duplicate) {
                    throw new Error(`Column "${duplicate.displayName || params.columnName.trim()}" already exists`);
                }
            }

            updateData.columnName = sanitizedName;
        }

        if (params.displayName !== undefined) {
            updateData.displayName = params.displayName;
        }

        if (params.dataType !== undefined) {
            updateData.dataType = params.dataType;
        }

        if (params.isNullable !== undefined) {
            updateData.isNullable = params.isNullable;
        }

        if (params.relationTableId !== undefined) {
            updateData.relationTableId = params.relationTableId;
            updateData.relationColumnName = params.relationTableId ? 'id' : null;
        }

        const existingData = (existingColumn as { data?: Record<string, unknown> | null }).data ?? null;
        const existingUniverCell = existingData && typeof existingData === 'object' && 'univerCell' in existingData
            ? (existingData as Record<string, unknown>).univerCell
            : (existingData && !('config' in existingData) ? existingData : null);
        const existingConfig = existingData && typeof existingData === 'object' && 'config' in existingData
            ? ((existingData as Record<string, unknown>).config as Record<string, unknown> | undefined) ?? {}
            : {};

        const newConfig = params.config !== undefined
            ? { ...existingConfig, ...params.config }
            : existingConfig;

        if (Object.keys(newConfig).length > 0 || existingUniverCell) {
            const newData: Record<string, unknown> = {};
            if (existingUniverCell) {
                newData.univerCell = existingUniverCell;
            }
            if (Object.keys(newConfig).length > 0) {
                newData.config = newConfig;
            }
            updateData.data = newData;
        }

        const [updated] = await tx.update(tableColumns)
            .set(updateData)
            .where(eq(tableColumns.id, columnId))
            .returning();

        if (existingColumn.tableId) {
            await touchTable(existingColumn.tableId, tx);
        }

        return updated;
    });
}

export async function deleteColumn(columnId: string) {
    const db = getDrizzleDB();

    return db.transaction(async (tx) => {
        const [column] = await tx.select()
            .from(tableColumns)
            .where(eq(tableColumns.id, columnId))
            .limit(1);

        if (!column) return null;

        const [deleted] = await tx.delete(tableColumns)
            .where(eq(tableColumns.id, columnId))
            .returning();

        if (deleted) {
            if (deleted.tableId) {
                await touchTable(deleted.tableId, tx);
            }
            console.log(`Column deleted: ${deleted.displayName} (${deleted.columnName})`);
        }

        return deleted;
    });
}
