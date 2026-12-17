'use client';

import { useState, useMemo } from 'react';
import { Check, ChevronDown, Plus, Trash2, GripVertical, Pencil } from 'lucide-react';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { ColorPicker } from '@/components/ui/ColorPicker';
import type { AggregationType, ColumnInfo } from '../types';
import type { NumberMetric, NumberMetricAggregation } from './types';
import { cn } from '@/lib/utils';

interface NumberCardConfigPanelProps {
  tableId: string;
  loadingColumns: boolean;
  columns: ColumnInfo[];
  metrics: NumberMetric[];
  setMetrics: (metrics: NumberMetric[]) => void;
}

interface NumberMetricListLabels {
  addMetricButton: string;
  countAggregationOption: string;
  countDistinctAggregationOption: string;
  sumAggregationOption: string;
  avgAggregationOption: string;
  allSelectionOption: string;
  noSourceSelection: string;
  loadingSelection: string;
  numericSelectionPlaceholder: string;
  countAutoLabelFallback: string;
}

export interface NumberMetricListEditorProps {
  metrics: NumberMetric[];
  setMetrics: (metrics: NumberMetric[]) => void;
  columns: ColumnInfo[];
  loadingColumns?: boolean;
  sourceEnabled?: boolean;
  /** When true, the "All" option is shown for sum/avg too (not just count). Useful for pivot. */
  allowAllOption?: boolean;
  defaultMetricOverrides?: Partial<NumberMetric>;
  labels?: Partial<NumberMetricListLabels>;
  className?: string;
}

const AGGREGATION_LABELS: Record<NumberMetricAggregation, string> = {
  count: 'Count',
  countDistinct: 'Unique',
  sum: 'Sum',
  avg: 'Average',
};

const DEFAULT_METRIC_LIST_LABELS: NumberMetricListLabels = {
  addMetricButton: 'Add Metric',
  countAggregationOption: 'Count of Records',
  countDistinctAggregationOption: 'Count Unique Values',
  sumAggregationOption: 'Sum of Values',
  avgAggregationOption: 'Average of Values',
  allSelectionOption: 'All Records',
  noSourceSelection: 'Select source first',
  loadingSelection: 'Loading...',
  numericSelectionPlaceholder: 'Choose numeric column...',
  countAutoLabelFallback: 'Total Records',
};

const AGGREGATIONS: NumberMetricAggregation[] = ['count', 'countDistinct', 'sum', 'avg'];

let _metricId = 0;
function nextMetricId() {
  return `metric_${Date.now()}_${++_metricId}`;
}

export function createDefaultMetric(overrides?: Partial<NumberMetric>): NumberMetric {
  return {
    id: nextMetricId(),
    aggregation: 'count',
    valueColumnId: '',
    label: '',
    color: '#0F172A',
    prefix: '',
    suffix: '',
    ...overrides,
  };
}

export function NumberMetricListEditor({
  metrics,
  setMetrics,
  columns,
  loadingColumns = false,
  sourceEnabled = true,
  allowAllOption = false,
  defaultMetricOverrides,
  labels,
  className,
}: NumberMetricListEditorProps) {
  const resolvedLabels: NumberMetricListLabels = {
    ...DEFAULT_METRIC_LIST_LABELS,
    ...labels,
  };

  const updateMetric = (id: string, patch: Partial<NumberMetric>) => {
    setMetrics(metrics.map((metric) => (metric.id === id ? { ...metric, ...patch } : metric)));
  };

  const addMetric = () => {
    setMetrics([...metrics, createDefaultMetric(defaultMetricOverrides)]);
  };

  const removeMetric = (id: string) => {
    if (metrics.length <= 1) return;
    setMetrics(metrics.filter((metric) => metric.id !== id));
  };

  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-foreground">
          Metrics
        </span>
        <button
          type="button"
          onClick={addMetric}
          disabled={!sourceEnabled}
          className={cn(
            'inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg border transition-all',
            sourceEnabled
              ? 'text-primary border-primary/30 bg-primary/5 hover:bg-primary/10'
              : 'text-muted-foreground border-slate-200 bg-slate-50 cursor-not-allowed'
          )}
        >
          <Plus className="w-3 h-3" />
          {resolvedLabels.addMetricButton}
        </button>
      </div>

      {metrics.map((metric, index) => (
        <MetricRow
          key={metric.id}
          metric={metric}
          index={index}
          columns={columns}
          loadingColumns={loadingColumns}
          sourceEnabled={sourceEnabled}
          allowAllOption={allowAllOption}
          canRemove={metrics.length > 1}
          labels={resolvedLabels}
          onUpdate={(patch) => updateMetric(metric.id, patch)}
          onRemove={() => removeMetric(metric.id)}
        />
      ))}
    </div>
  );
}

