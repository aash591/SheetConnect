// Default styles and constants for UniverSheet

export const DEFAULT_HEADER_STYLE = {
    bl: 1, // Bold
    bg: { rgb: '#f3f4f6' }, // Light gray background
    ht: 2, // Horiz Align Center
    vt: 2, // Vert Align Center
};

export const INITIAL_SHEET_ROW_LOAD_LIMIT = 250;
export const BACKGROUND_SHEET_ROW_LOAD_LIMIT = 500;
export const WORKBOOK_ROW_BUFFER = 200;
export const ATTACHMENT_HYDRATION_BATCH_SIZE = 20;
export const WORKBOOK_HYDRATION_BATCH_SIZE = 75;
export const PASTE_PROCESSING_YIELD_INTERVAL = 75;
export const LARGE_PASTE_IMPORT_ROW_THRESHOLD = 300;
export const LARGE_PASTE_IMPORT_CELL_THRESHOLD = 5000;

// API timeout in milliseconds
export const API_TIMEOUT = 15000;

// Debounce delay for sheet rename (ms)
export const RENAME_DEBOUNCE_DELAY = 1000;

// Menu configuration is in menuConfig.ts
