// Utility functions for UniverSheet

import type { UniverCellData } from './types';

function formatArrayCellValue(values: unknown[]): string {
    return values
        .map((item) => {
            if (item === null || item === undefined) return '';
            if (typeof item === 'string') return item.trim();
            if (typeof item === 'number' || typeof item === 'boolean') return String(item);

            if (typeof item === 'object') {
                const obj = item as Record<string, unknown>;
                if ('v' in obj && obj.v !== null && obj.v !== undefined) return String(obj.v).trim();
                if ('value' in obj && obj.value !== null && obj.value !== undefined) return String(obj.value).trim();
                if ('label' in obj && obj.label !== null && obj.label !== undefined) return String(obj.label).trim();
            }

            return String(item).trim();
        })
        .filter((item) => item !== '')
        .join(', ');
}

function coerceToDisplayValue(value: unknown): string | number | null {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return value;
    if (typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) return formatArrayCellValue(value);

    if (typeof value === 'object') {
        const obj = value as Record<string, unknown>;

        if ('v' in obj) {
            return coerceToDisplayValue(obj.v);
        }

        if ('value' in obj) {
            return coerceToDisplayValue(obj.value);
        }

        if ('label' in obj && obj.label !== null && obj.label !== undefined) {
            return String(obj.label);
        }

        if ('name' in obj && obj.name !== null && obj.name !== undefined) {
            return String(obj.name);
        }

        const entries = Object.values(obj);
        if (entries.length > 0) {
            return formatArrayCellValue(entries);
        }
    }

    return String(value);
}

/**
 * Normalize cell data to Univer format
 * If it's already a Univer cell object, return it as-is
 * If it's a primitive value, convert it to Univer format
 */
export function normalizeCellData(cellData: unknown): UniverCellData | null {
    if (cellData === null || cellData === undefined) {
        return null;
    }

    // Multi-select values can be stored as arrays in JSON.
    // Univer expects scalar cell values, so join arrays for display.
    if (Array.isArray(cellData)) {
        return {
            v: formatArrayCellValue(cellData),
            t: 1,
        };
    }

    const data = cellData as Record<string, unknown>;

    // If it's already a Univer cell object (has "a" property), return it as-is
    if (data.a && typeof data.a === 'object') {
        const nested = data.a as Record<string, unknown>;
        const nestedValue = coerceToDisplayValue(nested.v);
        const nestedType = nested.t;
        const shouldForceNestedTextType = typeof nestedValue === 'string' && nestedType === 2;

        if (nestedValue !== nested.v || shouldForceNestedTextType) {
            return {
                ...data,
                a: {
                    ...nested,
                    v: nestedValue,
                    ...(typeof nestedValue === 'string' ? { t: 1 } : {}),
                },
            } as UniverCellData;
        }
        return cellData as UniverCellData;
    }

    // If it's already in Univer format with direct v/s properties, return as-is
    if (data.v !== undefined || data.s !== undefined || data.p !== undefined) {
        const directValue = coerceToDisplayValue(data.v);
        const directType = data.t;
        const shouldForceTextType = typeof directValue === 'string' && directType === 2;

        if (directValue !== data.v || shouldForceTextType) {
            return {
                ...data,
                v: directValue,
                ...(typeof directValue === 'string' ? { t: 1 } : {}),
            } as UniverCellData;
        }
        return cellData as UniverCellData;
    }

    // If it's a primitive value, convert to Univer format
    if (typeof cellData !== 'object') {
        return {
            v: cellData as string | number
        };
    }

    // If it's an object but not a recognized Univer format, try to extract value
    // This handles legacy data that might have been stored incorrectly
    if (data.value !== undefined) {
        const value = coerceToDisplayValue(data.value);
        return {
            v: value as string | number | null,
            ...(typeof value === 'string' ? { t: 1 } : {}),
        };
    }

    // Unknown format, return empty
    return null;
}

/**
 * Clean duplicate header rows from table data
 * Removes the first row if it appears to be a duplicate of the header
 */
export function cleanDuplicateHeaderRows(tables: Array<{
    id: string;
    columns: Array<{ columnName: string; displayName: string | null }>;
    rows: Record<string, unknown>[];
}>) {
    tables.forEach(table => {
        if (table.rows.length > 0) {
            const firstRow = table.rows[0];
            let matchCount = 0;
            const columnsToCheck = table.columns.slice(0, 5);

            columnsToCheck.forEach(col => {
                const rawValue = firstRow[col.columnName];
                const val = rawValue && typeof rawValue === 'object'
                    ? ((rawValue as Record<string, unknown>).v
                        ?? (rawValue as Record<string, unknown>).value
                        ?? '')
                    : rawValue;
                const valStr = String(val || '').trim().toLowerCase();
                const colNameStr = String(col.columnName || '').trim().toLowerCase();
                const dispNameStr = String(col.displayName || '').trim().toLowerCase();

                if (valStr && (valStr === colNameStr || (dispNameStr && valStr === dispNameStr))) {
                    matchCount++;
                }
            });

            const requiredMatches = columnsToCheck.length === 1
                ? 1
                : Math.max(2, Math.ceil(columnsToCheck.length * 0.6));

            if (columnsToCheck.length > 0 && matchCount >= requiredMatches) {
                console.log(`🧹 Removing duplicate header row from table ${table.id}`);
                table.rows.shift(); // Remove the header row
            }
        }
    });
}

/**
 * Find a row by its visual index (_rowIndex property)
 * Falls back to array position + 1 for legacy data without _rowIndex
 */
export function findRowByVisualIndex(
    rows: Record<string, unknown>[],
    visualIndex: number
): Record<string, unknown> | undefined {
    return rows.find((r, arrayIdx) => {
        if (!r) return false;
        const storedIdx = (r as any)._rowIndex ?? (r as any).data?._rowIndex;
        if (typeof storedIdx === 'number') {
            return storedIdx === visualIndex;
        }
        // Legacy: no _rowIndex, use array position + 1 (row 0 is header, data starts at 1)
        return (arrayIdx + 1) === visualIndex;
    });
}

/**
 * Extract a human-readable filename from an attachment URL path.
 * e.g. "/api/file/uploads/team1/image/3e997b54-...-.png" → "3e997b54-...-.png"
 */
export function extractAttachmentFileName(url: string): string {
    if (!url || typeof url !== 'string') return 'Attachment';
    try {
        const parts = url.split('/').filter(Boolean);
        return decodeURIComponent(parts[parts.length - 1] || 'Attachment');
    } catch {
        return 'Attachment';
    }
}

/**
 * Check if a cell value looks like an attachment URL
 */
export function isAttachmentUrl(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    return trimmed.startsWith('/api/file/') ||
        trimmed.startsWith('/uploads/') ||
        trimmed.startsWith('uploads/');
}

const IMAGE_EXTENSIONS = [
    'png',
    'jpg',
    'jpeg',
    'gif',
    'webp',
    'bmp',
    'svg',
    'avif',
];

export function isImageUrl(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    if (!trimmed) return false;

    const lower = trimmed.toLowerCase();

    const looksLikePathOrUrl = lower.startsWith('http://')
        || lower.startsWith('https://')
        || lower.startsWith('/api/file/')
        || lower.startsWith('/uploads/')
        || lower.startsWith('uploads/');

    if (!looksLikePathOrUrl) return false;

    const withoutQuery = lower.split('#')[0]?.split('?')[0] ?? lower;
    return IMAGE_EXTENSIONS.some((ext) => withoutQuery.endsWith(`.${ext}`));
}
