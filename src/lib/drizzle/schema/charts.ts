/**
 * Charts Schema
 * Chart configurations for project dashboards
 */

import { uuid, varchar, jsonb, boolean, timestamp, index, integer } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { createSchemaAwareTable } from '../schema-helper';
import { projects } from './projects';
import { tables } from './tables';

export const charts = createSchemaAwareTable('charts', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  tableId: uuid('table_id').references(() => tables.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 255 }).notNull(),
  chartType: varchar('chart_type', { length: 50 }).notNull(), // pie, bar, line, number, pivot
  config: jsonb('config').notNull(),
  /* Expected config format:
    {
      groupByColumnId: 'uuid',     // column to group by (for pie/bar/line)
      pivotRowColumnId?: 'uuid',   // row dimension (for pivot charts)
      pivotColumnColumnId?: 'uuid',// column dimension (optional, for pivot charts)
      aggregation: 'count',        // count | sum | avg
      valueColumnIds?: ['uuid'],   // columns to sum/avg (optional, required for sum/avg)
      dateGrouping?: 'day',        // day | week | month | quarter | year (for charts with date columns)
      dateDisplayFormat?: 'MMM YYYY', // display format for date labels (e.g. MMM, MMMM YYYY, Qn YYYY, etc.)
      colors?: {},                 // custom color overrides
      filters?: [],                // optional filters
    }
  */
  sortOrder: integer('sort_order').default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  projectIdx: index('idx_charts_project_id').on(table.projectId),
  tableIdx: index('idx_charts_table_id').on(table.tableId),
  isActiveIdx: index('idx_charts_is_active').on(table.isActive),
}));

export const chartsRelations = relations(charts, ({ one }) => ({
  project: one(projects, {
    fields: [charts.projectId],
    references: [projects.id],
  }),
  table: one(tables, {
    fields: [charts.tableId],
    references: [tables.id],
  }),
}));
