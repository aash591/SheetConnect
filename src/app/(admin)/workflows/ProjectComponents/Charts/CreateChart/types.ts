import type { LucideIcon } from 'lucide-react';
import type { NumberMetric } from './number/types';

export type ChartType = 'pie' | 'bar' | 'line' | 'number' | 'pivot';
export type AggregationType = 'count' | 'countDistinct' | 'sum' | 'avg';
export type PivotValueAggregation = 'count' | 'sum' | 'avg';
export type DateGrouping = 'day' | 'week' | 'month' | 'quarter' | 'year';

/**
 * Display formats for date groupings.
 * Each grouping has its own set of available display formats.
 */
export type DateDisplayFormat =
  // Day formats
  | 'YYYY-MM-DD'    // 2026-03-15
  | 'MMM D'          // Mar 15
  | 'MMMM D'         // March 15
  | 'MMM D, YYYY'    // Mar 15, 2026
  | 'D MMM YYYY'     // 15 Mar 2026
  // Week formats
  | 'week-iso'       // Week of 2026-03-10
  | 'week-short'     // Mar 10 – Mar 16
  | 'week-num'       // Wk 11, 2026
  // Month formats
  | 'YYYY-MM'        // 2026-03
  | 'MMM'            // Mar
  | 'MMMM'           // March
  | 'MM'             // 03
  | 'MMM YYYY'       // Mar 2026
  | 'MMMM YYYY'      // March 2026
  // Quarter formats
  | 'Qn'             // Q1
  | 'Qn YYYY'        // Q1 2026
  | 'YYYY Qn'        // 2026 Q1
  // Year formats
  | 'YYYY'           // 2026
  | 'YY';            // 26

interface DateDisplayOption {
  value: DateDisplayFormat;
  label: string;
  example: string;
}

export const DATE_DISPLAY_OPTIONS: Record<DateGrouping, DateDisplayOption[]> = {
  day: [
    { value: 'YYYY-MM-DD', label: 'ISO Date', example: '2026-03-15' },
    { value: 'MMM D', label: 'Short', example: 'Mar 15' },
    { value: 'MMMM D', label: 'Long', example: 'March 15' },
    { value: 'MMM D, YYYY', label: 'Short + Year', example: 'Mar 15, 2026' },
    { value: 'D MMM YYYY', label: 'Day First', example: '15 Mar 2026' },
  ],
  week: [
    { value: 'week-iso', label: 'Week of Date', example: 'Week of 2026-03-10' },
    { value: 'week-short', label: 'Date Range', example: 'Mar 10 – Mar 16' },
    { value: 'week-num', label: 'Week Number', example: 'Wk 11, 2026' },
  ],
  month: [
    { value: 'MMM YYYY', label: 'Short + Year', example: 'Mar 2026' },
    { value: 'MMMM YYYY', label: 'Full + Year', example: 'March 2026' },
    { value: 'MMM', label: 'Short Name', example: 'Mar' },
    { value: 'MMMM', label: 'Full Name', example: 'March' },
    { value: 'MM', label: 'Number', example: '03' },
    { value: 'YYYY-MM', label: 'Year-Month', example: '2026-03' },
  ],
  quarter: [
    { value: 'Qn YYYY', label: 'Quarter + Year', example: 'Q1 2026' },
    { value: 'YYYY Qn', label: 'Year + Quarter', example: '2026 Q1' },
    { value: 'Qn', label: 'Quarter Only', example: 'Q1' },
  ],
  year: [
    { value: 'YYYY', label: 'Full Year', example: '2026' },
    { value: 'YY', label: 'Short Year', example: "'26" },
  ],
};
export type PivotChartType = 'table' | 'heatmap';
export type PivotDisplayType = 'table' | 'heatmap' | 'bar' | 'line' | 'number';
export type PivotColorScale = 'sequential' | 'diverging';
export type PivotLabelRotation = 0 | -45 | -90;

export interface AssignmentSelection {
  teamIds: string[];
  memberIds: string[];
}

export interface PivotValueMetric {
  id: string;
  aggregation: PivotValueAggregation;
  valueColumnId?: string;
}

