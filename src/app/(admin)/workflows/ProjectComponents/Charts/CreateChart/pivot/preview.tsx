'use client';

import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Pencil, Table2, Sparkles, ListFilter, ChevronDown } from 'lucide-react';
import type {
  PivotChartType,
  PivotColorScale,
  PivotDataPoint,
  PivotLabelRotation,
  PivotMatrix,
} from '../types';
import { cn } from '@/lib/utils';
import { formatCellDisplayValue } from '@/lib/utils/cell-value';
import { buildMatrixFromData } from './pivot-utils';
import { PreviewShell, PreviewHeaderIcon, PreviewHeaderBadge } from '../PreviewShell';

interface PivotChartPreviewProps {
  pivotData: PivotDataPoint[];
  pivotMatrix?: PivotMatrix | null;
  loadingPreview: boolean;
  chartName: string;
  pivotChartType: PivotChartType;
  pivotColorScale: PivotColorScale;
  pivotColorMin: string;
  pivotColorMid: string;
  pivotColorMax: string;
  pivotShowCellValues: boolean;
  pivotShowLegend: boolean;
  pivotLabelRotation: PivotLabelRotation;
  pivotColumnTitles?: Record<string, string>;
  onColumnTitleChange?: (titles: Record<string, string>) => void;
  pivotFilters?: { columns?: string[]; rows?: string[] };
  onFiltersChange?: (filters: { columns?: string[]; rows?: string[] }) => void;
  headerContent?: React.ReactNode;
  flatShell?: boolean;
  className?: string;
}

interface PivotRenderOptions {
  pivotChartType: PivotChartType;
  pivotColorScale: PivotColorScale;
  pivotColorMin: string;
  pivotColorMid: string;
  pivotColorMax: string;
  pivotShowCellValues: boolean;
  pivotShowLegend: boolean;
  pivotLabelRotation: PivotLabelRotation;
  pivotColumnTitles?: Record<string, string>;
  onColumnTitleChange?: (titles: Record<string, string>) => void;
  pivotFilters?: { columns?: string[]; rows?: string[] };
  onFiltersChange?: (filters: { columns?: string[]; rows?: string[] }) => void;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface PivotTotals {
  rowTotals: number[];
  columnTotals: number[];
  grandTotal: number;
  showGrandTotalColumn: boolean;
}

const ROWS_HEADER_KEY = '__rows_header__';
const GRAND_TOTAL_LABEL_KEY = '__grand_total__';
const ROW_GRAND_TOTAL_FILTER_KEY = '__row_grand_total_filter__';
const COLUMN_GRAND_TOTAL_FILTER_KEY = '__column_grand_total_filter__';
const ROW_GRAND_TOTAL_HIDDEN_KEY = '__row_grand_total_hidden__';
const COLUMN_GRAND_TOTAL_HIDDEN_KEY = '__column_grand_total_hidden__';

function roundToTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatValue(value: number, valuePattern?: string): string {
  if (valuePattern) {
    const formatted = formatCellDisplayValue({
      v: value,
      s: { n: { pattern: valuePattern } },
    });
    if (formatted !== '') return formatted;
  }
  if (!Number.isFinite(value)) return '0';
  if (Number.isInteger(value)) return value.toLocaleString();
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

// normalizeLabel is imported from ./pivot-utils

function computePivotTotals(matrix: PivotMatrix): PivotTotals {
  const rowTotals = matrix.values.map((rowValues) =>
    roundToTwo(rowValues.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0))
  );

  const columnTotals = matrix.columns.map((_, columnIndex) =>
    roundToTwo(
      matrix.values.reduce((sum, rowValues) => sum + (Number.isFinite(rowValues[columnIndex]) ? rowValues[columnIndex] : 0), 0)
    )
  );

  return {
    rowTotals,
    columnTotals,
    grandTotal: roundToTwo(rowTotals.reduce((sum, value) => sum + value, 0)),
    showGrandTotalColumn: matrix.columns.length > 1,
  };
}

function normalizeHex(value: string, fallback: string): string {
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
  }
  return fallback;
}

function hexToRgb(hex: string): Rgb {
  const safeHex = normalizeHex(hex, '#000000').slice(1);
  return {
    r: parseInt(safeHex.slice(0, 2), 16),
    g: parseInt(safeHex.slice(2, 4), 16),
    b: parseInt(safeHex.slice(4, 6), 16),
  };
}

