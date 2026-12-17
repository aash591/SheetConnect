/**
 * Immutable, content-addressed fill fragments for sheet cell styles.
 */

import { smallint, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createSchemaAwareTable } from '../schema-helper';

export const sheetFills = createSchemaAwareTable('sheet_fills', {
  id: uuid('id').primaryKey().defaultRandom(),
  hash: text('hash').notNull(),
  patternType: text('pattern_type'),   // 'solid'|'gray125'|'darkGray'|'lightGrid'|null
  fgRgb: text('fg_rgb'),              // foreground / pattern color
  fgTheme: smallint('fg_theme'),
  bgRgb: text('bg_rgb'),              // background color
  bgTheme: smallint('bg_theme'),
}, (table) => ({
  hashIdx: uniqueIndex('idx_sheet_fills_hash').on(table.hash),
}));

export type SheetFill = typeof sheetFills.$inferSelect;
export type NewSheetFill = typeof sheetFills.$inferInsert;
