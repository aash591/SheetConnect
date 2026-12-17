'use client';

import { useState, useRef, useEffect, useMemo, useCallback, type ReactNode } from 'react';
import { BarChart3, ChevronDown, Filter, Hash, Sparkles, Table2, TrendingUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { HorizontalBarChart, VerticalBarChart, type BarDatum, type BarSeriesDefinition } from '../bar/preview';
import { LineChartRenderer, type LineSeriesDefinition } from '../line/preview';
import { NumberCardPreview } from '../number/preview';
import { autoMetricLabel, type NumberMetric, type ResolvedMetricValue } from '../number/types';
import { PreviewShell, PreviewHeaderBadge, PreviewHeaderIcon } from '../PreviewShell';
import { PivotChartPreview } from './preview';
import { buildMatrixFromData } from './pivot-utils';
import type {
  ChartFormConfig,
  ColumnInfo,
  PivotChartType,
  PivotColorScale,
  PivotDataPoint,
  PivotDisplayType,
  PivotLabelRotation,
  PivotMatrix,
} from '../types';

// normalizeLabel and buildMatrixFromData are imported from ./pivot-utils

const GRAND_TOTAL_LABEL_KEY = '__grand_total__';
const ROW_GRAND_TOTAL_HIDDEN_KEY = '__row_grand_total_hidden__';
const COLUMN_GRAND_TOTAL_HIDDEN_KEY = '__column_grand_total_hidden__';

interface PivotTotals {
  rowTotals: number[];
  columnTotals: number[];
  grandTotal: number;
  showGrandTotalColumn: boolean;
}

interface FilteredPivotMatrixResult {
  filteredMatrix: PivotMatrix;
  chartMatrix: PivotMatrix;
}

function resolveSeriesLabel(
  columnLabel: string,
  pivotColumnTitles?: Record<string, string>
): string {
  const custom = pivotColumnTitles?.[columnLabel];
  if (typeof custom === 'string' && custom.trim().length > 0) {
    return custom.trim();
  }
  return columnLabel;
}

function matrixToBarData(
  matrix: PivotMatrix,
  pivotColumnTitles?: Record<string, string>
): { data: BarDatum[]; series: BarSeriesDefinition[] } {
  const series: BarSeriesDefinition[] = matrix.columns.map((columnLabel, index) => ({
    key: `series_${index}`,
    label: resolveSeriesLabel(columnLabel, pivotColumnTitles),
  }));

  const data: BarDatum[] = matrix.rows.map((rowLabel, rowIndex) => {
    const rowValues = matrix.values[rowIndex] ?? [];
    const point: BarDatum = { name: rowLabel };

    series.forEach((definition, columnIndex) => {
      point[definition.key] = Number(rowValues[columnIndex]) || 0;
    });

    return point;
  });

  return { data, series };
}

function matrixToLineData(
  matrix: PivotMatrix,
  pivotColumnTitles?: Record<string, string>
): { data: Array<{ name: string; [key: string]: string | number }>; series: LineSeriesDefinition[] } {
  const series: LineSeriesDefinition[] = matrix.columns.length > 0
    ? matrix.columns.map((columnLabel, index) => ({
      key: `series_${index}`,
      label: resolveSeriesLabel(columnLabel, pivotColumnTitles),
    }))
    : [{ key: 'value', label: 'Value' }];

  const data = matrix.rows.map((rowLabel, rowIndex) => {
    const rowValues = matrix.values[rowIndex] ?? [];
    const point: { name: string; [key: string]: string | number } = { name: rowLabel };

    series.forEach((definition, columnIndex) => {
      point[definition.key] = Number(rowValues[columnIndex]) || 0;
    });

    return point;
  });

  return { data, series };
}

function matrixToNumberData(matrix: PivotMatrix): { name: string; value: number }[] {
  const grandTotal = matrix.values.reduce(
    (total, rowValues) => total + rowValues.reduce((rowSum, v) => rowSum + (Number(v) || 0), 0),
    0,
  );
  return [{ name: 'Total', value: grandTotal }];
}

function roundToTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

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

function filterMatrixBySavedFilters(
  matrix: PivotMatrix,
  pivotColumnTitles?: Record<string, string>,
  pivotFilters?: { columns?: string[]; rows?: string[] }
): FilteredPivotMatrixResult {
  const canShowGrandTotalColumn = matrix.columns.length > 1;
  const savedColumns = pivotFilters?.columns ?? [];
  const savedRows = pivotFilters?.rows ?? [];
  const hasSavedColumnsFilter = savedColumns.length > 0;
  const hasSavedRowsFilter = savedRows.length > 0;

  const selectedColumns = hasSavedColumnsFilter
    ? savedColumns.filter((column) => matrix.columns.includes(column))
    : matrix.columns;
  const selectedRows = hasSavedRowsFilter
    ? savedRows.filter((row) => matrix.rows.includes(row))
    : matrix.rows;

  const showGrandTotalRow = hasSavedRowsFilter
    ? !savedRows.includes(ROW_GRAND_TOTAL_HIDDEN_KEY)
    : true;
  const showGrandTotalColumn = canShowGrandTotalColumn && (
    hasSavedColumnsFilter
      ? !savedColumns.includes(COLUMN_GRAND_TOTAL_HIDDEN_KEY)
      : true
  );

  const selectedColumnIndices = selectedColumns.map((column) => matrix.columns.indexOf(column)).filter((index) => index >= 0);
  const selectedRowIndices = selectedRows.map((row) => matrix.rows.indexOf(row)).filter((index) => index >= 0);

  const filteredMatrix: PivotMatrix = {
    rows: selectedRowIndices.map((rowIndex) => matrix.rows[rowIndex]),
    columns: selectedColumnIndices.map((columnIndex) => matrix.columns[columnIndex]),
    values: selectedRowIndices.map((rowIndex) => selectedColumnIndices.map((columnIndex) => matrix.values[rowIndex]?.[columnIndex] ?? 0)),
    valuePattern: matrix.valuePattern,
  };

  if (filteredMatrix.rows.length === 0 || filteredMatrix.columns.length === 0) {
    return { filteredMatrix, chartMatrix: filteredMatrix };
  }

  const grandTotalLabel = resolveSeriesLabel(GRAND_TOTAL_LABEL_KEY, pivotColumnTitles);
  const { rowTotals, columnTotals, grandTotal, showGrandTotalColumn: canRenderGrandTotalColumn } = computePivotTotals(filteredMatrix);

  const chartColumns = [...filteredMatrix.columns];
  const chartRows = [...filteredMatrix.rows];
  const chartValues = filteredMatrix.values.map((rowValues) => [...rowValues]);
  const shouldRenderGrandTotalColumn = showGrandTotalColumn && canRenderGrandTotalColumn;

  if (shouldRenderGrandTotalColumn) {
    chartColumns.push(grandTotalLabel);
    chartValues.forEach((rowValues, rowIndex) => {
      rowValues.push(rowTotals[rowIndex] ?? 0);
    });
  }

  if (showGrandTotalRow) {
    chartRows.push(grandTotalLabel);
    chartValues.push([
      ...columnTotals,
      ...(shouldRenderGrandTotalColumn ? [grandTotal] : []),
    ]);
  }

  return {
    filteredMatrix,
    chartMatrix: {
      rows: chartRows,
      columns: chartColumns,
      values: chartValues,
      valuePattern: filteredMatrix.valuePattern,
    },
  };
}

// autoMetricLabel is imported from ../number/types

function metricValuesFromMatrix(matrix: PivotMatrix, selectedColumnLabel?: string): number[] {
  if (!matrix.rows.length || !matrix.columns.length) return [];
  if (!selectedColumnLabel) {
    // "All Columns" aggregates from visible column totals, not every cell.
    return matrix.columns.map((_, columnIndex) => (
      matrix.values.reduce((sum, rowValues) => sum + (Number(rowValues[columnIndex]) || 0), 0)
    ));
  }

  const columnIndex = matrix.columns.indexOf(selectedColumnLabel);
  if (columnIndex < 0) return [];
  return matrix.values.map((rowValues) => Number(rowValues[columnIndex]) || 0);
}

function aggregateMetricValues(values: number[], aggregation: NumberMetric['aggregation']): number {
  if (!values.length) return 0;
  if (aggregation === 'count' || aggregation === 'countDistinct') return values.length;
  const total = values.reduce((sum, value) => sum + value, 0);
  if (aggregation === 'sum') return total;
  return total / values.length;
}

function matrixToResolvedNumberMetrics(
  matrix: PivotMatrix,
  metrics: NumberMetric[] | undefined,
  fallbackColor: string,
  fallbackPrefix: string,
  fallbackSuffix: string
): ResolvedMetricValue[] {
  if (!metrics?.length) return [];

  return metrics.map((metric) => {
    const selectedColumnLabel = metric.valueColumnId || undefined;
    const values = metricValuesFromMatrix(matrix, selectedColumnLabel);

    // Only apply currency/number format patterns for sum/avg metrics.
    // Count metrics are plain numbers and should never show currency formatting.
    const isCountMetric = metric.aggregation === 'count' || metric.aggregation === 'countDistinct';

    return {
      id: metric.id,
      label: metric.label || autoMetricLabel(metric),
      value: aggregateMetricValues(values, metric.aggregation),
      valuePattern: isCountMetric ? undefined : matrix.valuePattern,
      color: metric.color || fallbackColor,
      prefix: metric.prefix || fallbackPrefix,
      suffix: metric.suffix || fallbackSuffix,
    };
  });
}

export function normalizePivotChartType(value: unknown, fallback: PivotChartType = 'table'): PivotChartType {
  return value === 'heatmap' || value === 'table' ? value : fallback;
}

export function normalizePivotDisplayType(value: unknown, legacyPivotChartType?: unknown): PivotDisplayType {
  if (value === 'table' || value === 'heatmap' || value === 'bar' || value === 'line' || value === 'number') return value;
  if (legacyPivotChartType === 'groupedBar' || legacyPivotChartType === 'stackedBar') return 'bar';
  if (legacyPivotChartType === 'line') return 'line';
  if (legacyPivotChartType === 'heatmap') return 'heatmap';
  return 'table';
}

export function normalizePivotBarLayout(value: unknown, legacyPivotChartType?: unknown): 'single' | 'grouped' | 'stacked' {
  if (value === 'single' || value === 'grouped' || value === 'stacked') return value;
  if (legacyPivotChartType === 'stackedBar') return 'stacked';
  if (legacyPivotChartType === 'groupedBar') return 'grouped';
  return 'single';
}

/**
 * Derives the full set of normalised pivot render properties from a chart config.
 * Encapsulates the repeated normalize pattern used in Dashboard & Sidebar.
 */
export function derivePivotRenderConfig(config?: ChartFormConfig | null) {
  const displayType = normalizePivotDisplayType(config?.pivotDisplayType, config?.pivotChartType);
  const chartType = normalizePivotChartType(
    config?.pivotChartType,
    displayType === 'heatmap' ? 'heatmap' : 'table',
  );
  const barLayout = normalizePivotBarLayout(config?.barLayout, config?.pivotChartType);
  return { displayType, chartType, barLayout };
}

// --- Page-level Filter Dropdown (Excel-like Filters zone) ---

function PageFilterDropdown({
  columnId,
  label,
  options,
  selectedValues,
  onSelectionChange,
}: {
  columnId: string;
  label: string;
  options: string[];
  selectedValues: string[];
  onSelectionChange: (columnId: string, values: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const isFiltered = selectedValues.length > 0 && selectedValues.length < options.length;
  const allSelected = selectedValues.length === 0 || selectedValues.length === options.length;

  let displayText = '(All)';
  if (!allSelected) {
    if (selectedValues.length === 1) displayText = selectedValues[0];
    else displayText = '(Multiple Items)';
  }

  const toggle = (value: string) => {
    if (selectedValues.includes(value)) {
      onSelectionChange(columnId, selectedValues.filter(v => v !== value));
    } else {
      onSelectionChange(columnId, [...selectedValues, value]);
    }
  };

  const setAll = (all: boolean) => {
    onSelectionChange(columnId, []);
  };

  const handleSave = () => {
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={cn(
          'inline-flex items-center gap-1.5 pl-2.5 pr-2 py-1.5 rounded-lg text-xs font-medium border transition-all',
          isFiltered
            ? 'bg-amber-50 text-status-amber border-amber-300 shadow-sm'
            : 'bg-card text-slate-600 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
        )}
      >
        <Filter className="w-3 h-3 flex-shrink-0" />
        <span className="font-semibold">{label}</span>
        <span className={cn('text-[11px] truncate max-w-[120px]', isFiltered ? 'text-status-amber' : 'text-slate-500')}>{displayText}</span>
        <ChevronDown className={cn('w-3 h-3 transition-transform ml-0.5 flex-shrink-0', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute top-full left-0 mt-1.5 z-50 bg-card rounded-xl border border-slate-200 shadow-xl w-[220px] overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/50">
            <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">{label}</span>
          </div>

          <div className="px-2 py-1.5 border-b border-slate-100">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-600 hover:text-slate-900 py-0.5">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() => setAll(true)}
                // In API logic in route.ts: if pivotFilterValues[colId] exists, we filter by it. 
                // If we want "All", we should probably clear the filter?
                // But wait, the previous code for selectAll was `onSelectionChange(columnId, [])`.
                // And `toggle` added to it.
                // If `selectedValues` is empty, it means "All" in `route.ts`?
                // Let's check route.ts logic. 
                // "if (pivotFilterValues && pivotFilterValues[fid]?.length > 0) { ... filter ... }"
                // So empty array means "All" (no filter applied).
                // So setDraft([]) is correct for "Select All" / "Clear Filter".
                // Wait, if I uncheck "All", I want to deselect all?
                // If "All" is checked, it means NO filter.
                // If I uncheck it, it means "None selected"? "None selected" means 0 rows?
                // Or does "All" check mean "Select everything"?
                // In my previous `selectAll` implementation: `onSelectionChange(columnId, [])`.
                // `clearAll`: `onSelectionChange(columnId, [])`.
                // This implies [] == All.
                // So if user clicks "Select All" checkbox when it is unchecked, we set draft to [].
                // If user unchecks "Select All", we theoretically select nothing?
                // But in `route.ts`, empty array is All.
                // How to represent "Current selection is nothing"?
                // Maybe we don't support "nothing selected"? Pivot usually needs at least one item.
                // Let's stick to: "Select All" clears the list (which means All).
                // If I manually uncheck all items, draft becomes [], which means All.
                // This is a bit ambiguous. 
                // Usually: 
                // - Explicit list of values: Filter to those values.
                // - Empty list: All values.
                // So "Select All" -> setDraft([]).
                // "Deselect All" -> setDraft([]). Same result.
                // This means you can't filter to "show nothing". That's acceptable.
                className="w-3.5 h-3.5 rounded border-slate-300 text-status-amber focus:ring-amber-500/30 focus:ring-offset-0"
              />
              (All)
            </label>
          </div>

          <div className="max-h-[200px] overflow-y-auto py-1">
            {options.map(value => {
              // Logic check: if draft is empty (All), is this item "checked"?
              // Yes, because All includes everything.
              // But if I uncheck one item from All, draft should become "All items except one".
              // This is tricky if draft=[] represents All.
              // If draft=[], and I toggle 'A', I want draft=['B', 'C', ...]. 
              // To do this properly, I need to know ALL options.
              // `options` prop has all options.
              const isChecked = allSelected || selectedValues.includes(value);

              return (
                <label
                  key={value}
                  className="flex items-center gap-2 px-3 py-1 cursor-pointer text-xs text-slate-700 hover:bg-slate-50 rounded-md mx-1"
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => {
                      if (true) {
                        // Currently "All" (empty draft). User clicked to TOGGLE this value.
                        // This means user WANTS to uncheck this value, so we select everything ELSE.
                        // But typically clicking an item in "All" mode DE-SELECTS it?
                        // Or does it SELECT JUST IT?
                        // Excel behavior:
                        // - "Select All" checked: Unchecking it deselects everything.
                        // - Clicking a regular item when All is checked: De-selects that item (so you filter OUT one item).

                        // My previous implementation:
                        // if (allSelected) onSelectionChange(columnId, [value]);
                        // That assumes going from All -> Single Item.
                        // That's weird. Usually if everything is selected, and I click 'A', 'A' becomes unselected?
                        // Or does 'A' become the ONLY selected thing?
                        // In standard multi-select:
                        // If I click 'A', I toggle state of 'A'.

                        // Let's implement robust logic:
                        // We interpret `draft` as "Included Values".
                        // BUT `[]` is special "All".
                        // To make logic simple: Treat `draft` as explicitly selected values.
                        // If `draft` is empty, present it as "All".
                        // But for TOGGLING, we need to populate generic "All" into explicit list first.

                        if (allSelected) {
                          // Current state: All are conceptually selected.
                          // User clicked `value`. 
                          // If user clicked input for `value` and it was checked (implicitly), user intends to UNCHECK it.
                          // So new state = All Options - {value}.
                          const allExceptThis = options.filter(v => v !== value);
                          onSelectionChange(columnId, allExceptThis);
                        } else {
                          // Normal toggle
                          toggle(value);
                        }
                      }
                    }}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-status-amber focus:ring-amber-500/30 focus:ring-offset-0"
                  />
                  {value}
                </label>
              );
            })}
          </div>

          <div className="px-2 py-1.5 border-t border-slate-100 flex items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              className="flex-1 px-2 py-1 text-[11px] font-semibold rounded bg-amber-600 text-white hover:bg-amber-700 transition-colors"
            >
              Save Filter
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function PageFilterBar({
  filterColumnIds,
  filterOptions,
  filterValues,
  onFilterValuesChange,
  allColumns,
}: {
  filterColumnIds: string[];
  filterOptions: Record<string, string[]>;
  filterValues: Record<string, string[]>;
  onFilterValuesChange?: (values: Record<string, string[]>) => void;
  allColumns?: ColumnInfo[];
}) {
  const handleChange = useCallback(
    (columnId: string, values: string[]) => {
      if (!onFilterValuesChange) return;
      const next = { ...filterValues };
      if (values.length === 0) {
        delete next[columnId];
      } else {
        next[columnId] = values;
      }
      onFilterValuesChange(next);
    },
    [filterValues, onFilterValuesChange]
  );

  const getLabel = (columnId: string) => {
    const col = allColumns?.find(c => c.id === columnId);
    return col?.name || columnId;
  };

  return (

    <>
      {filterColumnIds.map(fid => {
        const opts = filterOptions[fid];
        if (!opts?.length) return null;
        return (
          <PageFilterDropdown
            key={fid}
            columnId={fid}
            label={getLabel(fid)}
            options={opts}
            selectedValues={filterValues[fid] ?? []}
            onSelectionChange={handleChange}
          />
        );
      })}
    </>
  );
}

interface PivotDisplayPreviewProps {
  pivotData: PivotDataPoint[];
  pivotMatrix?: PivotMatrix | null;
  loadingPreview: boolean;
  chartName: string;
  pivotDisplayType: PivotDisplayType;
  pivotChartType: PivotChartType;
  pivotColorScale: PivotColorScale;
  pivotColorMin: string;
  pivotColorMid: string;
  pivotColorMax: string;
  pivotShowCellValues: boolean;
  pivotShowLegend: boolean;
  pivotLabelRotation: PivotLabelRotation;
  pivotShowTableWithNumber?: boolean;
  pivotColumnTitles?: Record<string, string>;
  onColumnTitleChange?: (titles: Record<string, string>) => void;
  pivotFilters?: { columns?: string[]; rows?: string[] };
  onFiltersChange?: (filters: { columns?: string[]; rows?: string[] }) => void;
  barOrientation: 'vertical' | 'horizontal';
  barLayout: 'single' | 'grouped' | 'stacked';
  showDataLabels: boolean;
  showLegend: boolean;
  barBorderRadius: number;
  showGrid: boolean;
  showXAxis: boolean;
  showYAxis: boolean;
  xAxisLabel?: string;
  setXAxisLabel?: (value: string) => void;
  yAxisLabel?: string;
  setYAxisLabel?: (value: string) => void;
  lineVariant: 'line' | 'area';
  lineCurve: 'linear' | 'monotone' | 'step';
  lineWidth: number;
  lineColor: string;
  lineShowDots?: boolean;
  lineDotSize: number;
  lineAreaOpacity: number;
  // Number card options
  numberValueColor?: string;
  numberLabelPosition?: 'above' | 'below' | 'hidden';
  numberPrefix?: string;
  numberSuffix?: string;
  numberFormat?: 'full' | 'compact';
  numberDecimals?: number;
  numberCardStyle?: 'minimal' | 'bordered' | 'icon';
  numberValueSize?: 'sm' | 'md' | 'lg';
  numberMetrics?: NumberMetric[];
  numberLayout?: 'stacked' | 'grid' | 'inline';
  forceShowPivotTableInNumber?: boolean;
  onChartNameChange?: (value: string) => void;
  onMetricLabelChange?: (metricId: string, value: string) => void;
  /** Content rendered between pivot table and number card when displayType is 'number' */
  numberCardSlot?: ReactNode;
  /** Content rendered between pivot table and rendered chart/card for any displayType */
  betweenTableAndChartSlot?: ReactNode;
  // Page-level filter props (Excel-like Filters zone)
  pivotFilterColumnIds?: string[];
  pivotPageFilterValues?: Record<string, string[]>;
  onPageFilterValuesChange?: (values: Record<string, string[]>) => void;
  pivotFilterOptions?: Record<string, string[]>;
  columns?: ColumnInfo[];
  flatShell?: boolean;
  className?: string;
}

export function PivotDisplayPreview({
  pivotData,
  pivotMatrix,
  loadingPreview,
  chartName,
  pivotDisplayType,
  pivotChartType,
  pivotColorScale,
  pivotColorMin,
  pivotColorMid,
  pivotColorMax,
  pivotShowCellValues,
  pivotShowLegend,
  pivotLabelRotation,
  pivotShowTableWithNumber = true,
  pivotColumnTitles,
  onColumnTitleChange,
  pivotFilters,
  onFiltersChange,
  barOrientation,
  barLayout,
  showDataLabels,
  showLegend,
  barBorderRadius,
  showGrid,
  showXAxis,
  showYAxis,
  xAxisLabel,
  setXAxisLabel,
  yAxisLabel,
  setYAxisLabel,
  lineVariant,
  lineCurve,
  lineWidth,
  lineColor,
  lineShowDots,
  lineDotSize,
  lineAreaOpacity,
  numberValueColor,
  numberLabelPosition,
  numberPrefix,
  numberSuffix,
  numberFormat,
  numberDecimals,
  numberCardStyle,
  numberValueSize,
  numberMetrics,
  numberLayout = 'stacked',
  forceShowPivotTableInNumber = false,
  onChartNameChange,
  onMetricLabelChange,
  numberCardSlot,
  betweenTableAndChartSlot,
  pivotFilterColumnIds,
  pivotPageFilterValues,
  onPageFilterValuesChange,
  pivotFilterOptions,
  columns: allColumns,
  flatShell,
  className,
}: PivotDisplayPreviewProps) {
  const safePivotData = useMemo(() => Array.isArray(pivotData) ? pivotData : [], [pivotData]);
  const matrix = useMemo(() => buildMatrixFromData(safePivotData, pivotMatrix), [safePivotData, pivotMatrix]);
  const { filteredMatrix, chartMatrix } = useMemo(
    () => filterMatrixBySavedFilters(matrix, pivotColumnTitles, pivotFilters),
    [matrix, pivotColumnTitles, pivotFilters]
  );
  const isCompact = Boolean(flatShell);

  const barData = useMemo(() => matrixToBarData(chartMatrix, pivotColumnTitles), [chartMatrix, pivotColumnTitles]);
  const lineData = useMemo(() => matrixToLineData(chartMatrix, pivotColumnTitles), [chartMatrix, pivotColumnTitles]);
  const numberData = useMemo(() => matrixToNumberData(filteredMatrix), [filteredMatrix]);
  const resolvedNumberMetrics = useMemo(
    () => matrixToResolvedNumberMetrics(
      filteredMatrix,
      numberMetrics,
      numberValueColor ?? '#0F172A',
      numberPrefix ?? '',
      numberSuffix ?? ''
    ),
    [filteredMatrix, numberMetrics, numberValueColor, numberPrefix, numberSuffix]
  );

  const totalCells = matrix.rows.length * matrix.columns.length;
  const filteredTotalCells = filteredMatrix.rows.length * filteredMatrix.columns.length;
  const hasData = safePivotData.length > 0;
  const hasFilteredData = filteredMatrix.rows.length > 0 && filteredMatrix.columns.length > 0;
  const shouldShowPivotTableWithChart = pivotShowTableWithNumber;
  const shouldShowPivotTableForNumber = forceShowPivotTableInNumber || shouldShowPivotTableWithChart;

  // Page-level filter bar (Excel-like Filters zone)
  const pageFilterBar = (pivotFilterColumnIds?.length ?? 0) > 0 && Object.keys(pivotFilterOptions ?? {}).length > 0 ? (
    <PageFilterBar
      filterColumnIds={pivotFilterColumnIds!}
      filterOptions={pivotFilterOptions!}
      filterValues={pivotPageFilterValues ?? {}}
      onFilterValuesChange={onPageFilterValuesChange}
      allColumns={allColumns}
    />
  ) : null;

  if (pivotDisplayType === 'table' || pivotDisplayType === 'heatmap') {
    return (
      <>

        <PivotChartPreview
          pivotData={safePivotData}
          pivotMatrix={matrix}
          loadingPreview={loadingPreview}
          chartName={chartName}
          pivotChartType={pivotDisplayType === 'heatmap' ? 'heatmap' : 'table'}
          pivotColorScale={pivotColorScale}
          pivotColorMin={pivotColorMin}
          pivotColorMid={pivotColorMid}
          pivotColorMax={pivotColorMax}
          pivotShowCellValues={pivotShowCellValues}
          pivotShowLegend={pivotShowLegend}
          pivotLabelRotation={pivotLabelRotation}
          pivotColumnTitles={pivotColumnTitles}
          onColumnTitleChange={onColumnTitleChange}
          pivotFilters={pivotFilters}
          onFiltersChange={onFiltersChange}
          headerContent={pageFilterBar}
          flatShell={flatShell}
          className={className}
        />
        {betweenTableAndChartSlot}
      </>
    );
  }

  if (pivotDisplayType === 'number') {
    return (
      <>
        {shouldShowPivotTableForNumber && (
          <PivotChartPreview
            pivotData={safePivotData}
            pivotMatrix={matrix}
            loadingPreview={loadingPreview}
            chartName={chartName}
            pivotChartType="table"
            pivotColorScale={pivotColorScale}
            pivotColorMin={pivotColorMin}
            pivotColorMid={pivotColorMid}
            pivotColorMax={pivotColorMax}
            pivotShowCellValues={pivotShowCellValues}
            pivotShowLegend={pivotShowLegend}
            pivotLabelRotation={pivotLabelRotation}
            pivotColumnTitles={pivotColumnTitles}
            onColumnTitleChange={onColumnTitleChange}
            pivotFilters={pivotFilters}
            onFiltersChange={onFiltersChange}
            headerContent={pageFilterBar}
            flatShell={flatShell}
            className={className}
          />
        )}

        {betweenTableAndChartSlot}

        {numberCardSlot}

        <NumberCardPreview
          previewData={hasFilteredData ? numberData : []}
          resolvedMetrics={hasFilteredData && resolvedNumberMetrics.length > 0 ? resolvedNumberMetrics : undefined}
          loadingPreview={loadingPreview}
          chartName={chartName || 'Pivot Total'}
          numberValueColor={numberValueColor ?? '#0F172A'}
          numberLabelPosition={numberLabelPosition ?? 'below'}
          numberPrefix={numberPrefix ?? ''}
          numberSuffix={numberSuffix ?? ''}
          numberFormat={numberFormat ?? 'full'}
          valuePattern={filteredMatrix.valuePattern}
          numberDecimals={numberDecimals}
          numberCardStyle={numberCardStyle}
          numberValueSize={numberValueSize}
          numberLayout={numberLayout}
          onChartNameChange={onChartNameChange}
          onMetricLabelChange={onMetricLabelChange}
          flatShell={flatShell}
          className={className}
          headerBadgeLabel="pivot number cards"
          headerRightContent={hasFilteredData ? (
            <>
              {resolvedNumberMetrics.length > 0 && (
                <span className="inline-flex items-center rounded-full border border-slate-200 bg-card px-2 py-0.5 text-[10px] font-semibold text-slate-600 tabular-nums">
                  {resolvedNumberMetrics.length} metrics
                </span>
              )}
              <span className="inline-flex items-center rounded-full border border-slate-200 bg-card px-2 py-0.5 text-[10px] font-semibold text-slate-600 tabular-nums">
                {filteredTotalCells.toLocaleString()} visible cells
              </span>
            </>
          ) : undefined}
          emptyIcon={<Hash className="w-6 h-6 text-slate-400" />}
          emptyTitle="No visible pivot data"
          emptyDescription="Adjust row or column filters in the pivot table above to generate one or more number cards."
        />
      </>
    );
  }

  return (
    <>
      {/* pageFilterBar is now rendered inside PivotChartPreview or the chart container */}
      {shouldShowPivotTableWithChart && (
        <PivotChartPreview
          pivotData={safePivotData}
          pivotMatrix={matrix}
          loadingPreview={loadingPreview}
          chartName={chartName}
          pivotChartType="table"
          pivotColorScale={pivotColorScale}
          pivotColorMin={pivotColorMin}
          pivotColorMid={pivotColorMid}
          pivotColorMax={pivotColorMax}
          pivotShowCellValues={pivotShowCellValues}
          pivotShowLegend={pivotShowLegend}
          pivotLabelRotation={pivotLabelRotation}
          pivotColumnTitles={pivotColumnTitles}
          onColumnTitleChange={onColumnTitleChange}
          pivotFilters={pivotFilters}
          onFiltersChange={onFiltersChange}
          headerContent={pageFilterBar}
          flatShell={flatShell}
          className={className}
        />
      )}

      {betweenTableAndChartSlot}

      <PreviewShell
        className={cn(isCompact ? 'flex-1 min-h-0' : 'flex-shrink-0', className)}
        flat={flatShell}
        loading={loadingPreview}
        hasData={hasData}
        loadingMessage="Refreshing pivot preview..."
        emptyTitle="No pivot data yet"
        emptyDescription="Choose rows or columns, and a value metric above to generate the pivot result."
        emptyIcon={pivotDisplayType === 'bar' ? <BarChart3 className="w-6 h-6 text-slate-400" /> : undefined}
        bodyClassName={cn(isCompact ? 'p-1.5 min-h-0' : 'p-4 min-h-[360px]')}
        beforeStateContent={!loadingPreview && hasData ? (
          <div className={cn('flex flex-wrap items-center gap-2', isCompact ? 'mb-1' : 'mb-2')}>
            {pageFilterBar}
          </div>
        ) : undefined}
        contentContainerClassName={cn('relative z-10 h-full', isCompact ? 'space-y-2' : 'space-y-3')}
        headerLeft={(
          <div className="flex items-center gap-2.5">
            <PreviewHeaderIcon>
              {pivotDisplayType === 'bar' ? (
                <BarChart3 className="w-4 h-4 text-primary" />
              ) : (
                <TrendingUp className="w-4 h-4 text-primary" />
              )}
            </PreviewHeaderIcon>
            <PreviewHeaderBadge>
              {pivotDisplayType === 'bar' ? 'pivot bar chart' : 'pivot line chart'}
            </PreviewHeaderBadge>
          </div>
        )}
        headerRight={hasData ? (
          <PreviewHeaderBadge className="tabular-nums">
            {matrix.rows.length} rows x {matrix.columns.length} columns
          </PreviewHeaderBadge>
        ) : undefined}
      >
        {pivotDisplayType === 'bar' ? (
          <div className={cn(
            'rounded-xl border border-slate-200 bg-card custom-scrollbar',
            isCompact ? 'p-2 h-[300px] overflow-y-auto' : 'p-3 h-[380px] overflow-y-auto overflow-x-hidden',
          )}>
            {barOrientation === 'horizontal' ? (
              <HorizontalBarChart
                data={barData.data}
                chartName={chartName || 'Pivot Analysis'}
                chartHeight={isCompact ? 300 : undefined}
                showDataLabels={showDataLabels}
                showLegend={showLegend}
                barBorderRadius={barBorderRadius}
                showGrid={showGrid}
                showXAxis={showXAxis}
                showYAxis={showYAxis}
                xAxisLabel={xAxisLabel}
                yAxisLabel={yAxisLabel}
                setXAxisLabel={setXAxisLabel}
                setYAxisLabel={setYAxisLabel}
                barLayout={barLayout}
                series={barData.series}
                valuePattern={matrix.valuePattern}
                barOrientation="horizontal"
              />
            ) : (
              <VerticalBarChart
                data={barData.data}
                chartName={chartName || 'Pivot Analysis'}
                chartHeight={isCompact ? 280 : undefined}
                showDataLabels={showDataLabels}
                showLegend={showLegend}
                barBorderRadius={barBorderRadius}
                showGrid={showGrid}
                showXAxis={showXAxis}
                showYAxis={showYAxis}
                xAxisLabel={xAxisLabel}
                yAxisLabel={yAxisLabel}
                setXAxisLabel={setXAxisLabel}
                setYAxisLabel={setYAxisLabel}
                barLayout={barLayout}
                series={barData.series}
                valuePattern={matrix.valuePattern}
                barOrientation="vertical"
              />
            )}
          </div>
        ) : (
          <div className={cn(
            'rounded-xl border border-slate-200 bg-card',
            isCompact ? 'p-2 h-[280px]' : 'p-3 h-[320px]',
          )}>
            <LineChartRenderer
              data={lineData.data}
              series={lineData.series}
              chartName={chartName || 'Pivot Analysis'}
              height={isCompact ? 250 : 290}
              valuePattern={matrix.valuePattern}
              lineVariant={lineVariant}
              lineCurve={lineCurve}
              lineWidth={lineWidth}
              lineColor={lineColor}
              lineShowDots={lineShowDots}
              lineDotSize={lineDotSize}
              lineAreaOpacity={lineAreaOpacity}
              showLegend={showLegend}
              showGrid={showGrid}
              showDataLabels={showDataLabels}
              showXAxis={showXAxis}
              showYAxis={showYAxis}
              xAxisLabel={xAxisLabel}
              yAxisLabel={yAxisLabel}
              setXAxisLabel={setXAxisLabel}
              setYAxisLabel={setYAxisLabel}
            />
          </div>
        )}
      </PreviewShell>
    </>
  );
}

export const PIVOT_DISPLAY_OPTIONS: Array<{
  id: PivotDisplayType;
  label: string;
  description: string;
  icon: typeof Table2;
}> = [
    {
      id: 'table',
      label: 'Table',
      description: 'Shows the pivot table',
      icon: Table2,
    },
    {
      id: 'heatmap',
      label: 'Heatmap',
      description: 'Shows the heatmap with color controls',
      icon: Sparkles,
    },
    {
      id: 'bar',
      label: 'Bar Chart',
      description: 'Uses vertical/horizontal bars with grouped or stacked mode',
      icon: BarChart3,
    },
    {
      id: 'line',
      label: 'Line Chart',
      description: 'Plots one or more lines from pivot value series across pivot rows',
      icon: TrendingUp,
    },
    {
      id: 'number',
      label: 'Number Card',
      description: 'Shows pivot table plus one or multiple headline metrics',
      icon: Hash,
    },
  ];
