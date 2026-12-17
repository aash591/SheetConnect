import { and, eq, inArray, sql } from 'drizzle-orm';
import { getDrizzleDB } from '../drizzle/db';
import { tables } from '../drizzle/schema/tables';
import { tableColumns } from '../drizzle/schema/table-columns';
import { tableRows } from '../drizzle/schema/table-rows';
import { sheetCells } from '../drizzle/schema/sheet-cells';
import { getSchemaName } from '../drizzle/schema-helper';
import {
    cloneSheetSharedFormulaRecords,
    getResolvedRowOrder,
    resyncTableRowsForTable,
} from './sheet-row-storage';

export async function getTableData(tableId: string, options: {
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
} = {}) {
    const db = getDrizzleDB();
    const schema = getSchemaName();

    // 1. Get Table Metadata
    const [tableDef] = await db.select()
        .from(tables)
        .where(eq(tables.id, tableId))
        .limit(1);

    if (!tableDef) throw new Error('Table not found');

    const tableName = tableDef.tableName;
    const page = options.page || 1;
    const limit = options.limit || 50;
    const offset = (page - 1) * limit;

    // 2. Build Query
    // We cannot use Drizzle's sophisticated query builder for dynamic tables easily,
    // so we fall back to raw SQL which is perfectly fine here.

    // Validate sort column (sanitization)
    let orderByClause = sql`ORDER BY created_at ASC`;
    if (options.sortBy) {
        // Todo: Verify sortBy column exists in columns metadata to prevent injection
        orderByClause = sql`ORDER BY ${sql.identifier(options.sortBy)} ${sql.raw(options.sortOrder || 'ASC')}`;
    }

    const query = sql`
        SELECT * FROM ${sql.identifier(schema)}.${sql.identifier(tableName)}
        ${orderByClause}
        LIMIT ${limit} OFFSET ${offset}
    `;

    // 3. Get Total Count (for pagination)
    const countQuery = sql`
        SELECT COUNT(*) as count FROM ${sql.identifier(schema)}.${sql.identifier(tableName)}
    `;

    const [rows, countResult] = await Promise.all([
        db.execute(query),
        db.execute(countQuery)
    ]);

    return {
        data: rows,
        pagination: {
            page,
            limit,
            total: Number((countResult[0] as any).count)
        }
    };
}

export async function insertRow(tableId: string, data: Record<string, any>) {
    const db = getDrizzleDB();
    const schema = getSchemaName();

    const [tableDef] = await db.select()
        .from(tables)
        .where(eq(tables.id, tableId))
        .limit(1);
    if (!tableDef) throw new Error('Table not found');

    // Get columns to validate/sanitize input
    const columns = await db.select()
        .from(tableColumns)
        .where(eq(tableColumns.tableId, tableId));

    const validColumns = columns.map(c => c.columnName);
    const insertData: Record<string, any> = {};

    // Filter input data to only include valid columns
    Object.keys(data).forEach(key => {
        if (validColumns.includes(key)) {
            insertData[key] = data[key];
        }
    });

    // Handle empty insert (creating a new empty row)
    if (Object.keys(insertData).length === 0) {
        const insertDefaultQuery = sql`
            INSERT INTO ${sql.identifier(schema)}.${sql.identifier(tableDef.tableName)} 
            DEFAULT VALUES
            RETURNING *
        `;
        const result = await db.execute(insertDefaultQuery);
        return result[0];
    }

    // Build Insert SQL
    // We construct the arrays for keys and values
    const keys = Object.keys(insertData);

    // Use sql.raw for keys (already sanitised against validColumns)
    const columnsSQL = sql.join(keys.map(k => sql.identifier(k)), sql`, `);
    const valuesSQL = sql.join(keys.map(k => insertData[k]), sql`, `);

    const insertQuery = sql`
        INSERT INTO ${sql.identifier(schema)}.${sql.identifier(tableDef.tableName)} 
        (${columnsSQL})
        VALUES (${valuesSQL})
        RETURNING *
    `;

    const result = await db.execute(insertQuery);
    return result[0];
}

export async function updateRow(tableId: string, rowId: string, data: Record<string, any>) {
    const db = getDrizzleDB();
    const schema = getSchemaName();

    const [tableDef] = await db.select()
        .from(tables)
        .where(eq(tables.id, tableId))
        .limit(1);
    if (!tableDef) throw new Error('Table not found');

    // Get columns to validate
    const columns = await db.select()
        .from(tableColumns)
        .where(eq(tableColumns.tableId, tableId));
    const validColumns = columns.map(c => c.columnName);

    const updates: any[] = [];
    Object.keys(data).forEach(key => {
        if (validColumns.includes(key)) {
            updates.push(sql`${sql.identifier(key)} = ${data[key]}`);
        }
    });

    if (updates.length === 0) throw new Error('No valid columns to update');

    const updateQuery = sql`
        UPDATE ${sql.identifier(schema)}.${sql.identifier(tableDef.tableName)}
        SET ${sql.join(updates, sql`, `)}
        WHERE id = ${rowId}
        RETURNING *
    `;

    const result = await db.execute(updateQuery);
    return result[0];
}

