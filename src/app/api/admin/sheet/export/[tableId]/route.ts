/**
 * Sheet Export API — Project-level Excel export with ACTUAL Univer styling
 * Exports ALL tables in a project as separate sheets in a single .xlsx workbook.
 * Reads real cell styles from the database (header styles from tableColumns.data,
 * data cell styles from row JSONB) and converts Univer style format → ExcelJS.
 *
 * Preserves: column widths, row heights, per-cell font/fill/alignment/borders,
 * tab colors, frozen header row, and auto-filter.
 *
 * GET /api/admin/sheet/export/[projectId]?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
 */

import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tables, tableColumns } from '@/lib/drizzle/schema';
import { eq, asc } from 'drizzle-orm';
import { requireProjectPermission } from '@/lib/shared/project-access';
import { getAppName } from '@/lib/app-config';
import { getAllSheetTableRows } from '@/lib/services/sheet-row-read-service';
import ExcelJS from 'exceljs';

// ─── Pixel → Excel conversions ──────────────────────────────────────────────
const pxToColWidth = (px: number): number => Math.max(Math.round(px / 7), 8);
const pxToRowHeight = (px: number): number => Math.max(Math.round(px * 0.75), 15);

// ─── Color helper ───────────────────────────────────────────────────────────
// Normalizes color values to ARGB format ExcelJS expects
const NAMED_COLORS: Record<string, string> = {
    windowtext: '000000',
    window: 'FFFFFF',
    black: '000000',
    white: 'FFFFFF',
};

