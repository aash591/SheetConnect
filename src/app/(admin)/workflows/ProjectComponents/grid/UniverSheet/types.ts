// TypeScript interfaces for UniverSheet component

export interface SheetColumn {
    id: string;
    columnName: string;
    displayName: string | null;
    dataType: string;
    order: number | null;
    relationTableId?: string | null;
    relationColumnName?: string | null;
    isNullable?: boolean | null;
    data?: unknown | null;
}

export interface SheetTable {
    id: string;
    tableName: string;
    displayName: string;
    tabColor?: string | null;
    layout?: {
        columnWidths?: Record<number, number>; // Column index -> width in pixels
        rowHeights?: Record<number, number>; // Row index -> height in pixels
    } | null;
    columns: SheetColumn[];
    rows: Record<string, unknown>[];
    totalRows?: number;
    loadedRows?: number;
    hasExactTotalRows?: boolean;
    nextRowCursor?: number | null;
    hasMoreRows?: boolean;
}

export interface SheetData {
    projectId: string;
    tables: SheetTable[];
}

export interface UniverSheetProps {
    projectId: string;
    tableId?: string; // Optional: focus on specific table
}

// Cell data interfaces for Univer
export interface UniverCellStyle {
    bl?: number; // Bold (0 or 1)
    it?: number; // Italic (0 or 1)
    fs?: number; // Font size
    ff?: string; // Font family
    fc?: string; // Font color
    bg?: { rgb: string }; // Background color
    bd?: {
        t?: { s: number; cl?: { rgb: string } }; // Top border
        b?: { s: number; cl?: { rgb: string } }; // Bottom border
        l?: { s: number; cl?: { rgb: string } }; // Left border
        r?: { s: number; cl?: { rgb: string } }; // Right border
    };
    ht?: number; // Horizontal alignment (1=left, 2=center, 3=right)
    vt?: number; // Vertical alignment (1=top, 2=center, 3=bottom)
    tb?: number; // Text behavior (1=overflow, 2=truncate, 3=wrap)
}

export interface UniverCellData {
    v?: string | number | null; // Cell value
    s?: UniverCellStyle | string; // Style object or style ID
    t?: number; // Cell type (1=string, 2=number, 3=boolean, 4=force text)
    p?: unknown; // Rich text
    f?: string; // Formula
    si?: string; // Formula ID
    custom?: Record<string, unknown>; // Custom metadata
}