export function NumberCardConfigPanel({
  tableId,
  loadingColumns,
  columns,
  metrics,
  setMetrics,
}: NumberCardConfigPanelProps) {

  return (
    <div className="min-w-0">
      <div className="space-y-4 rounded-lg border border-border bg-card p-3 sm:p-4">
        <NumberMetricListEditor
          metrics={metrics}
          setMetrics={setMetrics}
          columns={columns}
          loadingColumns={loadingColumns}
          sourceEnabled={Boolean(tableId)}
        />
      </div>
    </div>
  );
}

function MetricRow({
  metric,
  index,
  columns,
  loadingColumns,
  sourceEnabled,
  allowAllOption,
  canRemove,
  labels,
  onUpdate,
  onRemove,
}: {
  metric: NumberMetric;
  index: number;
  columns: ColumnInfo[];
  loadingColumns: boolean;
  sourceEnabled: boolean;
  allowAllOption: boolean;
  canRemove: boolean;
  labels: NumberMetricListLabels;
  onUpdate: (patch: Partial<NumberMetric>) => void;
  onRemove: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const selectedColumn = columns.find((column) => column.id === metric.valueColumnId);
  const isCountLike = metric.aggregation === 'count' || metric.aggregation === 'countDistinct';
  const showAllOption = (metric.aggregation === 'count') || allowAllOption;
  const numericColumns = columns.filter((column) => column.dataType === 'number');
  const selectableColumns = isCountLike ? columns : numericColumns;
  const isSelectedColumnNumeric = selectedColumn?.dataType === 'number';
  const hasValidSelection = isCountLike
    ? Boolean(selectedColumn)
    : Boolean(selectedColumn && isSelectedColumnNumeric);
  const selectedColumnName = hasValidSelection && selectedColumn ? selectedColumn.name : '';
  const canOpenColumnSelection = sourceEnabled && !loadingColumns && (showAllOption || selectableColumns.length > 0);

  const autoLabel = isCountLike
    ? (selectedColumnName
      ? `${metric.aggregation === 'countDistinct' ? 'Unique' : 'Count of'} ${selectedColumnName}`
      : labels.countAutoLabelFallback)
    : selectedColumnName
      ? `${AGGREGATION_LABELS[metric.aggregation]} of ${selectedColumnName}`
      : (allowAllOption && !metric.valueColumnId)
        ? `${AGGREGATION_LABELS[metric.aggregation]} of All`
        : 'Metric';

  return (
    <div className="bg-card rounded-xl border border-slate-200/80 shadow-sm overflow-hidden transition-all hover:border-slate-300">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <div className="flex items-center gap-1 text-muted-foreground flex-shrink-0">
          <GripVertical className="w-3.5 h-3.5" />
          <span className="text-[10px] font-bold tabular-nums w-4 text-center">{index + 1}</span>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="w-5 h-5 rounded-md border border-slate-200 flex-shrink-0 shadow-sm transition-transform hover:scale-110"
          style={{ backgroundColor: metric.color }}
          title="Customize metric"
        />

        <CustomDropdown
          trigger={(
            <button
              type="button"
              className="h-7 px-2 text-[11px] font-semibold bg-slate-50 border border-slate-200 rounded-lg hover:bg-card hover:border-slate-300 transition-all focus:outline-none focus:ring-0 flex items-center gap-1 flex-shrink-0"
            >
              {AGGREGATION_LABELS[metric.aggregation]}
              <ChevronDown className="h-3 w-3 text-muted-foreground" />
            </button>
          )}
          className="w-[180px]"
          matchWidth={false}
        >
          <CustomDropdownContent className="p-1">
            {AGGREGATIONS.map((aggregation) => (
              <CustomDropdownItem
                key={aggregation}
                onClick={() => {
                  const currentSelectedColumn = columns.find((column) => column.id === metric.valueColumnId);
                  const shouldClearColumn = (aggregation === 'sum' || aggregation === 'avg') && currentSelectedColumn?.dataType !== 'number';
                  onUpdate({
                    aggregation: aggregation as AggregationType,
                    ...(shouldClearColumn ? { valueColumnId: '' } : {}),
                  });
                }}
                className="flex items-center justify-between text-xs"
              >
                <span className={cn(metric.aggregation === aggregation ? 'text-primary font-semibold' : '')}>
                  {aggregation === 'count'
                    ? labels.countAggregationOption
                    : aggregation === 'countDistinct'
                      ? labels.countDistinctAggregationOption
                      : aggregation === 'sum'
                        ? labels.sumAggregationOption
                        : labels.avgAggregationOption}
                </span>
                {metric.aggregation === aggregation && <Check className="w-3.5 h-3.5 text-primary" />}
              </CustomDropdownItem>
            ))}
          </CustomDropdownContent>
        </CustomDropdown>

        <CustomDropdown
          trigger={(
            <button
              type="button"
              disabled={!canOpenColumnSelection}
              className={cn(
                'h-7 px-2 text-[11px] font-medium bg-slate-50 border border-slate-200 rounded-lg transition-all focus:outline-none focus:ring-0 flex items-center gap-1 min-w-0 max-w-[220px]',
                !canOpenColumnSelection ? 'opacity-50 cursor-not-allowed' : 'hover:bg-card hover:border-slate-300'
              )}
            >
              <span className="truncate">
                {!sourceEnabled
                  ? labels.noSourceSelection
                  : loadingColumns
                    ? labels.loadingSelection
                    : selectedColumnName
                      ? selectedColumnName
                      : showAllOption && !metric.valueColumnId
                        ? labels.allSelectionOption
                        : !showAllOption && !selectedColumnName
                          ? labels.numericSelectionPlaceholder
                          : labels.allSelectionOption}
              </span>
              <ChevronDown className="h-3 w-3 text-muted-foreground flex-shrink-0" />
            </button>
          )}
          className="w-[260px]"
          matchWidth={false}
        >
          <CustomDropdownContent className="max-h-[240px] overflow-y-auto p-1">
            {showAllOption && (
              <CustomDropdownItem
                onClick={() => onUpdate({ valueColumnId: '' })}
                className="flex items-center justify-between text-xs"
              >
                <span className={cn(metric.valueColumnId === '' ? 'text-primary font-semibold' : '')}>
                  {labels.allSelectionOption}
                </span>
                {metric.valueColumnId === '' && <Check className="w-3.5 h-3.5 text-primary" />}
              </CustomDropdownItem>
            )}
            {selectableColumns.map((column) => (
              <CustomDropdownItem
                key={column.id}
                onClick={() => onUpdate({ valueColumnId: column.id })}
                className="flex items-center justify-between text-xs"
              >
                <span className={cn(column.id === metric.valueColumnId ? 'text-primary font-semibold' : '')}>
                  {column.name}
                </span>
                {column.id === metric.valueColumnId && <Check className="w-3.5 h-3.5 text-primary" />}
              </CustomDropdownItem>
            ))}
          </CustomDropdownContent>
        </CustomDropdown>

        <div className="flex-1 min-w-0">
          <span className="text-[11px] text-muted-foreground truncate block">
            {metric.label || autoLabel}
          </span>
        </div>

        <div className="flex items-center gap-0.5 flex-shrink-0">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className={cn(
              'w-7 h-7 rounded-lg flex items-center justify-center transition-all',
              expanded ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-slate-100 hover:text-slate-600'
            )}
            title="Edit styling"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          {canRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-red-50 hover:text-status-red transition-all"
              title="Remove metric"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="px-4 pb-3 pt-1 border-t border-slate-100 bg-slate-50/50 space-y-3 animate-in slide-in-from-top-1 duration-200">
          <ColorPicker
            value={metric.color}
            onChange={(value) => onUpdate({ color: value })}
            label="Color"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Prefix</label>
              <input
                type="text"
                value={metric.prefix}
                onChange={(event) => onUpdate({ prefix: event.target.value })}
                placeholder="e.g. $"
                className="w-full h-8 px-2 text-xs bg-card border border-slate-200 rounded-lg focus:outline-none focus:border-slate-300 transition-all"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Suffix</label>
              <input
                type="text"
                value={metric.suffix}
                onChange={(event) => onUpdate({ suffix: event.target.value })}
                placeholder="e.g. %"
                className="w-full h-8 px-2 text-xs bg-card border border-slate-200 rounded-lg focus:outline-none focus:border-slate-300 transition-all"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface NumberCardStyleControlsProps {
  numberLabelPosition: 'above' | 'below' | 'hidden';
  setNumberLabelPosition: (value: 'above' | 'below' | 'hidden') => void;
  numberFormat: 'full' | 'compact';
  setNumberFormat: (value: 'full' | 'compact') => void;
  numberLayout: 'stacked' | 'grid' | 'inline';
  setNumberLayout: (value: 'stacked' | 'grid' | 'inline') => void;
  pivotShowTableWithNumber?: boolean;
  setPivotShowTableWithNumber?: (value: boolean) => void;
}

export function NumberCardStyleControls({
  numberLabelPosition,
  setNumberLabelPosition,
  numberFormat,
  setNumberFormat,
  numberLayout,
  setNumberLayout,
  pivotShowTableWithNumber,
  setPivotShowTableWithNumber,
}: NumberCardStyleControlsProps) {
  const showPivotToggle = pivotShowTableWithNumber !== undefined && setPivotShowTableWithNumber !== undefined;

  return (
    <div className="min-w-0">
      <div className="space-y-3 rounded-lg border border-border bg-card p-3">
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-xs font-medium text-foreground">Display</h4>
          <span className="text-[10px] text-muted-foreground">Compact controls</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground block">Layout</span>
            <div className="flex bg-slate-100 rounded-xl p-0.5 w-full">
              {[
                { id: 'stacked', label: 'Stacked' },
                { id: 'grid', label: 'Grid' },
                { id: 'inline', label: 'Row' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setNumberLayout(opt.id as 'stacked' | 'grid' | 'inline')}
                  className={cn(
                    'flex-1 h-6 rounded-lg text-[11px] font-medium transition-all',
                    numberLayout === opt.id
                      ? 'bg-primary-soft text-primary'
                      : 'text-slate-500 hover:text-slate-700'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground block">Number Format</span>
            <div className="flex bg-slate-100 rounded-xl p-0.5 w-full">
              {(['full', 'compact'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setNumberFormat(fmt)}
                  className={cn(
                    'flex-1 h-6 rounded-lg text-[11px] font-medium transition-all',
                    numberFormat === fmt
                      ? 'bg-primary-soft text-primary'
                      : 'text-slate-500 hover:text-slate-700'
                  )}
                >
                  {fmt === 'full' ? '1,234' : '1.2K'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 sm:col-span-2">
            <span className="text-xs font-medium text-muted-foreground block">Label Position</span>
            <div className="flex bg-slate-100 rounded-xl p-0.5 w-full">
              {(['above', 'below', 'hidden'] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => setNumberLabelPosition(pos)}
                  className={cn(
                    'flex-1 h-6 rounded-lg text-[11px] font-medium transition-all capitalize',
                    numberLabelPosition === pos
                      ? 'bg-primary-soft text-primary'
                      : 'text-slate-500 hover:text-slate-700'
                  )}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>

          {showPivotToggle && (
            <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-medium text-muted-foreground block">Dashboard Table</span>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Editor always shows the pivot table.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <span>Show on dashboard</span>
                  <input
                    type="checkbox"
                    checked={Boolean(pivotShowTableWithNumber)}
                    onChange={(event) => setPivotShowTableWithNumber!(event.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary focus:ring-offset-0 cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface PivotNumberMetricConfigPanelProps {
  metrics: NumberMetric[];
  setMetrics: (metrics: NumberMetric[]) => void;
  pivotColumns: string[];
  defaultColor?: string;
  defaultPrefix?: string;
  defaultSuffix?: string;
}

export function PivotNumberMetricConfigPanel({
  metrics,
  setMetrics,
  pivotColumns,
  defaultColor = '#0F172A',
  defaultPrefix = '',
  defaultSuffix = '',
}: PivotNumberMetricConfigPanelProps) {
  const pivotColumnOptions = useMemo<ColumnInfo[]>(() => (
    pivotColumns.map((pivotColumn) => ({
      id: pivotColumn,
      name: pivotColumn,
      dataType: 'number',
    }))
  ), [pivotColumns]);

  return (
    <div className="min-w-0">
      <div className="space-y-3 rounded-lg border border-border bg-card p-3 sm:p-4">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">Pivot Number Metrics</h4>
          <p className="text-xs text-slate-500 mt-0.5">
            Build one or multiple cards from the pivot table using all columns or a single pivot column.
          </p>
        </div>

        <NumberMetricListEditor
          metrics={metrics}
          setMetrics={setMetrics}
          columns={pivotColumnOptions}
          sourceEnabled={true}
          allowAllOption={true}
          defaultMetricOverrides={{
            color: defaultColor,
            prefix: defaultPrefix,
            suffix: defaultSuffix,
          }}
          labels={{
            countAggregationOption: 'Count of Cells',
            allSelectionOption: 'All Pivot Columns',
            numericSelectionPlaceholder: 'Choose pivot column...',
            countAutoLabelFallback: 'Count of All Columns',
          }}
        />
      </div>
    </div>
  );
}
