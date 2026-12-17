/**
 * Immutable, content-addressed font fragments for sheet cell styles.
 */

import { integer, real, smallint, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createSchemaAwareTable } from '../schema-helper';

export const sheetFonts = createSchemaAwareTable('sheet_fonts', {
  id: uuid('id').primaryKey().defaultRandom(),
  hash: text('hash').notNull(),
  bl: integer('bl'),          // bold (0|1)
  it: integer('it'),          // italic (0|1)
  ul: text('ul'),             // legacy underline kind fallback
  ulShow: integer('ul_show'),
  ulFollowFontColor: integer('ul_follow_font_color'),
  ulColorRgb: text('ul_color_rgb'),
  ulColorTheme: smallint('ul_color_theme'),
  ulLineType: smallint('ul_line_type'),
  bblShow: integer('bbl_show'),
  bblFollowFontColor: integer('bbl_follow_font_color'),
  bblColorRgb: text('bbl_color_rgb'),
  bblColorTheme: smallint('bbl_color_theme'),
  bblLineType: smallint('bbl_line_type'),
  st: integer('st'),          // strikethrough show (0|1)
  stFollowFontColor: integer('st_follow_font_color'),
  stColorRgb: text('st_color_rgb'),
  stColorTheme: smallint('st_color_theme'),
  stLineType: smallint('st_line_type'),
  ol: integer('ol'),          // overline show (0|1)
  olFollowFontColor: integer('ol_follow_font_color'),
  olColorRgb: text('ol_color_rgb'),
  olColorTheme: smallint('ol_color_theme'),
  olLineType: smallint('ol_line_type'),
  ff: text('ff'),             // font family
  fs: real('fs'),             // font size
  clRgb: text('cl_rgb'),      // font color
  clTheme: smallint('cl_theme'),
  script: text('script'),     // 'normal'|'super'|'sub'|null
}, (table) => ({
  hashIdx: uniqueIndex('idx_sheet_fonts_hash').on(table.hash),
}));

export type SheetFont = typeof sheetFonts.$inferSelect;
export type NewSheetFont = typeof sheetFonts.$inferInsert;
