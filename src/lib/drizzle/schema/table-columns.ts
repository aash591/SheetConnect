/**
 * Table Columns Schema
 * Stores metadata about columns in dynamic tables
 */

import { uuid, varchar, boolean, text, timestamp, index, integer, jsonb } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { createSchemaAwareTable } from '../schema-helper';
import { tables } from './tables';
import { sheetStyles } from './sheet-styles';

export const tableColumns = createSchemaAwareTable('table_columns', {
  id: uuid('id').primaryKey().defaultRandom(),
  tableId: uuid('table_id').references(() => tables.id, { onDelete: 'cascade' }),
  columnName: varchar('column_name', { length: 100 }).notNull(),
  displayName: varchar('display_name', { length: 255 }),
  questionId: varchar('question_id', { length: 100 }), // Legacy: for form mapping
  dataType: varchar('data_type', { length: 50 }).notNull(), // text, number, date, relation, image, etc.

  // Relations: if dataType === 'relation'
  relationTableId: uuid('relation_table_id'), // Self-reference or reference to other table 
  // We can't strictly FK loop here easily in definition without circular deps, so we handle logic continuously
  // But logically it references tables.id

  relationColumnName: varchar('relation_column_name', { length: 100 }), // The column to DISPLAY in the dropdown (e.g. 'name')

  isNullable: boolean('is_nullable').default(true),
  defaultValue: text('default_value'),
  isIndexed: boolean('is_indexed').default(false),
  isUnique: boolean('is_unique').default(false),

  order: integer('order').default(0), // For column ordering in the UI

  // Raw Univer cell data (styling, formatting, etc.) for the header cell
  // This stores the full Univer cell object while displayName/columnName are used for the text
  data: jsonb('data'), // Stores raw Univer cell data: { "a": { "v": "...", "s": {...} } }
  defaultStyleId: uuid('default_style_id').references(() => sheetStyles.id, { onDelete: 'set null' }),

  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  tableColumnIdx: index('idx_table_columns_table_column').on(table.tableId, table.columnName),
}));

export const tableColumnsRelations = relations(tableColumns, ({ one }) => ({
  table: one(tables, {
    fields: [tableColumns.tableId],
    references: [tables.id],
    relationName: 'table_columns',
  }),
  defaultStyle: one(sheetStyles, {
    fields: [tableColumns.defaultStyleId],
    references: [sheetStyles.id],
  }),
  // We define the relation manually to avoid circular import issues in pure definitions if not needed
}));
