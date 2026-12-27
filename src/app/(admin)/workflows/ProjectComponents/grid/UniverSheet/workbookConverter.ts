// Workbook data conversion utility for UniverSheet

import type { SheetData, SheetColumn, UniverCellData } from './types';
import {
    DEFAULT_HEADER_STYLE,
    WORKBOOK_ROW_BUFFER,
} from './constants';
import { normalizeCellData } from './utils';
import { isPlacedSheetRowIndex } from '@/lib/shared/sheet-row-index';

interface WorkbookSheet {
    id: string;
    name: string;
    tabColor?: string;
    rowCount: number;
    columnCount: number;
    defaultRowHeight: number;
    freeze: {
        xSplit: number;
        ySplit: number;
        startRow: number;
        startColumn: number;
    };
    cellData: Record<number, Record<number, unknown>>;
    columnData: Record<number, { w: number }>;
    rowData: Record<number, { h: number }>;
}

interface UniverWorkbook {
    id: string;
    name: string;
    locale: string;
    sheetOrder: string[];
    sheets: Record<string, WorkbookSheet>;
    resources: unknown[];
}

/**
 * Convert SheetData from database to Univer Workbook format
 */
export function convertToWorkbook(data: SheetData, projectId: string, resources: unknown[] = []): UniverWorkbook {
    const sheets: Record<string, WorkbookSheet> = {};

    data.tables.forEach((table, tableIndex) => {
        const sheetId = table.id;
        const sheetName = table.displayName || `Sheet${tableIndex + 1}`;

        // Build cell data
        const cellData: Record<number, Record<number, unknown>> = {};

        // Row 0: Real Header Row
        cellData[0] = {};
        table.columns.forEach((col, colIndex) => {
            cellData[0][colIndex] = buildHeaderCell(col);
        });

        // Data rows
        let maxRowIndex = 0; // Track the maximum row index
        const storedRowIndex = (row: Record<string, unknown>) => row._rowIndex ?? (row.data as Record<string, unknown> | undefined)?._rowIndex;
        const occupiedRows = new Set(table.rows.map(storedRowIndex).filter(isPlacedSheetRowIndex));
        const assignedRows = new Set<number>();
        let nextFreeRow = 1;
        table.rows.forEach((row) => {
            // Determine the visual position of the row
            // Use stored _rowIndex if available, otherwise fallback to sequential packing (rowIndex + 1)
            const storedIndex = storedRowIndex(row);
            while (occupiedRows.has(nextFreeRow)) nextFreeRow++;
            const dataRowIndex = isPlacedSheetRowIndex(storedIndex) && !assignedRows.has(storedIndex) ? storedIndex : nextFreeRow;
            occupiedRows.add(dataRowIndex);
            assignedRows.add(dataRowIndex);
            
            // Update maxRowIndex to ensure we include all rows
            maxRowIndex = Math.max(maxRowIndex, dataRowIndex);

            cellData[dataRowIndex] = {};

            table.columns.forEach((col, colIndex) => {
                const rawValue = row[col.columnName];
                const normalizedCell = normalizeCellData(rawValue);

                // Merge with custom metadata for row updates
                cellData[dataRowIndex][colIndex] = {
                    ...(normalizedCell || {}),
                    custom: {
                        rowId: (row as any).id,
                        columnName: col.columnName,
                        tableId: table.id
                    }
                };
            });
        });

        // Size the sheet using the known total row count when available so
        // background-hydrated pages can be appended without rebuilding.
        const totalRowHint = typeof table.totalRows === 'number' && table.totalRows > 0
            ? table.totalRows
            : maxRowIndex;
        const calculatedRowCount = Math.max(
            totalRowHint + 1 + WORKBOOK_ROW_BUFFER,
            maxRowIndex + 1 + WORKBOOK_ROW_BUFFER,
            WORKBOOK_ROW_BUFFER
        );

        // Load saved layout (column widths and row heights)
        const savedLayout = table.layout || {};
        const savedColumnWidths = savedLayout.columnWidths || {};
        const savedRowHeights = savedLayout.rowHeights || {};

        const sheetData: WorkbookSheet = {
            id: sheetId,
            name: sheetName,
            rowCount: calculatedRowCount,
            columnCount: Math.max(table.columns.length + 10, 26),
            defaultRowHeight: 35,
            freeze: {
                xSplit: 0,
                ySplit: 1,
                startRow: 1,
                startColumn: 0,
            },
            cellData,
            columnData: buildColumnData(table.columns.length, savedColumnWidths),
            rowData: buildRowData(savedRowHeights)
        };

        // Add tabColor if defined
        if (table.tabColor) {
            sheetData.tabColor = table.tabColor;
        }

        sheets[sheetId] = sheetData;
    });

    return {
        id: `workbook-${projectId}`,
        name: 'Project Workbook',
        locale: 'en-US',
        sheetOrder: data.tables.map(t => t.id),
        sheets,
        resources,
    };
}

/**
 * Build header cell data from column definition
 */
function buildHeaderCell(col: SheetColumn): UniverCellData {
    const headerCellData = col.data as Record<string, unknown> | null;

    if (headerCellData && typeof headerCellData === 'object') {
        // Check if it's in new format with univerCell and config
        if ('univerCell' in headerCellData && headerCellData.univerCell) {
            const univerCell = headerCellData.univerCell as Record<string, unknown>;
            
            // Check if it's in Univer format with "a" property
            if (univerCell.a && typeof univerCell.a === 'object') {
                return {
                    ...univerCell,
                    a: {
                        ...(univerCell.a as Record<string, unknown>),
                        v: col.displayName || col.columnName,
                    }
                } as UniverCellData;
            } else if (univerCell.v !== undefined || univerCell.s !== undefined) {
                // Direct format
                return {
                    ...univerCell,
                    v: col.displayName || col.columnName,
                } as UniverCellData;
            }
        }
        
        // Legacy format: Check if it's in Univer format with "a" property
        if (headerCellData.a && typeof headerCellData.a === 'object') {
            return {
                ...headerCellData,
                a: {
                    ...(headerCellData.a as Record<string, unknown>),
                    v: col.displayName || col.columnName,
                }
            } as UniverCellData;
        } else if (headerCellData.v !== undefined || headerCellData.s !== undefined) {
            // Direct format
            return {
                ...headerCellData,
                v: col.displayName || col.columnName,
            } as UniverCellData;
        }
    }

    // No saved data or unknown format, use defaults
    return {
        v: col.displayName || col.columnName,
        s: DEFAULT_HEADER_STYLE
    };
}

/**
 * Build column width configuration
 * Uses saved widths if available, otherwise defaults
 */
function buildColumnData(
    columnCount: number,
    savedWidths: Record<number, number> = {}
): Record<number, { w: number }> {
    const columnData: Record<number, { w: number }> = {};

    for (let i = 0; i < columnCount; i++) {
        columnData[i] = { w: savedWidths[i] || 150 }; // Use saved width or default
    }

    return columnData;
}

/**
 * Build row height configuration
 * Uses saved heights if available, otherwise defaults
 */
function buildRowData(savedHeights: Record<number, number> = {}): Record<number, { h: number }> {
    const rowData: Record<number, { h: number }> = {
        0: { h: savedHeights[0] || 40 } // Header Height
    };

    // Add saved row heights for data rows
    Object.entries(savedHeights).forEach(([rowIndexStr, height]) => {
        const rowIndex = parseInt(rowIndexStr);
        if (!isNaN(rowIndex) && rowIndex > 0) {
            rowData[rowIndex] = { h: height };
        }
    });

    return rowData;
}