export interface ChartFormConfig {
  groupByColumnId?: string;
  aggregation: AggregationType;
  valueColumnIds?: string[];
  valueColumnId?: string;     // LEGACY: kept for backwards compatibility with old charts
  pivotValueMetrics?: PivotValueMetric[];
  dateGrouping?: DateGrouping;
  dateDisplayFormat?: DateDisplayFormat;
  pivotRowColumnId?: string;
  pivotColumnColumnId?: string;
  pivotFilterColumnIds?: string[];
  pivotDisplayType?: PivotDisplayType;
  pivotChartType?: PivotChartType;
  pivotColorScale?: PivotColorScale;
  pivotColorMin?: string;
  pivotColorMid?: string;
  pivotColorMax?: string;
  pivotShowCellValues?: boolean;
  pivotShowLegend?: boolean;
  pivotLabelRotation?: PivotLabelRotation;
  pivotShowTableWithNumber?: boolean; // Show pivot table alongside pivot bar/line/number displays
  pivotColumnTitles?: Record<string, string>;
  pivotFilters?: { columns?: string[]; rows?: string[] };
  pivotPageFilterValues?: Record<string, string[]>;
  assignments?: AssignmentSelection;
  description?: string;
  // Pie chart options
  innerRadius?: number;       // 0-80, controls donut hole size (0 = full pie, 40+ = donut)
  showLabels?: boolean;       // Show label lines pointing to segments
  showLegend?: boolean;       // Show the legend
  // Bar chart options
  barOrientation?: 'vertical' | 'horizontal';
  barLayout?: 'single' | 'grouped' | 'stacked';
  showDataLabels?: boolean;
  showXAxis?: boolean;
  showYAxis?: boolean;
  xAxisLabel?: string;
  yAxisLabel?: string;
  barBorderRadius?: number;
  barGap?: number;
  categoryGap?: number;
  maxBarWidth?: number;
  showGrid?: boolean;
  // Line chart options
  lineVariant?: 'line' | 'area';
  lineCurve?: 'linear' | 'monotone' | 'step';
  lineWidth?: number;
  lineColor?: string;
  lineShowDots?: boolean;
  lineDotSize?: number;
  lineAreaOpacity?: number;
  // Number card options
  numberValueColor?: string;
  numberLabelPosition?: 'above' | 'below' | 'hidden';
  numberPrefix?: string;
  numberSuffix?: string;
  numberFormat?: 'full' | 'compact';
  numberDecimals?: number;
  numberCardStyle?: 'minimal' | 'bordered' | 'icon';
  numberValueSize?: 'sm' | 'md' | 'lg';
  numberMetrics?: NumberMetric[];        // Multi-metric definitions
  numberLayout?: 'stacked' | 'grid' | 'inline';  // Layout mode for multi-metric
}

export interface TableInfo {
  id: string;
  displayName: string;
}

export interface ColumnInfo {
  id: string;
  name: string;
  dataType: string;
}

export interface ChartDataPoint {
  name: string;
  value: number;
  valuePattern?: string;
}

export interface PivotDataPoint {
  rowLabel: string;
  columnLabel: string;
  value: number;
}

export interface PivotMatrix {
  rows: string[];
  columns: string[];
  values: number[][];
  valuePattern?: string;
}

export interface ChartTypeOption {
  id: ChartType;
  label: string;
  icon: LucideIcon;
  description: string;
}

export interface AggregationOption {
  id: AggregationType;
  label: string;
  description: string;
}

export interface EditableChart {
  id: string;
  name: string;
  chartType: string;
  tableId: string;
  config: ChartFormConfig;
}

export function normalizePivotPageFilterValues(input: unknown): Record<string, string[]> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }

  const entries = Object.entries(input as Record<string, unknown>)
    .map((entry) => {
      const [columnId, rawValues] = entry;
      if (!Array.isArray(rawValues)) {
        return null;
      }

      const values = rawValues
        .filter((value): value is string => typeof value === 'string')
        .map((value) => value.trim())
        .filter(Boolean);

      if (!columnId || values.length === 0) {
        return null;
      }

      return [columnId, values] as const;
    })
    .filter((entry): entry is readonly [string, string[]] => Boolean(entry));

  return Object.fromEntries(entries);
}