function rgbToHex(rgb: Rgb): string {
  const toHex = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`.toUpperCase();
}

function mixColors(startHex: string, endHex: string, t: number): string {
  const start = hexToRgb(startHex);
  const end = hexToRgb(endHex);
  const clampedT = Math.max(0, Math.min(1, t));
  return rgbToHex({
    r: start.r + (end.r - start.r) * clampedT,
    g: start.g + (end.g - start.g) * clampedT,
    b: start.b + (end.b - start.b) * clampedT,
  });
}

function getHeatmapColor(
  value: number,
  min: number,
  max: number,
  colorScale: PivotColorScale,
  colorMin: string,
  colorMid: string,
  colorMax: string
): string {
  if (!Number.isFinite(value)) return '#F8FAFC';
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return colorMax;

  const normalized = (value - min) / (max - min);
  if (colorScale === 'diverging') {
    if (normalized <= 0.5) {
      return mixColors(colorMin, colorMid, normalized / 0.5);
    }
    return mixColors(colorMid, colorMax, (normalized - 0.5) / 0.5);
  }

  return mixColors(colorMin, colorMax, normalized);
}

// buildMatrixFromData is imported from ./pivot-utils

function pivotValueRange(matrix: PivotMatrix): { min: number; max: number } {
  const flattened = matrix.values.flat().filter((value) => Number.isFinite(value));
  if (flattened.length === 0) return { min: 0, max: 0 };
  return {
    min: Math.min(...flattened),
    max: Math.max(...flattened),
  };
}

function FilterDropdown({
  label,
  allValues,
  selectedValues,
  onSelectionChange,
  onSave,
  getDisplayLabel,
}: {
  label: string;
  allValues: string[];
  selectedValues: string[];
  onSelectionChange: (values: string[]) => void;
  onSave?: () => void;
  getDisplayLabel?: (value: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const allSelected = selectedValues.length === allValues.length;
  const isFiltered = selectedValues.length < allValues.length;

  return (
    <div ref={ref} className="relative inline-flex">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
        className={cn(
          'inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors',
          isFiltered
            ? 'bg-primary/5 text-primary border-primary/20'
            : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300'
        )}
      >
        <ListFilter className="w-3 h-3" />
        {label}
        <span className="tabular-nums">({selectedValues.length}/{allValues.length})</span>
        <ChevronDown className={cn('w-3 h-3 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute top-full left-0 mt-1 z-50 bg-card rounded-lg border border-slate-200 shadow-xl w-[200px]">
          <div className="px-2 py-1.5 border-b border-slate-100">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() => onSelectionChange(allSelected ? [] : [...allValues])}
                className="w-3.5 h-3.5 rounded border-slate-300 text-primary focus:ring-primary/30 focus:ring-offset-0"
              />
              Select All
            </label>
          </div>

          <div className="max-h-[180px] overflow-y-auto py-1">
            {allValues.map(value => (
              <label
                key={value}
                className="flex items-center gap-2 px-2 py-1 cursor-pointer text-xs text-slate-700 hover:bg-slate-50 rounded mx-1"
              >
                <input
                  type="checkbox"
                  checked={selectedValues.includes(value)}
                  onChange={() => {
                    if (selectedValues.includes(value)) {
                      onSelectionChange(selectedValues.filter(v => v !== value));
                    } else {
                      onSelectionChange([...selectedValues, value]);
                    }
                  }}
                  className="w-3.5 h-3.5 rounded border-slate-300 text-primary focus:ring-primary/30 focus:ring-offset-0"
                />
                {getDisplayLabel ? getDisplayLabel(value) : value}
              </label>
            ))}
          </div>

          {onSave && (
            <div className="px-2 py-1.5 border-t border-slate-100 flex items-center gap-2">
              <button
                type="button"
                onClick={() => { onSave(); setOpen(false); }}
                className="flex-1 px-2 py-1 text-[11px] font-semibold rounded bg-primary text-primary-foreground hover:bg-primary-hover transition-colors"
              >
                Save Filter
              </button>
              <button
                type="button"
                onClick={() => onSelectionChange([...allValues])}
                className="px-2 py-1 text-[11px] font-semibold rounded border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
              >
                Reset
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EditableColumnHeader({
  originalLabel,
  displayLabel,
  onSave,
  className,
  rotationStyle,
}: {
  originalLabel: string;
  displayLabel: string;
  onSave?: (originalLabel: string, newTitle: string) => void;
  className?: string;
  rotationStyle?: React.CSSProperties;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(displayLabel);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  // Sync draft if display label changes externally
  useEffect(() => {
    setDraft(displayLabel);
  }, [displayLabel]);

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (onSave) {
      onSave(originalLabel, trimmed === originalLabel ? '' : trimmed);
    }
  };

  const cancel = () => {
    setEditing(false);
    setDraft(displayLabel);
  };

  return (
    <div
      ref={containerRef}
      className={cn('group/header relative inline-flex items-center gap-1 py-0.5 rounded cursor-pointer hover:bg-slate-50', className)}
      style={rotationStyle}
      onClick={() => !editing && onSave && setEditing(true)}
    >
      {/* Ghost Content: Always rendered to preserve layout dimensions */}
      <div className={cn('inline-flex items-center gap-1', editing ? 'invisible' : '')}>
        <span className="truncate">{displayLabel || ' '}</span>
        {onSave && (
          <Pencil className="w-3 h-3 text-slate-400" />
        )}
      </div>

      {/* Input Overlay: Absolute positioned to match ghost size exactly */}
      {editing && (
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') cancel();
          }}
          className="absolute inset-0 w-full h-full text-xs font-semibold text-slate-700 bg-card border border-primary rounded shadow-sm focus:outline-none px-1"
        />
      )}
    </div>
  );
}

function PivotTableView({
  matrix,
  showCellValues,
  showGrandTotalRow,
  showGrandTotalColumn,
  columnTitles,
  onColumnTitleChange,
}: {
  matrix: PivotMatrix;
  showCellValues: boolean;
  showGrandTotalRow: boolean;
  showGrandTotalColumn: boolean;
  columnTitles?: Record<string, string>;
  onColumnTitleChange?: (titles: Record<string, string>) => void;
}) {
  const getTitle = (col: string) => columnTitles?.[col] || col;
  const rowsHeaderTitle = getTitle(ROWS_HEADER_KEY) === ROWS_HEADER_KEY ? 'Rows' : getTitle(ROWS_HEADER_KEY);
  const grandTotalTitle = getTitle(GRAND_TOTAL_LABEL_KEY) === GRAND_TOTAL_LABEL_KEY ? 'Grand Total' : getTitle(GRAND_TOTAL_LABEL_KEY);

  const handleSave = onColumnTitleChange ? (originalLabel: string, newTitle: string) => {
    const next = { ...columnTitles };
    if (newTitle) {
      next[originalLabel] = newTitle;
    } else {
      delete next[originalLabel];
    }
    onColumnTitleChange(next);
  } : undefined;
  const { rowTotals, columnTotals, grandTotal, showGrandTotalColumn: canShowGrandTotalColumn } = useMemo(() => computePivotTotals(matrix), [matrix]);
  const renderGrandTotalColumn = showGrandTotalColumn && canShowGrandTotalColumn;

  return (
    <div className="relative isolate rounded-xl border border-slate-200 bg-card overflow-auto max-h-[550px] overscroll-y-contain">
      <table className="relative w-full text-xs border-separate border-spacing-0">
        <thead className="sticky top-0 z-30 bg-slate-50">
          <tr>
            <th className="sticky top-0 left-0 z-50 bg-slate-50 border-b border-r border-slate-200 px-3 py-2 text-left font-semibold text-slate-600 min-w-[180px]">
              <EditableColumnHeader
                originalLabel={ROWS_HEADER_KEY}
                displayLabel={rowsHeaderTitle}
                onSave={handleSave}
                className="flex w-full justify-start"
              />
            </th>
            {matrix.columns.map((columnLabel) => (
              <th
                key={columnLabel}
                className="sticky top-0 z-40 bg-slate-50 border-b border-slate-200 px-3 py-2 text-right font-semibold text-slate-600 whitespace-nowrap min-w-[110px]"
              >
                <EditableColumnHeader
                  originalLabel={columnLabel}
                  displayLabel={getTitle(columnLabel)}
                  onSave={handleSave}
                  className="flex w-full justify-end"
                />
              </th>
            ))}
            {renderGrandTotalColumn && (
              <th className="sticky top-0 z-40 bg-slate-100/70 border-b border-slate-200 px-3 py-2 text-right font-semibold text-slate-700 whitespace-nowrap min-w-[110px]">
                <EditableColumnHeader
                  originalLabel={GRAND_TOTAL_LABEL_KEY}
                  displayLabel={grandTotalTitle}
                  onSave={handleSave}
                  className="flex w-full justify-end"
                />
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {matrix.rows.map((rowLabel, rowIndex) => (
            <tr key={rowLabel} className="odd:bg-card even:bg-slate-50/40">
              <th className="sticky left-0 z-20 bg-inherit border-b border-r border-slate-100 px-3 py-2 text-left font-medium text-slate-700">
                {rowLabel}
              </th>
              {matrix.columns.map((columnLabel, columnIndex) => (
                <td key={`${rowLabel}-${columnLabel}`} className="border-b border-slate-100 px-3 py-2 text-right tabular-nums text-slate-800">
                  {showCellValues ? formatValue(matrix.values[rowIndex][columnIndex] ?? 0, matrix.valuePattern) : '-'}
                </td>
              ))}
              {renderGrandTotalColumn && (
                <td className="border-b border-slate-100 px-3 py-2 text-right tabular-nums font-semibold text-slate-900 bg-slate-100/70">
                  {showCellValues ? formatValue(rowTotals[rowIndex] ?? 0, matrix.valuePattern) : '-'}
                </td>
              )}
            </tr>
          ))}
          {showGrandTotalRow && (
            <tr className="bg-slate-100/90">
              <th className="sticky bottom-0 left-0 z-40 bg-slate-100/90 border-b border-r border-slate-200 px-3 py-2 text-left font-semibold text-slate-800">
                <EditableColumnHeader
                  originalLabel={GRAND_TOTAL_LABEL_KEY}
                  displayLabel={grandTotalTitle}
                  onSave={handleSave}
                  className="flex w-full justify-start"
                />
              </th>
              {matrix.columns.map((columnLabel, columnIndex) => (
                <td key={`grand-total-${columnLabel}`} className="sticky bottom-0 z-30 bg-slate-100/90 border-b border-slate-200 px-3 py-2 text-right tabular-nums font-semibold text-slate-900">
                  {showCellValues ? formatValue(columnTotals[columnIndex] ?? 0, matrix.valuePattern) : '-'}
                </td>
              ))}
              {renderGrandTotalColumn && (
                <td className="sticky bottom-0 z-30 bg-slate-100/90 border-b border-slate-200 px-3 py-2 text-right tabular-nums font-bold text-slate-900">
                  {showCellValues ? formatValue(grandTotal, matrix.valuePattern) : '-'}
                </td>
              )}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function PivotHeatmapView({
  matrix,
  colorScale,
  colorMin,
  colorMid,
  colorMax,
  showCellValues,
  showLegend,
  showGrandTotalRow,
  showGrandTotalColumn,
  labelRotation,
  columnTitles,
  onColumnTitleChange,
}: {
  matrix: PivotMatrix;
  colorScale: PivotColorScale;
  colorMin: string;
  colorMid: string;
  colorMax: string;
  showCellValues: boolean;
  showLegend: boolean;
  showGrandTotalRow: boolean;
  showGrandTotalColumn: boolean;
  labelRotation: PivotLabelRotation;
  columnTitles?: Record<string, string>;
  onColumnTitleChange?: (titles: Record<string, string>) => void;
}) {
  const getTitle = (col: string) => columnTitles?.[col] || col;
  const rowsHeaderTitle = getTitle(ROWS_HEADER_KEY) === ROWS_HEADER_KEY ? 'Rows' : getTitle(ROWS_HEADER_KEY);
  const grandTotalTitle = getTitle(GRAND_TOTAL_LABEL_KEY) === GRAND_TOTAL_LABEL_KEY ? 'Grand Total' : getTitle(GRAND_TOTAL_LABEL_KEY);

  const handleSave = onColumnTitleChange ? (originalLabel: string, newTitle: string) => {
    const next = { ...columnTitles };
    if (newTitle) {
      next[originalLabel] = newTitle;
    } else {
      delete next[originalLabel];
    }
    onColumnTitleChange(next);
  } : undefined;

  const { min, max } = pivotValueRange(matrix);
  const { rowTotals, columnTotals, grandTotal, showGrandTotalColumn: canShowGrandTotalColumn } = useMemo(() => computePivotTotals(matrix), [matrix]);
  const renderGrandTotalColumn = showGrandTotalColumn && canShowGrandTotalColumn;
  const safeMinColor = normalizeHex(colorMin, '#EFF6FF');
  const safeMidColor = normalizeHex(colorMid, '#FFFFFF');
  const safeMaxColor = normalizeHex(colorMax, '#0EA5E9');
  const headerHeightClass = labelRotation === 0 ? 'h-10' : labelRotation === -45 ? 'h-20' : 'h-28';
  const legendGradient = colorScale === 'diverging'
    ? `linear-gradient(to right, ${safeMinColor}, ${safeMidColor}, ${safeMaxColor})`
    : `linear-gradient(to right, ${safeMinColor}, ${safeMaxColor})`;

  return (
    <div className="space-y-3">
      <div className="relative isolate rounded-xl border border-slate-200 bg-card overflow-auto max-h-[550px] overscroll-y-contain">
        <table className="relative w-full text-xs border-separate border-spacing-0">
          <thead className="sticky top-0 z-30 bg-slate-50">
            <tr>
              <th className={cn('sticky top-0 left-0 z-50 bg-slate-50 border-b border-r border-slate-200 px-3 py-2 text-left font-semibold text-slate-600 min-w-[180px]', headerHeightClass)}>
                <EditableColumnHeader
                  originalLabel={ROWS_HEADER_KEY}
                  displayLabel={rowsHeaderTitle}
                  onSave={handleSave}
                  className="flex w-full justify-start"
                />
              </th>
              {matrix.columns.map((columnLabel) => (
                <th
                  key={columnLabel}
                  className={cn('sticky top-0 z-40 bg-slate-50 border-b border-slate-200 px-2 text-center font-semibold text-slate-600 whitespace-nowrap min-w-[95px]', headerHeightClass)}
                >
                  <EditableColumnHeader
                    originalLabel={columnLabel}
                    displayLabel={getTitle(columnLabel)}
                    onSave={handleSave}
                    rotationStyle={{ transform: `rotate(${labelRotation}deg)` }}
                    className={
                      labelRotation === -45 ? 'origin-bottom-left' : labelRotation === -90 ? 'origin-bottom-left' : ''
                    }
                  />
                </th>
              ))}
              {renderGrandTotalColumn && (
                <th className={cn('sticky top-0 z-40 bg-slate-100/70 border-b border-slate-200 px-2 text-center font-semibold text-slate-700 whitespace-nowrap min-w-[95px]', headerHeightClass)}>
                  <EditableColumnHeader
                    originalLabel={GRAND_TOTAL_LABEL_KEY}
                    displayLabel={grandTotalTitle}
                    onSave={handleSave}
                    className="flex w-full justify-center"
                  />
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((rowLabel, rowIndex) => (
              <tr key={rowLabel}>
                <th className="sticky left-0 z-20 bg-card border-b border-r border-slate-100 px-3 py-2 text-left font-medium text-slate-700">
                  {rowLabel}
                </th>
                {matrix.columns.map((columnLabel, columnIndex) => {
                  const value = matrix.values[rowIndex][columnIndex] ?? 0;
                  const backgroundColor = getHeatmapColor(value, min, max, colorScale, safeMinColor, safeMidColor, safeMaxColor);
                  return (
                    <td
                      key={`${rowLabel}-${columnLabel}`}
                      className="border-b border-slate-100 px-2 py-2 text-center tabular-nums font-medium text-slate-800"
                      style={{ backgroundColor }}
                    >
                      {showCellValues ? formatValue(value, matrix.valuePattern) : ''}
                    </td>
                  );
                })}
                {renderGrandTotalColumn && (
                  <td className="border-b border-slate-100 px-2 py-2 text-center tabular-nums font-semibold text-slate-900 bg-slate-100/70">
                    {showCellValues ? formatValue(rowTotals[rowIndex] ?? 0, matrix.valuePattern) : ''}
                  </td>
                )}
              </tr>
            ))}
            {showGrandTotalRow && (
              <tr className="bg-slate-100/90">
                <th className="sticky bottom-0 left-0 z-40 bg-slate-100/90 border-b border-r border-slate-200 px-3 py-2 text-left font-semibold text-slate-800">
                  <EditableColumnHeader
                    originalLabel={GRAND_TOTAL_LABEL_KEY}
                    displayLabel={grandTotalTitle}
                    onSave={handleSave}
                    className="flex w-full justify-start"
                  />
                </th>
                {matrix.columns.map((columnLabel, columnIndex) => (
                  <td key={`grand-total-${columnLabel}`} className="sticky bottom-0 z-30 bg-slate-100/90 border-b border-slate-200 px-2 py-2 text-center tabular-nums font-semibold text-slate-900">
                    {showCellValues ? formatValue(columnTotals[columnIndex] ?? 0, matrix.valuePattern) : ''}
                  </td>
                ))}
                {renderGrandTotalColumn && (
                  <td className="sticky bottom-0 z-30 bg-slate-100/90 border-b border-slate-200 px-2 py-2 text-center tabular-nums font-bold text-slate-900">
                    {showCellValues ? formatValue(grandTotal, matrix.valuePattern) : ''}
                  </td>
                )}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {showLegend && (
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 mb-1">
            <span>Low {formatValue(min, matrix.valuePattern)}</span>
            <span>High {formatValue(max, matrix.valuePattern)}</span>
          </div>
          <div className="h-2.5 rounded-full border border-slate-200" style={{ background: legendGradient }} />
        </div>
      )}
    </div>
  );
}

function PivotBody({
  pivotData,
  pivotMatrix,
  options,
}: {
  pivotData: PivotDataPoint[];
  pivotMatrix?: PivotMatrix | null;
  options: PivotRenderOptions;
}) {
  const matrix = buildMatrixFromData(pivotData, pivotMatrix);

  // --- Filter state ---
  const colsKey = matrix.columns.join('\x00');
  const rowsKey = matrix.rows.join('\x00');
  const canShowGrandTotalColumn = matrix.columns.length > 1;
  const rowFilterValues = useMemo(
    () => [...matrix.rows, ROW_GRAND_TOTAL_FILTER_KEY],
    [matrix.rows]
  );
  const columnFilterValues = useMemo(
    () => canShowGrandTotalColumn
      ? [...matrix.columns, COLUMN_GRAND_TOTAL_FILTER_KEY]
      : [...matrix.columns],
    [matrix.columns, canShowGrandTotalColumn]
  );
  const hasSavedRowsFilter = Boolean(options.pivotFilters?.rows?.length);
  const hasSavedColumnsFilter = Boolean(options.pivotFilters?.columns?.length);

  const [selectedColumns, setSelectedColumns] = useState<string[]>(() => {
    const saved = options.pivotFilters?.columns ?? [];
    if (saved.length === 0) return [...columnFilterValues];

    const selectedRealColumns = saved.filter((value) => matrix.columns.includes(value));
    const isGrandTotalHidden = saved.includes(COLUMN_GRAND_TOTAL_HIDDEN_KEY);
    const hasExplicitGrandTotal = saved.includes(COLUMN_GRAND_TOTAL_FILTER_KEY);
    const shouldShowGrandTotal = canShowGrandTotalColumn && (isGrandTotalHidden ? false : (hasExplicitGrandTotal ? true : true));

    return [
      ...selectedRealColumns,
      ...(shouldShowGrandTotal ? [COLUMN_GRAND_TOTAL_FILTER_KEY] : []),
    ];
  });
  const [selectedRows, setSelectedRows] = useState<string[]>(() => {
    const saved = options.pivotFilters?.rows ?? [];
    if (saved.length === 0) return [...rowFilterValues];

    const selectedRealRows = saved.filter((value) => matrix.rows.includes(value));
    const isGrandTotalHidden = saved.includes(ROW_GRAND_TOTAL_HIDDEN_KEY);
    const hasExplicitGrandTotal = saved.includes(ROW_GRAND_TOTAL_FILTER_KEY);
    const shouldShowGrandTotal = isGrandTotalHidden ? false : (hasExplicitGrandTotal ? true : true);

    return [
      ...selectedRealRows,
      ...(shouldShowGrandTotal ? [ROW_GRAND_TOTAL_FILTER_KEY] : []),
    ];
  });

  // Sync when matrix columns/rows change (e.g. user changes config)
  useEffect(() => {
    setSelectedColumns((prev) => {
      const valid = prev.filter((value) => matrix.columns.includes(value));
      const includeGrandTotal = canShowGrandTotalColumn && prev.includes(COLUMN_GRAND_TOTAL_FILTER_KEY);
      if (hasSavedColumnsFilter) {
        return [
          ...valid,
          ...(includeGrandTotal ? [COLUMN_GRAND_TOTAL_FILTER_KEY] : []),
        ];
      }

      const newCols = matrix.columns.filter((value) => !valid.includes(value));
      return [
        ...valid,
        ...newCols,
        ...(includeGrandTotal ? [COLUMN_GRAND_TOTAL_FILTER_KEY] : []),
      ];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colsKey, canShowGrandTotalColumn, hasSavedColumnsFilter]);

  useEffect(() => {
    setSelectedRows((prev) => {
      const valid = prev.filter((value) => matrix.rows.includes(value));
      const includeGrandTotal = prev.includes(ROW_GRAND_TOTAL_FILTER_KEY);
      if (hasSavedRowsFilter) {
        return [
          ...valid,
          ...(includeGrandTotal ? [ROW_GRAND_TOTAL_FILTER_KEY] : []),
        ];
      }

      const newRows = matrix.rows.filter((value) => !valid.includes(value));
      return [
        ...valid,
        ...newRows,
        ...(includeGrandTotal ? [ROW_GRAND_TOTAL_FILTER_KEY] : []),
      ];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowsKey, hasSavedRowsFilter]);

  const showGrandTotalRow = selectedRows.includes(ROW_GRAND_TOTAL_FILTER_KEY);
  const showGrandTotalColumn = canShowGrandTotalColumn && selectedColumns.includes(COLUMN_GRAND_TOTAL_FILTER_KEY);

  // Filtered matrix
  const filteredMatrix = useMemo(() => {
    const visibleColIndices = matrix.columns
      .map((c, i) => selectedColumns.includes(c) ? i : -1)
      .filter(i => i >= 0);
    const visibleRowIndices = matrix.rows
      .map((r, i) => selectedRows.includes(r) ? i : -1)
      .filter(i => i >= 0);

    return {
      columns: visibleColIndices.map(i => matrix.columns[i]),
      rows: visibleRowIndices.map(i => matrix.rows[i]),
      values: visibleRowIndices.map(ri => visibleColIndices.map(ci => matrix.values[ri][ci])),
      valuePattern: matrix.valuePattern,
    };
  }, [matrix, selectedColumns, selectedRows]);

  // Save handler
  const handleSaveFilters = useCallback(() => {
    if (!options.onFiltersChange) return;

    const selectedRealColumns = selectedColumns.filter((value) => matrix.columns.includes(value));
    const selectedRealRows = selectedRows.filter((value) => matrix.rows.includes(value));

    const allRowsSelected = selectedRealRows.length === matrix.rows.length && showGrandTotalRow;
    const allColumnsSelected = selectedRealColumns.length === matrix.columns.length && (!canShowGrandTotalColumn || showGrandTotalColumn);

    const nextRows = allRowsSelected
      ? undefined
      : [
        ...selectedRealRows,
        showGrandTotalRow ? ROW_GRAND_TOTAL_FILTER_KEY : ROW_GRAND_TOTAL_HIDDEN_KEY,
      ];

    const nextColumns = allColumnsSelected
      ? undefined
      : [
        ...selectedRealColumns,
        ...(canShowGrandTotalColumn
          ? [showGrandTotalColumn ? COLUMN_GRAND_TOTAL_FILTER_KEY : COLUMN_GRAND_TOTAL_HIDDEN_KEY]
          : []),
      ];

    options.onFiltersChange({
      columns: nextColumns,
      rows: nextRows,
    });
  }, [
    options,
    selectedColumns,
    selectedRows,
    matrix.columns,
    matrix.rows,
    showGrandTotalRow,
    showGrandTotalColumn,
    canShowGrandTotalColumn,
  ]);

  const onSave = options.onFiltersChange ? handleSaveFilters : undefined;
  const grandTotalFilterLabel = (options.pivotColumnTitles?.[GRAND_TOTAL_LABEL_KEY] || 'Grand Total').trim() || 'Grand Total';
  const getFilterDisplayLabel = useCallback(
    (value: string) => {
      if (value === ROW_GRAND_TOTAL_FILTER_KEY || value === COLUMN_GRAND_TOTAL_FILTER_KEY) {
        return grandTotalFilterLabel;
      }
      return value;
    },
    [grandTotalFilterLabel]
  );

  const filterBar = (
    <div className="flex items-center gap-2 mb-2">
      <FilterDropdown
        label="Rows"
        allValues={rowFilterValues}
        selectedValues={selectedRows}
        onSelectionChange={setSelectedRows}
        onSave={onSave}
        getDisplayLabel={getFilterDisplayLabel}
      />
      {matrix.columns.length > 0 && (
        <FilterDropdown
          label="Columns"
          allValues={columnFilterValues}
          selectedValues={selectedColumns}
          onSelectionChange={setSelectedColumns}
          onSave={onSave}
          getDisplayLabel={getFilterDisplayLabel}
        />
      )}
    </div>
  );

  if (options.pivotChartType === 'heatmap') {
    return (
      <>
        {filterBar}
        <PivotHeatmapView
          matrix={filteredMatrix}
          colorScale={options.pivotColorScale}
          colorMin={options.pivotColorMin}
          colorMid={options.pivotColorMid}
          colorMax={options.pivotColorMax}
          showCellValues={options.pivotShowCellValues}
          showLegend={options.pivotShowLegend}
          showGrandTotalRow={showGrandTotalRow}
          showGrandTotalColumn={showGrandTotalColumn}
          labelRotation={options.pivotLabelRotation}
          columnTitles={options.pivotColumnTitles}
          onColumnTitleChange={options.onColumnTitleChange}
        />
      </>
    );
  }

  return (
    <>
      {filterBar}
      <PivotTableView
        matrix={filteredMatrix}
        showCellValues={options.pivotShowCellValues}
        showGrandTotalRow={showGrandTotalRow}
        showGrandTotalColumn={showGrandTotalColumn}
        columnTitles={options.pivotColumnTitles}
        onColumnTitleChange={options.onColumnTitleChange}
      />
    </>
  );
}

export function PivotChartPreview({
  pivotData,
  pivotMatrix,
  loadingPreview,
  chartName,
  pivotChartType,
  pivotColorScale,
  pivotColorMin,
  pivotColorMid,
  pivotColorMax,
  pivotShowCellValues,
  pivotShowLegend,
  pivotLabelRotation,
  pivotColumnTitles,
  onColumnTitleChange,
  pivotFilters,
  onFiltersChange,
  headerContent,
  flatShell,
  className,
}: PivotChartPreviewProps) {
  // Memoize to avoid creating a new [] reference every render when pivotData is null/undefined
  const safePivotData = useMemo(() => Array.isArray(pivotData) ? pivotData : [], [pivotData]);
  const safeMatrix = useMemo(() => buildMatrixFromData(safePivotData, pivotMatrix), [safePivotData, pivotMatrix]);
  const isCompact = Boolean(flatShell);

  return (
    <PreviewShell
      className={cn(isCompact ? 'flex-1 min-h-0' : 'flex-shrink-0', className)}
      flat={flatShell}
      loading={loadingPreview}
      hasData={safePivotData.length > 0}
      loadingMessage="Refreshing pivot preview..."
      emptyTitle="No pivot data yet"
      emptyDescription="Choose rows or columns, and a value metric above to generate the pivot result."
      bodyClassName={cn(isCompact ? 'p-1.5 min-h-0' : 'p-4 min-h-[360px]')}
      beforeStateContent={headerContent ? (
        <div className={cn('flex flex-wrap items-center gap-2 relative z-20', isCompact ? 'mb-2' : 'mb-4')}>
          {headerContent}
        </div>
      ) : undefined}
      contentContainerClassName={cn('relative z-10 h-full', isCompact ? 'space-y-2' : 'space-y-3')}
      headerLeft={(
        <div className="flex items-center gap-2.5">
          <PreviewHeaderIcon>
            {pivotChartType === 'heatmap' ? (
              <Sparkles className="w-4 h-4 text-primary" />
            ) : (
              <Table2 className="w-4 h-4 text-primary" />
            )}
          </PreviewHeaderIcon>
          <PreviewHeaderBadge>
            {pivotChartType === 'heatmap' ? 'heatmap' : 'pivot table'}
          </PreviewHeaderBadge>
        </div>
      )}
      headerRight={safePivotData.length > 0 ? (
        <PreviewHeaderBadge className="tabular-nums">
          {safeMatrix.rows.length} rows x {safeMatrix.columns.length} columns
        </PreviewHeaderBadge>
      ) : undefined}
    >
      <PivotBody
        pivotData={safePivotData}
        pivotMatrix={safeMatrix}
        options={{
          pivotChartType,
          pivotColorScale,
          pivotColorMin,
          pivotColorMid,
          pivotColorMax,
          pivotShowCellValues,
          pivotShowLegend,
          pivotLabelRotation,
          pivotColumnTitles,
          onColumnTitleChange,
          pivotFilters,
          onFiltersChange,
        }}
      />
    </PreviewShell>
  );
}
