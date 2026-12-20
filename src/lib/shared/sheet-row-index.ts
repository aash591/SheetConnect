// Used for database sorting only; it is never a real spreadsheet row.
export const UNPLACED_SHEET_ROW_INDEX = 2147483647;

export function isPlacedSheetRowIndex(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && value > 0
    && value < UNPLACED_SHEET_ROW_INDEX;
}
