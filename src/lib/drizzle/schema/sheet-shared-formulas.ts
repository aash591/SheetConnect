/**
 * Shared formula groups for sheet cells.
 *
 * Cells keep their local cached value and `formula_si`, while the anchor
 * formula definition for a shared group is normalized here per table.
 */

import { relations } from 'drizzle-orm';
import { index, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createSchemaAwareTable } from '../schema-helper';
import { tables } from './tables';
import { tableRows } from './table-rows';
import { tableColumns } from './table-columns';

export const sheetSharedFormulas = createSchemaAwareTable('sheet_shared_formulas', {
  id: uuid('id').primaryKey().defaultRandom(),

  tableId: uuid('table_id')
    .references(() => tables.id, { onDelete: 'cascade' })
    .notNull(),

  si: text('si').notNull(),
  anchorRowId: uuid('anchor_row_id')
    .references(() => tableRows.id, { onDelete: 'cascade' })
    .notNull(),
  anchorColumnId: uuid('anchor_column_id')
    .references(() => tableColumns.id, { onDelete: 'cascade' })
    .notNull(),
  formula: text('formula').notNull(),
  refJsonb: jsonb('ref_jsonb'),
  xfJsonb: jsonb('xf_jsonb'),

  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  tableSiIdx: uniqueIndex('idx_sheet_shared_formulas_table_si').on(table.tableId, table.si),
  tableAnchorIdx: index('idx_sheet_shared_formulas_table_anchor').on(table.tableId, table.anchorRowId, table.anchorColumnId),
}));

export const sheetSharedFormulasRelations = relations(sheetSharedFormulas, ({ one }) => ({
  table: one(tables, {
    fields: [sheetSharedFormulas.tableId],
    references: [tables.id],
  }),
  anchorRow: one(tableRows, {
    fields: [sheetSharedFormulas.anchorRowId],
    references: [tableRows.id],
  }),
  anchorColumn: one(tableColumns, {
    fields: [sheetSharedFormulas.anchorColumnId],
    references: [tableColumns.id],
  }),
}));

export type SheetSharedFormula = typeof sheetSharedFormulas.$inferSelect;
export type NewSheetSharedFormula = typeof sheetSharedFormulas.$inferInsert;
