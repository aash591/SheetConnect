import type { ColumnInfo } from './types';

const DATE_DATA_TYPES = new Set([
  'date',
  'datetime',
  'created_at',
  'updated_at',
  'createdat',
  'updatedat',
]);

const DIMENSION_DATA_TYPES = new Set([
  'text',
  'date',
  'datetime',
  'created_at',
  'updated_at',
  'createdat',
  'updatedat',
  'select',
  'multiselect',
]);

function normalizeDataType(dataType: string | null | undefined): string {
  return typeof dataType === 'string' ? dataType.trim().toLowerCase() : '';
}

export function isChartDateColumn(column?: Pick<ColumnInfo, 'dataType'> | null): boolean {
  return DATE_DATA_TYPES.has(normalizeDataType(column?.dataType));
}

export function isChartDimensionColumn(column?: Pick<ColumnInfo, 'dataType'> | null): boolean {
  return DIMENSION_DATA_TYPES.has(normalizeDataType(column?.dataType));
}
