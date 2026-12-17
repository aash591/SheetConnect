/**
 * Table Rows Schema
 * Stores row shells plus row-level metadata for dynamic tables.
 * Cell payloads live in `sheet_cells`; row-scoped metadata lives in explicit
 * projection columns so the old `data` JSONB blob can be removed.
 */

import { uuid, timestamp, index, bigint, text, boolean } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { createSchemaAwareTable } from '../schema-helper';
import { tables } from './tables';
import { sheetStyles } from './sheet-styles';

export const tableRows = createSchemaAwareTable('table_rows', {
    id: uuid('id').primaryKey().defaultRandom(),

    // Which table this row belongs to
    tableId: uuid('table_id')
        .references(() => tables.id, { onDelete: 'cascade' })
        .notNull(),

    // Canonical row order for sparse storage. `_rowIndex` is derived from this
    // value at the API boundary for legacy UI compatibility.
    sortKey: bigint('sort_key', { mode: 'number' }).notNull().default(0),

    // Explicit row-level metadata for submissions and fast row queries.
    submittedWorkflowIds: uuid('submitted_workflow_ids').array().notNull().default([]),
    submittedAtLatest: timestamp('submitted_at_latest', { withTimezone: true }).notNull().defaultNow(),
    submittedByLatest: uuid('submitted_by_latest'),
    hasMeaningfulData: boolean('has_meaningful_data').notNull().default(false),
    searchDocument: text('search_document').notNull().default(''),
    defaultStyleId: uuid('default_style_id').references(() => sheetStyles.id, { onDelete: 'set null' }),

    // Optional: Who created this row (references auth.users)
    createdBy: uuid('created_by'),

    // Optional: For task assignment (references auth.users)
    assignedTo: uuid('assigned_to'),

    // Timestamps
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
    tableIdIdx: index('idx_table_rows_table_id').on(table.tableId),
    tableIdSortKeyIdIdx: index('idx_table_rows_table_id_sort_key_id').on(table.tableId, table.sortKey, table.id),
    tableIdCreatedAtIdIdx: index('idx_table_rows_table_id_created_at_id').on(table.tableId, table.createdAt, table.id),
    tableIdSubmittedAtLatestIdIdx: index('idx_table_rows_table_id_submitted_at_latest_id').on(table.tableId, table.submittedAtLatest, table.id),
    submittedWorkflowIdsIdx: index('idx_table_rows_submitted_workflow_ids').using('gin', table.submittedWorkflowIds),
    tableIdHasMeaningfulDataIdx: index('idx_table_rows_table_id_has_meaningful_data').on(table.tableId, table.hasMeaningfulData, table.id),
    assignedToIdx: index('idx_table_rows_assigned_to').on(table.assignedTo),
}));

export const tableRowsRelations = relations(tableRows, ({ one, many }) => ({
    table: one(tables, {
        fields: [tableRows.tableId],
        references: [tables.id],
    }),
    defaultStyle: one(sheetStyles, {
        fields: [tableRows.defaultStyleId],
        references: [sheetStyles.id],
    }),
    // Tasks will be imported lazily to avoid circular dependency
    // tasks: many(tasks),
}));

// TypeScript type for row data
export type TableRowData = Record<string, unknown>;

// TypeScript type for the tableRows table
export type TableRow = typeof tableRows.$inferSelect;
export type NewTableRow = typeof tableRows.$inferInsert;

// Row projection fields are maintained in the application layer via
// `syncTableRowProjectionFields`. Keep this SQL around only to help remove the
// older trigger during manual migrations.
export const TABLE_ROWS_PROJECTION_TRIGGER_SQL = `
DROP TRIGGER IF EXISTS trg_sync_table_rows_projection_columns ON "\${schemaName}".table_rows;
DROP FUNCTION IF EXISTS "\${schemaName}".sync_table_rows_projection_columns();
DROP FUNCTION IF EXISTS "\${schemaName}".extract_table_row_search_text(jsonb);
DROP FUNCTION IF EXISTS "\${schemaName}".format_excel_serial_for_search(numeric);
`;
