/**
 * Shared cell-value utilities for displaying Univer/Excel cell data
 * outside the spreadsheet (forms, charts, task cards, previews).
 *
 * ⚠️  This file does NOT touch UniverSheet read/write logic.
 */

import { format as formatDateFns } from 'date-fns';

// ─── Constants ──────────────────────────────────
const MS_PER_DAY = 24 * 60 * 60 * 1000;
// Excel epoch in UTC: Dec 30, 1899 (serial 1 = Jan 1, 1900)
// Using Date.UTC avoids any local-timezone offset issues.
const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);

// ─── Excel Serial ↔ JS Date ────────────────────

/**
 * Convert an Excel serial number to a JavaScript Date (UTC-based).
 * Excel serial 1 = Jan 1 1900.
 *
 * Uses UTC epoch so the resulting Date's UTC year/month/day are correct
 * regardless of the browser's local timezone (avoids the IST/UTC shift
 * that was causing e.g. 01-Jan → 2025-12-31).
 */
export function excelSerialToJSDate(serial: number): Date {
    return new Date(EXCEL_EPOCH_UTC + serial * MS_PER_DAY);
}

/**
 * Convert a JS Date into an Excel serial while preserving the visible
 * local date/time parts chosen in the UI.
 */
export function jsDateToExcelSerial(date: Date): number {
    const utcMs = Date.UTC(
        date.getFullYear(),
        date.getMonth(),
        date.getDate(),
        date.getHours(),
        date.getMinutes(),
        date.getSeconds(),
        date.getMilliseconds(),
    );

    return (utcMs - EXCEL_EPOCH_UTC) / MS_PER_DAY;
}

/**
 * Format an Excel serial directly to a display string using pure UTC
 * extraction — completely bypasses JS timezone conversion.
 *
 * This is the preferred way to format Excel dates for display.
 */
export function formatExcelDate(serial: number, dateFnsPattern: string): string {
    const ms = EXCEL_EPOCH_UTC + serial * MS_PER_DAY;
    const d = new Date(ms);
    // Build a Date whose *local* y/m/d match the UTC y/m/d so that
    // date-fns format() (which always uses local time) produces the right output.
    const local = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(),
        d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
    return formatDateFns(local, dateFnsPattern);
}

/**
 * Returns true when `value` looks like a plausible Excel date serial
 * (positive finite number in the range 1 … ~2 958 465).
 */
export function isExcelDateSerial(value: unknown): value is number {
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    return value >= 1 && value <= 2958465;
}

// ─── Column-type helpers ────────────────────────

export function isDateColumnType(dataType: string): boolean {
    const dt = dataType.toLowerCase();
    return dt === 'date' || dt === 'datetime' ||
        dt === 'created_at' || dt === 'updated_at' ||
        dt === 'createdat' || dt === 'updatedat';
}

const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_MONTH_RE = /^(\d{4})-(\d{2})$/;
const ISO_WEEK_RE = /^Week of (\d{4})-(\d{2})-(\d{2})$/i;

function buildLocalDate(year: number, month: number, day: number): Date | null {
    if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
    const d = new Date(year, month - 1, day);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return d;
}

function parseIsoGroupDate(value: string): { kind: 'day' | 'month' | 'week'; date: Date } | null {
    const weekMatch = value.match(ISO_WEEK_RE);
    if (weekMatch) {
        const [, y, m, d] = weekMatch;
        const parsed = buildLocalDate(Number(y), Number(m), Number(d));
        return parsed ? { kind: 'week', date: parsed } : null;
    }

    const dayMatch = value.match(ISO_DAY_RE);
    if (dayMatch) {
        const [, y, m, d] = dayMatch;
        const parsed = buildLocalDate(Number(y), Number(m), Number(d));
        return parsed ? { kind: 'day', date: parsed } : null;
    }

    const monthMatch = value.match(ISO_MONTH_RE);
    if (monthMatch) {
        const [, y, m] = monthMatch;
        const parsed = buildLocalDate(Number(y), Number(m), 1);
        return parsed ? { kind: 'month', date: parsed } : null;
    }

    return null;
}

