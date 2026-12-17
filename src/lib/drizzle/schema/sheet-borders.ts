/**
 * Immutable, content-addressed border fragments for sheet cell styles.
 *
 * Supports outer edges, inner borders, and the full Univer diagonal /
 * angled border vocabulary without falling back to raw JSON storage.
 */

import { integer, smallint, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createSchemaAwareTable } from '../schema-helper';

export const sheetBorders = createSchemaAwareTable('sheet_borders', {
  id: uuid('id').primaryKey().defaultRandom(),
  hash: text('hash').notNull(),

  // Outer edges
  tStyle: text('t_style'),
  tColor: text('t_color'),
  tColorTheme: smallint('t_color_theme'),
  bStyle: text('b_style'),
  bColor: text('b_color'),
  bColorTheme: smallint('b_color_theme'),
  lStyle: text('l_style'),
  lColor: text('l_color'),
  lColorTheme: smallint('l_color_theme'),
  rStyle: text('r_style'),
  rColor: text('r_color'),
  rColorTheme: smallint('r_color_theme'),

  // Inner borders (kept for compatibility with existing range-border payloads)
  innerHStyle: text('inner_h_style'),
  innerHColor: text('inner_h_color'),
  innerHColorTheme: smallint('inner_h_color_theme'),
  innerVStyle: text('inner_v_style'),
  innerVColor: text('inner_v_color'),
  innerVColorTheme: smallint('inner_v_color_theme'),

  // Legacy diagonal representation
  diagUp: integer('diag_up'),
  diagDown: integer('diag_down'),
  diagStyle: text('diag_style'),
  diagColor: text('diag_color'),
  diagColorTheme: smallint('diag_color_theme'),

  // Explicit diagonal / angled border segments
  tlBrStyle: text('tl_br_style'),
  tlBrColor: text('tl_br_color'),
  tlBrColorTheme: smallint('tl_br_color_theme'),
  tlBcStyle: text('tl_bc_style'),
  tlBcColor: text('tl_bc_color'),
  tlBcColorTheme: smallint('tl_bc_color_theme'),
  tlMrStyle: text('tl_mr_style'),
  tlMrColor: text('tl_mr_color'),
  tlMrColorTheme: smallint('tl_mr_color_theme'),
  blTrStyle: text('bl_tr_style'),
  blTrColor: text('bl_tr_color'),
  blTrColorTheme: smallint('bl_tr_color_theme'),
  mlTrStyle: text('ml_tr_style'),
  mlTrColor: text('ml_tr_color'),
  mlTrColorTheme: smallint('ml_tr_color_theme'),
  bcTrStyle: text('bc_tr_style'),
  bcTrColor: text('bc_tr_color'),
  bcTrColorTheme: smallint('bc_tr_color_theme'),
}, (table) => ({
  hashIdx: uniqueIndex('idx_sheet_borders_hash').on(table.hash),
}));

export type SheetBorder = typeof sheetBorders.$inferSelect;
export type NewSheetBorder = typeof sheetBorders.$inferInsert;
