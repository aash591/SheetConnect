/**
 * Sparse cell storage for sheet data.
 *
 * `table_rows` remains the row shell; `sheet_cells` stores one row per
 * meaningful persisted sheet cell. `text_value` is the canonical scalar or
 * serialized structured value; `value_type` identifies how it is decoded.
 * The typed columns remain query projections, while the other columns retain
 * the sheet metadata needed to rebuild the full Univer payload.
 */

import {
  uuid,
  text,
  timestamp,
  index,
  unique,
  doublePrecision,
  boolean,
  integer,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { createSchemaAwareTable, postgresJsJsonb } from '../schema-helper';
import { tables } from './tables';
import { tableRows } from './table-rows';
import { tableColumns } from './table-columns';
import { sheetStyles } from './sheet-styles';
import { sheetSharedFormulas } from './sheet-shared-formulas';

export const sheetCells = createSchemaAwareTable('sheet_cells', {
  id: uuid('id').primaryKey().defaultRandom(),

  tableId: uuid('table_id')
    .references(() => tables.id, { onDelete: 'cascade' })
    .notNull(),

  rowId: uuid('row_id')
    .references(() => tableRows.id, { onDelete: 'cascade' })
    .notNull(),

  columnId: uuid('column_id')
    .references(() => tableColumns.id, { onDelete: 'cascade' })
    .notNull(),

  valueType: integer('value_type'),
  richTextJsonb: postgresJsJsonb('rich_text_jsonb'),
  textValue: text('text_value'),
  numberValue: doublePrecision('number_value'),
  dateValue: timestamp('date_value', { withTimezone: true }),
  boolValue: boolean('bool_value'),
  formatPattern: text('format_pattern'),
  formula: text('formula'),
  formulaSi: text('formula_si'),
  formulaRefJsonb: postgresJsJsonb('formula_ref_jsonb'),
  formulaXfJsonb: postgresJsJsonb('formula_xf_jsonb'),
  sharedFormulaId: uuid('shared_formula_id').references(() => sheetSharedFormulas.id, { onDelete: 'set null' }),
  styleId: uuid('style_id').references(() => sheetStyles.id, { onDelete: 'set null' }),

  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  uniqueRowColumn: unique('unique_sheet_cells_row_column').on(table.rowId, table.columnId),
  tableColumnRowIdx: index('idx_sheet_cells_table_column_row').on(table.tableId, table.columnId, table.rowId),
  sharedFormulaIdx: index('idx_sheet_cells_shared_formula').on(table.sharedFormulaId),
  styleIdx: index('idx_sheet_cells_style').on(table.styleId),
  columnTextIdx: index('idx_sheet_cells_column_text').on(table.columnId, table.textValue),
  columnNumberIdx: index('idx_sheet_cells_column_number').on(table.columnId, table.numberValue),
  columnDateIdx: index('idx_sheet_cells_column_date').on(table.columnId, table.dateValue),
  columnBoolIdx: index('idx_sheet_cells_column_bool').on(table.columnId, table.boolValue),
}));

export const sheetCellsRelations = relations(sheetCells, ({ one }) => ({
  table: one(tables, {
    fields: [sheetCells.tableId],
    references: [tables.id],
  }),
  row: one(tableRows, {
    fields: [sheetCells.rowId],
    references: [tableRows.id],
  }),
  column: one(tableColumns, {
    fields: [sheetCells.columnId],
    references: [tableColumns.id],
  }),
  style: one(sheetStyles, {
    fields: [sheetCells.styleId],
    references: [sheetStyles.id],
  }),
  sharedFormula: one(sheetSharedFormulas, {
    fields: [sheetCells.sharedFormulaId],
    references: [sheetSharedFormulas.id],
  }),
}));

export type SheetCell = typeof sheetCells.$inferSelect;
export type NewSheetCell = typeof sheetCells.$inferInsert;
