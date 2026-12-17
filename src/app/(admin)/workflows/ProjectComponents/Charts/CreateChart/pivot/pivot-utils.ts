import type { PivotDataPoint, PivotMatrix } from '../types';

const EMPTY_LABEL = '(Empty/Invalid)';

export function normalizeLabel(value: string): string {
    if (!value || value.trim() === '') return EMPTY_LABEL;
    return value;
}

/**
 * Build a full PivotMatrix from either a pre-computed matrix (returned by the API)
 * or raw PivotDataPoint[] (legacy / fallback).
 *
 * Returns the existing matrix when it is already valid so callers do not
 * unnecessarily recompute.
 */
export function buildMatrixFromData(
    pivotData: PivotDataPoint[],
    pivotMatrix?: PivotMatrix | null,
): PivotMatrix {
    if (
        pivotMatrix
        && Array.isArray(pivotMatrix.rows)
        && Array.isArray(pivotMatrix.columns)
        && Array.isArray(pivotMatrix.values)
        && pivotMatrix.rows.length > 0
        && pivotMatrix.columns.length > 0
    ) {
        return pivotMatrix;
    }

    if (!pivotData.length) {
        return { rows: [], columns: [], values: [], valuePattern: pivotMatrix?.valuePattern };
    }

    const rowLabels = Array.from(new Set(pivotData.map((cell) => normalizeLabel(cell.rowLabel))));
    const columnLabels = Array.from(new Set(pivotData.map((cell) => normalizeLabel(cell.columnLabel))));

    const rows = rowLabels.length > 0 ? rowLabels : ['(No Rows)'];
    const columns = columnLabels.length > 0 ? columnLabels : ['Value'];

    const cellMap = new Map<string, number>();
    pivotData.forEach((cell) => {
        const rowLabel = normalizeLabel(cell.rowLabel);
        const columnLabel = normalizeLabel(cell.columnLabel);
        cellMap.set(`${rowLabel}::${columnLabel}`, Number(cell.value) || 0);
    });

    const values = rows.map((rowLabel) => columns.map((columnLabel) => {
        const key = `${rowLabel}::${columnLabel}`;
        return cellMap.get(key) ?? 0;
    }));

    return { rows, columns, values, valuePattern: pivotMatrix?.valuePattern };
}