function toArgb(color: string | undefined | null): string | undefined {
    if (!color) return undefined;
    const trimmed = color.trim();
    if (!trimmed) return undefined;

    const named = NAMED_COLORS[trimmed.toLowerCase()];
    if (named) return `FF${named}`;

    const rgbMatch = trimmed.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+\s*)?\)$/i);
    if (rgbMatch) {
        const r = Math.min(255, Math.max(0, Number(rgbMatch[1])));
        const g = Math.min(255, Math.max(0, Number(rgbMatch[2])));
        const b = Math.min(255, Math.max(0, Number(rgbMatch[3])));
        const hex = [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('').toUpperCase();
        return `FF${hex}`;
    }

    let hex = trimmed.replace('#', '').toUpperCase();
    if (hex.length === 8) return hex;
    if (hex.length === 3) {
        hex = `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
    }
    if (hex.length !== 6) return undefined;
    return `FF${hex}`;
}

// ─── Univer border style number → ExcelJS border style ─────────────────────
function univerBorderStyle(s: number): ExcelJS.BorderStyle | undefined {
    switch (s) {
        case 1: return 'thin';
        case 2: return 'hair';
        case 3: return 'dotted';
        case 4: return 'dashed';
        case 5: return 'dashDot';
        case 6: return 'dashDotDot';
        case 7: return 'double';
        case 8: return 'medium';
        case 9: return 'mediumDashed';
        case 10: return 'mediumDashDot';
        case 11: return 'mediumDashDotDot';
        case 12: return 'slantDashDot';
        case 13: return 'thick';
        default: return undefined;
    }
}

// ─── Convert a single Univer border side to ExcelJS ─────────────────────────
function extractColorString(color: { rgb?: string } | string | undefined | null): string | undefined {
    if (!color) return undefined;
    if (typeof color === 'string') return color;
    return color.rgb || undefined;
}

function convertBorderSide(side: { s?: number; cl?: { rgb?: string } } | undefined): Partial<ExcelJS.Border> | undefined {
    if (!side || typeof side.s !== 'number' || side.s <= 0) return undefined;
    const style = univerBorderStyle(side.s);
    if (!style) return undefined;

    const result: Partial<ExcelJS.Border> = { style };
    const argb = toArgb(extractColorString(side.cl));
    if (argb) result.color = { argb };
    return result;
}

// ─── Convert Univer style object → ExcelJS cell styling ─────────────────────
interface UniverTextDecoration {
    s?: number;
    c?: number;
    cl?: { rgb?: string };
    t?: number | string;
}

interface UniverTextRotation {
    a?: number;
    v?: number;
}

interface UniverStyle {
    bl?: number;
    it?: number;
    fs?: number;
    ff?: string;
    fc?: string; // legacy key
    cl?: { rgb?: string } | string;
    bg?: { rgb: string } | string;
    ht?: number;
    vt?: number;
    tb?: number;
    ul?: number | UniverTextDecoration;
    st?: number | UniverTextDecoration;
    ol?: number | UniverTextDecoration;
    tr?: number | UniverTextRotation;
    n?: { pattern?: string } | string | null;
    bd?: {
        t?: { s?: number; cl?: { rgb?: string } };
        b?: { s?: number; cl?: { rgb?: string } };
        l?: { s?: number; cl?: { rgb?: string } };
        r?: { s?: number; cl?: { rgb?: string } };
    };
}

function isDecorationEnabled(value: number | UniverTextDecoration | undefined): boolean {
    if (typeof value === 'number') return value === 1;
    if (!value || typeof value !== 'object') return false;
    return value.s === 1;
}

function getUnderlineExcelValue(value: number | UniverTextDecoration | undefined): ExcelJS.Font['underline'] | undefined {
    if (typeof value === 'number') {
        return value === 1 ? true : undefined;
    }

    if (!value || typeof value !== 'object' || value.s !== 1) {
        return undefined;
    }

    if (value.t === 10 || value.t === 'double') {
        return 'double';
    }

    return true;
}

function extractNumberFormatPattern(us: UniverStyle | null | undefined): string | undefined {
    if (!us || typeof us !== 'object') return undefined;

    const raw = us.n;
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        return trimmed ? trimmed : undefined;
    }
    if (raw && typeof raw === 'object') {
        const pattern = (raw as Record<string, unknown>).pattern;
        if (typeof pattern === 'string') {
            const trimmed = pattern.trim();
            return trimmed ? trimmed : undefined;
        }
    }
    return undefined;
}

function convertUniverStyle(us: UniverStyle | null | undefined): {
    font?: Partial<ExcelJS.Font>;
    fill?: ExcelJS.Fill;
    alignment?: Partial<ExcelJS.Alignment>;
    border?: Partial<ExcelJS.Borders>;
    numFmt?: string;
} {
    if (!us || typeof us !== 'object') return {};

    const result: {
        font?: Partial<ExcelJS.Font>;
        fill?: ExcelJS.Fill;
        alignment?: Partial<ExcelJS.Alignment>;
        border?: Partial<ExcelJS.Borders>;
        numFmt?: string;
    } = {};

    // ── Font ─────────────────────────────────────────────────────────────
    const font: Partial<ExcelJS.Font> = {};
    let hasFont = false;

    if (us.bl === 1) { font.bold = true; hasFont = true; }
    if (us.it === 1) { font.italic = true; hasFont = true; }
    const underline = getUnderlineExcelValue(us.ul);
    if (underline) { font.underline = underline; hasFont = true; }
    if (isDecorationEnabled(us.st)) { font.strike = true; hasFont = true; }
    if (us.fs && typeof us.fs === 'number') { font.size = us.fs; hasFont = true; }
    if (us.ff && typeof us.ff === 'string') { font.name = us.ff; hasFont = true; }
    const fontColor = extractColorString(us.cl) || us.fc;

    if (fontColor) {
        const argb = toArgb(fontColor);
        if (argb) { font.color = { argb }; hasFont = true; }
    }

    if (hasFont) result.font = font;

    // ── Fill (background) ────────────────────────────────────────────────
    const bgColor = extractColorString(us.bg) || null;

    if (bgColor) {
        const argb = toArgb(bgColor);
        if (argb) {
            result.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb },
            };
        }
    }

    // ── Alignment ────────────────────────────────────────────────────────
    const alignment: Partial<ExcelJS.Alignment> = {};
    let hasAlignment = false;

    if (us.ht !== undefined) {
        const horizMap: Record<number, 'left' | 'center' | 'right'> = { 1: 'left', 2: 'center', 3: 'right' };
        if (horizMap[us.ht]) { alignment.horizontal = horizMap[us.ht]; hasAlignment = true; }
    }
    if (us.vt !== undefined) {
        const vertMap: Record<number, 'top' | 'middle' | 'bottom'> = { 1: 'top', 2: 'middle', 3: 'bottom' };
        if (vertMap[us.vt]) { alignment.vertical = vertMap[us.vt]; hasAlignment = true; }
    }
    if (us.tb === 3) { alignment.wrapText = true; hasAlignment = true; }
    if (typeof us.tr === 'number') {
        alignment.textRotation = us.tr as any;
        hasAlignment = true;
    } else if (us.tr && typeof us.tr === 'object') {
        if (us.tr.v === 1) {
            alignment.textRotation = 'vertical' as any;
            hasAlignment = true;
        } else if (typeof us.tr.a === 'number') {
            alignment.textRotation = us.tr.a as any;
            hasAlignment = true;
        }
    }

    if (hasAlignment) result.alignment = alignment;

    // ── Borders ──────────────────────────────────────────────────────────
    if (us.bd && typeof us.bd === 'object') {
        const border: Partial<ExcelJS.Borders> = {};
        let hasBorder = false;

        const top = convertBorderSide(us.bd.t);
        const bottom = convertBorderSide(us.bd.b);
        const left = convertBorderSide(us.bd.l);
        const right = convertBorderSide(us.bd.r);

        if (top) { border.top = top; hasBorder = true; }
        if (bottom) { border.bottom = bottom; hasBorder = true; }
        if (left) { border.left = left; hasBorder = true; }
        if (right) { border.right = right; hasBorder = true; }

        if (hasBorder) result.border = border;
    }

    const numberPattern = extractNumberFormatPattern(us);
    if (numberPattern) result.numFmt = numberPattern;

    return result;
}

// ─── Extract Univer style from various data formats ─────────────────────────
function extractUniverStyle(cellData: unknown): UniverStyle | null {
    if (!cellData || typeof cellData !== 'object') return null;

    const obj = cellData as Record<string, unknown>;

    // Format: { univerCell: { s: {...} } }
    if ('univerCell' in obj && obj.univerCell && typeof obj.univerCell === 'object') {
        const uc = obj.univerCell as Record<string, unknown>;
        if (uc.s && typeof uc.s === 'object') return uc.s as UniverStyle;
        // Check nested "a" property
        if (uc.a && typeof uc.a === 'object') {
            const nested = uc.a as Record<string, unknown>;
            if (nested.s && typeof nested.s === 'object') return nested.s as UniverStyle;
        }
    }

    // Format: { a: { s: {...} } }
    if ('a' in obj && obj.a && typeof obj.a === 'object') {
        const nested = obj.a as Record<string, unknown>;
        if (nested.s && typeof nested.s === 'object') return nested.s as UniverStyle;
    }

    // Format: { s: {...} }
    if ('s' in obj && obj.s && typeof obj.s === 'object') {
        return obj.s as UniverStyle;
    }

    return null;
}

// ─── Extract plain display value from cell data ─────────────────────────────
function extractCellValue(val: unknown): string | number | boolean | null {
    if (val === null || val === undefined) return null;
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return val;

    if (Array.isArray(val)) {
        return val
            .map((item: unknown) => {
                if (item === null || item === undefined) return '';
                if (typeof item === 'object') {
                    const o = item as Record<string, unknown>;
                    return String(o.v ?? o.value ?? o.label ?? item);
                }
                return String(item);
            })
            .filter(Boolean)
            .join(', ');
    }

    if (typeof val === 'object') {
        const obj = val as Record<string, unknown>;

        // Univer cell with explicit value (could be null/empty string — that's intentional)
        if ('v' in obj) return extractCellValue(obj.v);
        if ('value' in obj) return extractCellValue(obj.value);

        // Nested "a" format
        if ('a' in obj && typeof obj.a === 'object') {
            const nested = obj.a as Record<string, unknown>;
            if ('v' in nested) return extractCellValue(nested.v);
            // "a" exists but has no value → styled empty cell
            return null;
        }

        if ('label' in obj) return String(obj.label);

        // Univer cell object with only styling/metadata but no value
        // (keys like s, custom, t, p, f, si are all Univer metadata)
        const univerMetaKeys = new Set(['s', 'custom', 't', 'p', 'f', 'si', 'id']);
        const objKeys = Object.keys(obj);
        const isUniverStyleOnly = objKeys.length > 0 && objKeys.every(k => univerMetaKeys.has(k));
        if (isUniverStyleOnly) return null;

        // Also catch objects that look like nested Univer data (univerCell wrapper, etc.)
        if ('univerCell' in obj) {
            const uc = obj.univerCell as Record<string, unknown>;
            if (uc && typeof uc === 'object') {
                if ('v' in uc) return extractCellValue(uc.v);
                return null; // univerCell with no value
            }
        }
    }

    // Unknown object — return null rather than "[object Object]"
    return null;
}

// ─── Apply ExcelJS style to a cell ──────────────────────────────────────────
function applyStyle(cell: ExcelJS.Cell, style: ReturnType<typeof convertUniverStyle>) {
    if (style.font) cell.font = style.font;
    if (style.fill) cell.fill = style.fill;
    if (style.alignment) cell.alignment = style.alignment;
    if (style.border) cell.border = style.border;
    if (style.numFmt) cell.numFmt = style.numFmt;
}

function isDateLikeDataType(dataType: string | null | undefined): boolean {
    if (!dataType) return false;
    const dt = dataType.trim().toLowerCase();
    return dt === 'date' || dt === 'datetime' || dt === 'created_at' || dt === 'updated_at' || dt === 'createdat' || dt === 'updatedat';
}

function isCurrencyLikeDataType(dataType: string | null | undefined): boolean {
    return (dataType || '').trim().toLowerCase() === 'currency';
}

function getFallbackNumFmt(dataType: string | null | undefined, value: unknown): string | undefined {
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;

    if (isDateLikeDataType(dataType)) {
        const dt = (dataType || '').trim().toLowerCase();
        return dt === 'datetime' ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd';
    }

    if (isCurrencyLikeDataType(dataType)) {
        return '#,##0.00';
    }

    return undefined;
}

// ─── Default header style (matches Univer DEFAULT_HEADER_STYLE) ─────────────
const DEFAULT_HEADER_STYLE: UniverStyle = {
    bl: 1,
    bg: { rgb: '#f3f4f6' },
    ht: 2,
    vt: 2,
};

// =============================================================================
// MAIN EXPORT HANDLER
// =============================================================================

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ tableId: string }> }
) {
    try {
        const { tableId: projectId } = await params;
        const { searchParams } = new URL(request.url);
        const dateFrom = searchParams.get('dateFrom') || '';
        const dateTo = searchParams.get('dateTo') || '';

        // 1. Permission check
        const permission = await requireProjectPermission(request, projectId, 'sheets', 'read');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();

        // 2. Fetch all tables
        const projectTables = await db
            .select()
            .from(tables)
            .where(eq(tables.projectId, projectId))
            .orderBy(asc(tables.createdAt));

        if (projectTables.length === 0) {
            return NextResponse.json(
                { success: false, error: 'No sheets found in this project' },
                { status: 404 }
            );
        }

        // 3. Create workbook
        const wb = new ExcelJS.Workbook();
        wb.creator = getAppName();
        wb.created = new Date();

        const usedSheetNames = new Set<string>();

        for (const table of projectTables) {
            // ── Fetch columns ────────────────────────────────────────────────
            const columns = await db
                .select()
                .from(tableColumns)
                .where(eq(tableColumns.tableId, table.id))
                .orderBy(asc(tableColumns.order));

            if (columns.length === 0) continue;

            // ── Fetch sparse-hydrated rows in canonical sheet order ─────────
            const createdAtLte = dateTo
                ? (() => {
                    const endDate = new Date(dateTo);
                    endDate.setDate(endDate.getDate() + 1);
                    return endDate;
                })()
                : undefined;
            const rows = await getAllSheetTableRows(table.id, {
                ...(dateFrom ? { createdAtGte: new Date(dateFrom) } : {}),
                ...(createdAtLte ? { createdAtLte } : {}),
            });

            // ── Unique sheet name ────────────────────────────────────────────
            let sheetName = (table.displayName || table.tableName || 'Sheet').slice(0, 31);
            sheetName = sheetName.replace(/[\\/*?:\[\]]/g, '');
            let uniqueName = sheetName;
            let suffix = 1;
            while (usedSheetNames.has(uniqueName.toLowerCase())) {
                const maxBase = 31 - String(suffix).length - 1;
                uniqueName = `${sheetName.slice(0, maxBase)}_${suffix}`;
                suffix++;
            }
            usedSheetNames.add(uniqueName.toLowerCase());

            // ── Create worksheet ─────────────────────────────────────────────
            const wsOptions: Partial<ExcelJS.AddWorksheetOptions> = {};
            if (table.tabColor) {
                wsOptions.properties = {
                    tabColor: { argb: 'FF' + table.tabColor.replace('#', '') },
                };
            }
            const ws = wb.addWorksheet(uniqueName, wsOptions);

            // ── Read saved layout ────────────────────────────────────────────
            const savedLayout = (table.layout as Record<string, unknown>) || {};
            const savedColumnWidths = (savedLayout.columnWidths || {}) as Record<number, number>;
            const savedRowHeights = (savedLayout.rowHeights || {}) as Record<number, number>;

            // ── Column keys ──────────────────────────────────────────────────
            const headers = columns.map(col => col.displayName || col.columnName);
            const columnKeys = columns.map(col => col.columnName);

            // ── Set up columns with widths ───────────────────────────────────
            ws.columns = columns.map((col, i) => {
                const header = col.displayName || col.columnName;
                const px = savedColumnWidths[i];
                let width: number;

                if (px && typeof px === 'number') {
                    width = pxToColWidth(px);
                } else {
                    let maxLen = header.length;
                    for (const row of rows) {
                        const val = extractCellValue(row[columnKeys[i]]);
                        const len = String(val ?? '').length;
                        if (len > maxLen) maxLen = len;
                    }
                    width = Math.min(Math.max(maxLen + 2, 10), 50);
                }

                return { header, key: col.columnName, width };
            });

            // ── Style the header row with ACTUAL Univer styles ───────────────
            const headerRow = ws.getRow(1);
            columns.forEach((col, colIndex) => {
                const cell = headerRow.getCell(colIndex + 1);

                // Extract the real style from column data, or use default
                const savedStyle = extractUniverStyle(col.data);
                const univerStyle = savedStyle || DEFAULT_HEADER_STYLE;
                const excelStyle = convertUniverStyle(univerStyle);
                applyStyle(cell, excelStyle);
            });

            // Header row height
            const headerPx = savedRowHeights[0];
            headerRow.height = headerPx ? pxToRowHeight(headerPx) : 30;

            // Freeze header row
            ws.views = [{ state: 'frozen', ySplit: 1, xSplit: 0 }];

            // Auto-filter
            if (columns.length > 0) {
                ws.autoFilter = {
                    from: { row: 1, column: 1 },
                    to: { row: 1, column: columns.length },
                };
            }

            // ── Populate data rows with per-cell styles ──────────────────────
            for (let r = 0; r < rows.length; r++) {
                const row = rows[r];
                const values: (string | number | boolean | null)[] = [];

                for (const key of columnKeys) {
                    values.push(extractCellValue(row[key]));
                }

                const dataRow = ws.addRow(values);

                // Apply saved row height
                const layoutRowIndex = r + 1;
                const rowPx = savedRowHeights[layoutRowIndex];
                if (rowPx && typeof rowPx === 'number') {
                    dataRow.height = pxToRowHeight(rowPx);
                }

                // Apply per-cell styles from saved Univer data
                for (let c = 0; c < columnKeys.length; c++) {
                    const cell = dataRow.getCell(c + 1);
                    const rawVal = row[columnKeys[c]];
                    const extractedValue = values[c] ?? null;
                    const cellStyle = extractUniverStyle(rawVal);

                    if (cellStyle) {
                        const excelStyle = convertUniverStyle(cellStyle);
                        applyStyle(cell, excelStyle);
                    } else {
                        // Default data cell styling: vertical middle
                        cell.alignment = { vertical: 'middle' };
                    }

                    // If style didn't include number format, derive a safe fallback from column type.
                    if (!cell.numFmt) {
                        const fallbackNumFmt = getFallbackNumFmt(columns[c]?.dataType, extractedValue);
                        if (fallbackNumFmt) {
                            cell.numFmt = fallbackNumFmt;
                        }
                    }
                }
            }
        }

        // 4. Ensure at least one sheet was added
        if (wb.worksheets.length === 0) {
            return NextResponse.json(
                { success: false, error: 'No sheets with data to export' },
                { status: 404 }
            );
        }

        // 5. Generate Excel buffer
        const buffer = await wb.xlsx.writeBuffer();

        // 6. Build filename
        const firstTableName = projectTables[0]?.displayName || 'Export';
        const safeName = firstTableName
            .replace(/[^a-zA-Z0-9_\- ]/g, '')
            .replace(/\s+/g, '_');
        const date = new Date().toISOString().slice(0, 10);
        const filename = `${safeName}_Project_${date}.xlsx`;

        // 7. Return as downloadable file
        return new NextResponse(buffer, {
            status: 200,
            headers: {
                'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'Content-Disposition': `attachment; filename="${filename}"`,
            },
        });

    } catch (error) {
        console.error('Error exporting project sheets:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to export sheet data' },
            { status: 500 }
        );
    }
}
