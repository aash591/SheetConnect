/**
 * Immutable, content-addressed composed styles for sheet cells.
 *
 * The master style table composes foreign keys to the four sub-tables
 * (font, fill, border, alignment) plus an inline number-format pattern.
 */

import { relations } from 'drizzle-orm';
import { text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createSchemaAwareTable } from '../schema-helper';
import { sheetFonts } from './sheet-fonts';
import { sheetFills } from './sheet-fills';
import { sheetBorders } from './sheet-borders';
import { sheetAlignments } from './sheet-alignments';

export const sheetStyles = createSchemaAwareTable('sheet_styles', {
  id: uuid('id').primaryKey().defaultRandom(),
  fontId: uuid('font_id').references(() => sheetFonts.id),
  fillId: uuid('fill_id').references(() => sheetFills.id),
  borderId: uuid('border_id').references(() => sheetBorders.id),
  alignmentId: uuid('alignment_id').references(() => sheetAlignments.id),
  numFmtPattern: text('num_fmt_pattern'),
  hash: text('hash').notNull(),
}, (table) => ({
  hashIdx: uniqueIndex('idx_sheet_styles_hash').on(table.hash),
}));

export const sheetStylesRelations = relations(sheetStyles, ({ one }) => ({
  font: one(sheetFonts, {
    fields: [sheetStyles.fontId],
    references: [sheetFonts.id],
  }),
  fill: one(sheetFills, {
    fields: [sheetStyles.fillId],
    references: [sheetFills.id],
  }),
  border: one(sheetBorders, {
    fields: [sheetStyles.borderId],
    references: [sheetBorders.id],
  }),
  alignment: one(sheetAlignments, {
    fields: [sheetStyles.alignmentId],
    references: [sheetAlignments.id],
  }),
}));

export type SheetStyle = typeof sheetStyles.$inferSelect;
export type NewSheetStyle = typeof sheetStyles.$inferInsert;
