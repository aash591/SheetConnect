/**
 * Immutable, content-addressed alignment fragments for sheet cell styles.
 *
 * Text rotation: 0-180 degrees, or 255 for vertical stacked text.
 */

import { integer, real, smallint, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createSchemaAwareTable } from '../schema-helper';

export const sheetAlignments = createSchemaAwareTable('sheet_alignments', {
  id: uuid('id').primaryKey().defaultRandom(),
  hash: text('hash').notNull(),
  horizontal: text('horizontal'),       // 'left'|'center'|'right'|'justify'|'fill'
  vertical: text('vertical'),           // 'top'|'middle'|'bottom'
  wrapText: integer('wrap_text'),       // wrap strategy enum value
  shrinkToFit: integer('shrink_to_fit'),// legacy/extended compatibility
  indent: smallint('indent'),           // legacy fallback
  textRotation: smallint('text_rotation'),
  textRotationVertical: integer('text_rotation_vertical'),
  textDirection: smallint('text_direction'),
  padTop: real('pad_top'),
  padRight: real('pad_right'),
  padBottom: real('pad_bottom'),
  padLeft: real('pad_left'),
}, (table) => ({
  hashIdx: uniqueIndex('idx_sheet_alignments_hash').on(table.hash),
}));

export type SheetAlignment = typeof sheetAlignments.$inferSelect;
export type NewSheetAlignment = typeof sheetAlignments.$inferInsert;