/**
 * Converts grouped ISO date labels from chart APIs into human-readable labels.
 * Examples:
 * - "2026-01-01" -> "Jan 01"
 * - "2026-01" -> "Jan 2026"
 * - "Week of 2026-01-04" -> "Week of 04 Jan"
 */
export function formatChartDateLabel(value: unknown): string {
    if (value === null || value === undefined) return '';
    const raw = String(value).trim();
    if (!raw) return '';

    const parsed = parseIsoGroupDate(raw);
    if (!parsed) return raw;

    if (parsed.kind === 'month') return formatDateFns(parsed.date, 'MMM yyyy');
    if (parsed.kind === 'week') return `Week of ${formatDateFns(parsed.date, 'dd MMM')}`;
    return formatDateFns(parsed.date, 'MMM dd');
}

// ─── Format-pattern helpers ─────────────────────

const DATE_TOKEN_RE = /(?:^|[^a-zA-Z])(d{1,4}|h{1,2}|m{1,4}|s{1,2}|y{1,4}|AM\/PM)(?:$|[^a-zA-Z])/i;

/**
 * Returns true if an Excel number-format pattern represents a date/time
 * rather than a numeric format.
 */
export function isDateFormatPattern(pattern: string): boolean {
    if (!pattern) return false;
    // Patterns with $, %, # or leading 0 are number/currency formats
    if (/[$%#]/.test(pattern.replace(/AM\/PM/gi, ''))) return false;
    return DATE_TOKEN_RE.test(pattern);
}

/**
 * Convert an Excel date-format pattern (e.g. `dd-mmm`) to a
 * date-fns compatible pattern (e.g. `dd-MMM`).
 */
export function excelPatternToDateFns(excelPattern: string): string {
    // Protect AM/PM from tokenizer
    let pattern = excelPattern.replace(/AM\/PM/gi, '§AMPM§');

    // Tokenize: runs of identical letters OR non-letter runs
    const tokens = pattern.match(/([a-zA-Z§])\1*|[^a-zA-Z§]+/g) || [];

    const findAdj = (idx: number, dir: -1 | 1): string | null => {
        for (let i = idx + dir; i >= 0 && i < tokens.length; i += dir) {
            if (/^[a-zA-Z]+$/.test(tokens[i])) return tokens[i];
        }
        return null;
    };

    const out = tokens.map((tok, idx) => {
        if (tok === '§AMPM§') return 'a';
        const lo = tok.toLowerCase();
        switch (lo) {
            case 'mmmm': return 'MMMM';
            case 'mmm': return 'MMM';
            case 'mm':
            case 'm': {
                const prev = findAdj(idx, -1)?.toLowerCase();
                const next = findAdj(idx, 1)?.toLowerCase();
                const isMinute =
                    (prev && /^h+$/.test(prev)) ||
                    (next && /^s+$/.test(next));
                return isMinute ? lo : (lo === 'mm' ? 'MM' : 'M');
            }
            case 'ddd': return 'EEE';
            case 'dddd': return 'EEEE';
            default: return tok;
        }
    });

    return out.join('');
}

const DATE_FNS_TO_EXCEL_TOKEN_MAP: Array<[string, string]> = [
    ['EEEE', 'dddd'],
    ['EEE', 'ddd'],
    ['MMMM', 'mmmm'],
    ['MMM', 'mmm'],
    ['yyyy', 'yyyy'],
    ['yy', 'yy'],
    ['dd', 'dd'],
    ['d', 'd'],
    ['HH', 'hh'],
    ['H', 'h'],
    ['hh', 'hh'],
    ['h', 'h'],
    ['MM', 'mm'],
    ['M', 'm'],
    ['mm', 'mm'],
    ['a', 'AM/PM'],
];

/**
 * Convert the project's date-fns style builder pattern into an Excel-like
 * number-format pattern for serialized date cells.
 */
export function dateFnsPatternToExcel(pattern: string): string {
    if (!pattern) return pattern;

    let result = '';
    let index = 0;

    while (index < pattern.length) {
        const match = DATE_FNS_TO_EXCEL_TOKEN_MAP.find(([token]) => pattern.startsWith(token, index));
        if (match) {
            result += match[1];
            index += match[0].length;
            continue;
        }

        result += pattern[index];
        index += 1;
    }

    return result;
}

export function resolveDateCellPattern(dateFormat?: string, customDateFormat?: string): string {
    if (customDateFormat && customDateFormat.trim()) {
        return dateFnsPatternToExcel(customDateFormat.trim());
    }

    switch (dateFormat) {
        case 'month-year':
            return 'mmm yyyy';
        case 'month-only':
            return 'mmmm';
        case 'year-only':
            return 'yyyy';
        case 'date-with-time':
            return 'dd mmm yyyy hh:mm AM/PM';
        case 'time-only':
            return 'hh:mm AM/PM';
        case 'date-only':
        case 'full':
        default:
            return 'dd mmm yyyy';
    }
}

interface SerializedDateCellOptions {
    dateFormat?: string;
    customDateFormat?: string;
}

export function buildSerializedDateCell(
    date: Date,
    options: SerializedDateCellOptions = {},
): { v: number; s: { tb: number; n: { pattern: string } } } {
    return {
        v: jsDateToExcelSerial(date),
        s: {
            tb: 2,
            n: {
                pattern: resolveDateCellPattern(options.dateFormat, options.customDateFormat),
            },
        },
    };
}

// ─── Number formatting ──────────────────────────

function sanitizeAffix(affix: string): string {
    return affix
        .replace(/\[\$([^\]-]+)(?:-[^\]]+)?\]/g, '$1') // Excel locale currency token, e.g. [$₹-en-IN]
        .replace(/\[[^\]]*]/g, '') // Remove non-currency bracket tokens like [Red]
        .replace(/\\/g, '')
        .replace(/_./g, '')
        .replace(/\*/g, '')
        .replace(/"/g, '')
        .replace(/[0#%]/g, '');
}

/**
 * Extract currency/number prefix and suffix from an Excel number-format pattern.
 * E.g. `$#,##0.00` → { prefix: '$', suffix: '' }
 *      `[$₹-en-IN]#,##0` → { prefix: '₹', suffix: '' }
 *      `#,##0" USD"` → { prefix: '', suffix: ' USD' }
 */
export function extractCurrencyAffixes(pattern: string): { prefix: string; suffix: string } {
    const mainPattern = pattern.split(';')[0] || pattern;
    const firstDigitIdx = mainPattern.search(/[0#]/);
    const lastDigitIdx = Math.max(mainPattern.lastIndexOf('0'), mainPattern.lastIndexOf('#'));
    const prefix = firstDigitIdx > 0 ? sanitizeAffix(mainPattern.slice(0, firstDigitIdx)) : '';
    const suffix = lastDigitIdx >= 0 ? sanitizeAffix(mainPattern.slice(lastDigitIdx + 1)) : '';
    return { prefix, suffix };
}

export function applyNumberFormat(value: number, pattern: string): string {
    const mainPattern = pattern.split(';')[0] || pattern;
    const hasPercent = mainPattern.includes('%');
    const decMatch = mainPattern.match(/\.(0+)/);
    const decimals = decMatch ? decMatch[1].length : 0;
    const hasComma = mainPattern.includes(',');

    const { prefix, suffix } = extractCurrencyAffixes(pattern);

    const num = hasPercent ? value * 100 : value;
    const absNum = Math.abs(num);
    let formatted: string;

    if (hasComma) {
        formatted = absNum.toLocaleString('en-US', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
        });
    } else {
        formatted = decimals > 0 ? absNum.toFixed(decimals) : String(Math.round(absNum));
    }

    formatted = `${prefix}${formatted}${suffix}`;
    if (hasPercent) formatted += '%';
    if (num < 0) formatted = `-${formatted}`;

    return formatted;
}

// ─── Main display formatter ─────────────────────

interface CellObject {
    v?: unknown;
    t?: number;
    s?: { n?: { pattern?: string };[k: string]: unknown };
    [k: string]: unknown;
}

function formatNestedDisplayValue(
    value: unknown,
    columnDataType?: string,
    depth = 0,
): string {
    if (depth > 4 || value === null || value === undefined) return '';

    if (typeof value === 'string') return value;
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';

    if (typeof value === 'number') {
        if (columnDataType && isDateColumnType(columnDataType) && isExcelDateSerial(value)) {
            try { return formatExcelDate(value, 'dd MMM yyyy'); }
            catch { return String(value); }
        }
        return String(value);
    }

    if (Array.isArray(value)) {
        return value
            .map(item => formatNestedDisplayValue(item, columnDataType, depth + 1))
            .filter(item => item !== '')
            .join(', ');
    }

    if (typeof value === 'object') {
        const obj = value as Record<string, unknown>;

        if ('v' in obj) {
            return formatNestedDisplayValue(obj.v, columnDataType, depth + 1);
        }

        if (typeof obj.label === 'string') return obj.label;
        if (typeof obj.name === 'string') return obj.name;

        if ('value' in obj) {
            return formatNestedDisplayValue(obj.value, columnDataType, depth + 1);
        }

        return '';
    }

    return String(value);
}

/**
 * Given raw cell data (rich Univer cell object **or** a plain value),
 * return a human-readable display string.
 *
 * Handles:
 * - Excel date serials + format pattern  → formatted date  (46024 + "dd-mmm" → "01-Jan")
 * - Currency / number patterns           → formatted number (74 + "$#,##0" → "$74")
 * - Plain strings / numbers / booleans
 *
 * @param cellData        The raw cell value from the database row
 * @param columnDataType  Optional column dataType hint ("date", "number", …)
 */
export function formatCellDisplayValue(
    cellData: unknown,
    columnDataType?: string,
): string {
    if (cellData === null || cellData === undefined) return '';
    if (typeof cellData === 'string') return cellData;
    if (typeof cellData === 'boolean') return cellData ? 'Yes' : 'No';

    // Plain number without cell wrapper
    if (typeof cellData === 'number') {
        if (columnDataType && isDateColumnType(columnDataType) && isExcelDateSerial(cellData)) {
            try { return formatExcelDate(cellData, 'dd MMM yyyy'); }
            catch { return String(cellData); }
        }
        return String(cellData);
    }

    if (Array.isArray(cellData)) return formatNestedDisplayValue(cellData, columnDataType);
    if (typeof cellData !== 'object') return String(cellData ?? '');

    const cell = cellData as CellObject;
    const rawValue = cell.v;
    const pattern = cell.s?.n?.pattern as string | undefined;

    if (rawValue === null || rawValue === undefined) return '';

    // ── Numeric value with a format pattern ──
    if (pattern && typeof rawValue === 'number') {
        if (isDateFormatPattern(pattern)) {
            try {
                return formatExcelDate(rawValue, excelPatternToDateFns(pattern));
            } catch { return formatNestedDisplayValue(rawValue, columnDataType); }
        }
        // Number / currency format
        try { return applyNumberFormat(rawValue, pattern); }
        catch { return formatNestedDisplayValue(rawValue, columnDataType); }
    }

    // ── Date column with numeric serial but no pattern ──
    if (typeof rawValue === 'number' && isExcelDateSerial(rawValue)) {
        if (columnDataType && isDateColumnType(columnDataType)) {
            try { return formatExcelDate(rawValue, 'dd MMM yyyy'); }
            catch { return formatNestedDisplayValue(rawValue, columnDataType); }
        }
    }

    return formatNestedDisplayValue(rawValue, columnDataType);
}

/**
 * Resolve a cell value to a JS Date (or null).
 * Useful for chart grouping and form date-input population.
 */
export function resolveCellDate(
    cellData: unknown,
    columnDataType?: string,
): Date | null {
    if (cellData === null || cellData === undefined) return null;

    let rawValue: unknown;
    let pattern: string | undefined;

    if (typeof cellData === 'object' && !Array.isArray(cellData)) {
        const cell = cellData as CellObject;
        rawValue = cell.v;
        pattern = cell.s?.n?.pattern as string | undefined;
    } else {
        rawValue = cellData;
    }

    if (rawValue === null || rawValue === undefined) return null;

    // Numeric Excel serial
    if (typeof rawValue === 'number' && isExcelDateSerial(rawValue)) {
        const isDate =
            (pattern && isDateFormatPattern(pattern)) ||
            (columnDataType && isDateColumnType(columnDataType));
        if (isDate) {
            // Return a Date whose local y/m/d matches the UTC y/m/d to avoid TZ drift
            const utc = excelSerialToJSDate(rawValue);
            return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate(),
                utc.getUTCHours(), utc.getUTCMinutes(), utc.getUTCSeconds());
        }
    }

    // String that parses as a date
    if (typeof rawValue === 'string') {
        const parsedIsoDate = parseIsoGroupDate(rawValue);
        if (parsedIsoDate) return parsedIsoDate.date;
        const d = new Date(rawValue);
        if (!isNaN(d.getTime())) return d;
    }

    return null;
}

// ─── Data-provider level preprocessing ──────────

/**
 * Pre-process an entire row-data object for display.
 *
 * Walks every cell and converts Excel date serial values into their
 * formatted display strings based on the cell's own format pattern
 * (e.g. `dd-mmm` → "01-Jan").  If a cell has no pattern but its
 * columnDataType (from the optional map) says it's a date, a default
 * format is applied.
 *
 * **Call this in API routes before sending data to the frontend** so
 * that every downstream component automatically gets human-readable
 * dates instead of raw serial numbers like `46023`.
 *
 * The original cell structure is replaced with a plain string value
 * so that even naive `cell.v` unwrapping produces the right result.
 *
 * @param rowData          The raw row data object from the DB
 * @param columnDataTypes  Optional map of columnName → dataType
 *                         (used when a cell has no format pattern)
 */
export function preprocessRowDataForDisplay(
    rowData: Record<string, unknown>,
    columnDataTypes?: Record<string, string>,
): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const [key, cellData] of Object.entries(rowData)) {
        // Skip internal/meta keys
        if (key.startsWith('_')) {
            result[key] = cellData;
            continue;
        }

        // Only process cell objects that look like Univer cells
        if (cellData && typeof cellData === 'object' && !Array.isArray(cellData)) {
            const cell = cellData as Record<string, unknown>;
            const rawValue = cell.v;
            const pattern = (cell.s as any)?.n?.pattern as string | undefined;

            // Check if this is a date serial with a format pattern
            if (typeof rawValue === 'number' && isExcelDateSerial(rawValue)) {
                if (pattern && isDateFormatPattern(pattern)) {
                    // Has an explicit date format pattern → format using it
                    try {
                        const formatted = formatExcelDate(rawValue, excelPatternToDateFns(pattern));
                        // Replace the cell value with the formatted string
                        result[key] = { ...cell, v: formatted, t: 1 };
                        continue;
                    } catch { /* fall through to default formatting */ }
                }

                // No pattern, but column dataType says it's a date
                const colType = columnDataTypes?.[key];
                if (colType && isDateColumnType(colType)) {
                    try {
                        const formatted = formatExcelDate(rawValue, 'dd MMM yyyy');
                        result[key] = { ...cell, v: formatted, t: 1 };
                        continue;
                    } catch { /* fall through */ }
                }
            }
        }

        // Also handle bare numbers (not wrapped in cell objects)
        if (typeof cellData === 'number' && isExcelDateSerial(cellData)) {
            const colType = columnDataTypes?.[key];
            if (colType && isDateColumnType(colType)) {
                try {
                    result[key] = formatExcelDate(cellData, 'dd MMM yyyy');
                    continue;
                } catch { /* fall through */ }
            }
        }

        // Pass through unchanged
        result[key] = cellData;
    }

    return result;
}