export async function deleteRow(tableId: string, rowId: string) {
    const db = getDrizzleDB();
    const schema = getSchemaName();

    const [tableDef] = await db.select()
        .from(tables)
        .where(eq(tables.id, tableId))
        .limit(1);
    if (!tableDef) throw new Error('Table not found');

    const deleteQuery = sql`
        DELETE FROM ${sql.identifier(schema)}.${sql.identifier(tableDef.tableName)}
        WHERE id = ${rowId}
        RETURNING id
    `;

    const result = await db.execute(deleteQuery);
    return result[0];
}

export async function updateTable(tableId: string, data: { displayName?: string; tabColor?: string | null; tableName?: string }) {
    const db = getDrizzleDB();
    const updateData: Record<string, any> = {};

    if (data.displayName !== undefined) {
        updateData.displayName = data.displayName;
    }
    if (data.tabColor !== undefined) {
        updateData.tabColor = data.tabColor;
    }
    if (data.tableName !== undefined) {
        updateData.tableName = data.tableName;
    }

    if (Object.keys(updateData).length === 0) return;

    updateData.updatedAt = new Date();

    await db.update(tables)
        .set(updateData)
        .where(eq(tables.id, tableId));
}

export async function deleteTable(tableId: string) {
    const db = getDrizzleDB();
    const schema = getSchemaName();

    const [tableDef] = await db.select()
        .from(tables)
        .where(eq(tables.id, tableId))
        .limit(1);

    if (!tableDef) throw new Error("Table not found");

    // Drop physical table
    await db.execute(sql`DROP TABLE IF EXISTS ${sql.identifier(schema)}.${sql.identifier(tableDef.tableName)}`);

    // Delete the table record - cascade delete will automatically delete:
    // - table_columns (via table_id FK with CASCADE)
    // - table_rows (via table_id FK with CASCADE)
    await db.delete(tables).where(eq(tables.id, tableId));
}

