/**
 * Tables Schema
 * Stores metadata about dynamically created tables
 */

import { uuid, varchar, text, timestamp, uniqueIndex, jsonb, bigint } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { createSchemaAwareTable } from '../schema-helper';
import { projects } from './projects';
import { tableColumns } from './table-columns';
import { sheetStyles } from './sheet-styles';

export const tables = createSchemaAwareTable('tables', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  tableName: varchar('table_name', { length: 100 }).notNull().unique(), // Actual SQL table name
  displayName: varchar('display_name', { length: 255 }).notNull(),
  description: text('description'),
  tabColor: varchar('tab_color', { length: 20 }), // Sheet tab color (hex or rgb)
  layout: jsonb('layout'), // Stores column widths and row heights: { columnWidths: { 0: 150, 1: 200 }, rowHeights: { 0: 40, 1: 35 } }
  defaultStyleId: uuid('default_style_id').references(() => sheetStyles.id, { onDelete: 'set null' }),
  schemaName: varchar('schema_name', { length: 50 }).default('app'),
  dataVersion: bigint('data_version', { mode: 'number' }).notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  tableNameIdx: uniqueIndex('idx_tables_table_name').on(table.tableName),
  // compound index not supported directly on uniqueIndex in some versions, but separate is fine
}));

export const tablesRelations = relations(tables, ({ one, many }) => ({
  project: one(projects, {
    fields: [tables.projectId],
    references: [projects.id],
  }),
  defaultStyle: one(sheetStyles, {
    fields: [tables.defaultStyleId],
    references: [sheetStyles.id],
  }),
  columns: many(tableColumns),
}));