export async function duplicateTable(tableId: string) {
    const db = getDrizzleDB();
    const schema = getSchemaName();

    const [sourceTable] = await db.select().from(tables).where(eq(tables.id, tableId)).limit(1);
    if (!sourceTable) throw new Error("Source table not found");

    const sourceColumns = await db.select().from(tableColumns).where(eq(tableColumns.tableId, tableId));

    const newTableName = `${sourceTable.tableName}_copy_${Math.floor(Math.random() * 10000)}`;
    const newDisplayName = `Copy of ${sourceTable.displayName}`;

    const [insertedTable] = await db.insert(tables).values({
        projectId: sourceTable.projectId,
        displayName: newDisplayName,
        tableName: newTableName,
        defaultStyleId: sourceTable.defaultStyleId,
    }).returning();

    const columnIdMap = new Map<string, string>();
    if (sourceColumns.length > 0) {
        const insertedColumns = await db.insert(tableColumns).values(
            sourceColumns.map(col => ({
                tableId: insertedTable.id,
                columnName: col.columnName,
                displayName: col.displayName,
                dataType: col.dataType,
                questionId: col.questionId,
                relationTableId: col.relationTableId,
                relationColumnName: col.relationColumnName,
                isNullable: col.isNullable,
                defaultValue: col.defaultValue,
                isIndexed: col.isIndexed,
                isUnique: col.isUnique,
                order: col.order,
                data: col.data,
                defaultStyleId: col.defaultStyleId,
            }))
        ).returning({ id: tableColumns.id });

        sourceColumns.forEach((column, index) => {
            const insertedColumn = insertedColumns[index];
            if (insertedColumn?.id) {
                columnIdMap.set(column.id, insertedColumn.id);
            }
        });
    }

    // 4. Copy row shells and sparse cells
    console.log('[Duplicate] Copying rows from table:', tableId);
    const sourceRows = await db
        .select({
            id: tableRows.id,
            sortKey: tableRows.sortKey,
            submittedWorkflowIds: tableRows.submittedWorkflowIds,
            submittedAtLatest: tableRows.submittedAtLatest,
            submittedByLatest: tableRows.submittedByLatest,
            assignedTo: tableRows.assignedTo,
            createdBy: tableRows.createdBy,
            defaultStyleId: tableRows.defaultStyleId,
        })
        .from(tableRows)
        .where(eq(tableRows.tableId, tableId));
    console.log('[Duplicate] Found source rows count:', sourceRows.length);

    if (sourceRows.length > 0) {
        const insertedRows = await db.insert(tableRows).values(
            sourceRows.map(row => {
                const sortKey = getResolvedRowOrder({
                    sortKey: row.sortKey,
                });

                return {
                    tableId: insertedTable.id,
                    sortKey,
                    submittedWorkflowIds: row.submittedWorkflowIds,
                    submittedAtLatest: row.submittedAtLatest,
                    submittedByLatest: row.submittedByLatest,
                    assignedTo: row.assignedTo,
                    createdBy: row.createdBy,
                    defaultStyleId: row.defaultStyleId,
                };
            })
        ).returning({ id: tableRows.id });

        const rowIdMap = new Map<string, string>();
        sourceRows.forEach((row, index) => {
            const insertedRow = insertedRows[index];
            if (insertedRow?.id) {
                rowIdMap.set(row.id, insertedRow.id);
            }
        });

        const sharedFormulaIdMap = await cloneSheetSharedFormulaRecords({
            db,
            sourceTableId: tableId,
            targetTableId: insertedTable.id,
            rowIdMap,
            columnIdMap,
        });

        const sourceCells = await db
            .select({
                rowId: sheetCells.rowId,
                columnId: sheetCells.columnId,
                textValue: sheetCells.textValue,
                valueType: sheetCells.valueType,
                richTextJsonb: sheetCells.richTextJsonb,
                numberValue: sheetCells.numberValue,
                dateValue: sheetCells.dateValue,
                boolValue: sheetCells.boolValue,
                formatPattern: sheetCells.formatPattern,
                formula: sheetCells.formula,
                formulaSi: sheetCells.formulaSi,
                formulaRefJsonb: sheetCells.formulaRefJsonb,
                formulaXfJsonb: sheetCells.formulaXfJsonb,
                sharedFormulaId: sheetCells.sharedFormulaId,
                styleId: sheetCells.styleId,
                createdAt: sheetCells.createdAt,
                updatedAt: sheetCells.updatedAt,
            })
            .from(sheetCells)
            .where(and(
                eq(sheetCells.tableId, tableId),
                inArray(sheetCells.rowId, sourceRows.map((row) => row.id)),
            ));

        const copiedCells = sourceCells
            .map((cell) => {
                const targetRowId = rowIdMap.get(cell.rowId);
                const targetColumnId = columnIdMap.get(cell.columnId);
                if (!targetRowId || !targetColumnId) {
                    return null;
                }

                return {
                    tableId: insertedTable.id,
                    rowId: targetRowId,
                    columnId: targetColumnId,
                    textValue: cell.textValue,
                    valueType: cell.valueType,
                    richTextJsonb: cell.richTextJsonb,
                    numberValue: cell.numberValue,
                    dateValue: cell.dateValue,
                    boolValue: cell.boolValue,
                    formatPattern: cell.formatPattern,
                    formula: cell.formula,
                    formulaSi: cell.formulaSi,
                    formulaRefJsonb: cell.formulaRefJsonb,
                    formulaXfJsonb: cell.formulaXfJsonb,
                    sharedFormulaId: cell.sharedFormulaId
                        ? sharedFormulaIdMap.get(cell.sharedFormulaId) ?? null
                        : null,
                    styleId: cell.styleId,
                    createdAt: cell.createdAt,
                    updatedAt: cell.updatedAt,
                };
            })
            .filter((cell): cell is NonNullable<typeof cell> => !!cell);

        if (copiedCells.length > 0) {
            await db
                .insert(sheetCells)
                .values(copiedCells)
                .onConflictDoUpdate({
                    target: [sheetCells.rowId, sheetCells.columnId],
                    set: {
                        textValue: sql`excluded.text_value`,
                        valueType: sql`excluded.value_type`,
                        richTextJsonb: sql`excluded.rich_text_jsonb`,
                        numberValue: sql`excluded.number_value`,
                        dateValue: sql`excluded.date_value`,
                        boolValue: sql`excluded.bool_value`,
                        formatPattern: sql`excluded.format_pattern`,
                        formula: sql`excluded.formula`,
                        formulaSi: sql`excluded.formula_si`,
                        formulaRefJsonb: sql`excluded.formula_ref_jsonb`,
                        formulaXfJsonb: sql`excluded.formula_xf_jsonb`,
                        sharedFormulaId: sql`excluded.shared_formula_id`,
                        styleId: sql`excluded.style_id`,
                        updatedAt: sql`excluded.updated_at`,
                    },
                });
        }

        await resyncTableRowsForTable({
            db,
            tableId: insertedTable.id,
        });
    }

    // 5. Copy Physical Table (Optional - may not exist if using tableRows storage)
    try {
        await db.execute(sql`CREATE TABLE ${sql.identifier(schema)}.${sql.identifier(newTableName)} AS SELECT * FROM ${sql.identifier(schema)}.${sql.identifier(sourceTable.tableName)}`);

        try {
            // Attempt to restore PK
            await db.execute(sql`ALTER TABLE ${sql.identifier(schema)}.${sql.identifier(newTableName)} ADD PRIMARY KEY (id)`);
        } catch (e) {
            console.log("[Duplicate] PK setup warning", e);
        }
    } catch (e) {
        console.log("[Duplicate] Physical table copy skipped (source may not exist):", e);
        // This is OK - tableRows storage is the source of truth for UniverSheet
    }

    console.log('[Duplicate] Success! New table:', insertedTable.id);
    return insertedTable;
}
