'use client';

import { Check, ChevronDown } from 'lucide-react';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import type { AggregationType, ColumnInfo, DateDisplayFormat, DateGrouping } from '../types';
import { isChartDateColumn, isChartDimensionColumn } from '../column-utils';
import { DATE_DISPLAY_OPTIONS } from '../types';
import { cn } from '@/lib/utils';

interface PieChartConfigPanelProps {
  tableId: string;
  loadingColumns: boolean;
  columns: ColumnInfo[];
  groupByColumnId: string;
  setGroupByColumnId: (value: string) => void;
  aggregation: AggregationType;
  setAggregation: (value: AggregationType) => void;
  valueColumnIds: string[];
  setValueColumnIds: (value: string[]) => void;
  dateGrouping: DateGrouping;
  setDateGrouping: (value: DateGrouping) => void;
  dateDisplayFormat: DateDisplayFormat | undefined;
  setDateDisplayFormat: (value: DateDisplayFormat | undefined) => void;
}

interface PieChartStyleControlsProps {
  innerRadius: number;
  setInnerRadius: (value: number) => void;
  showLabels: boolean;
  setShowLabels: (value: boolean) => void;
  showLegend: boolean;
  setShowLegend: (value: boolean) => void;
}

export function PieChartConfigPanel({
  tableId,
  loadingColumns,
  columns,
  groupByColumnId,
  setGroupByColumnId,
  aggregation,
  setAggregation,
  valueColumnIds,
  setValueColumnIds,
  dateGrouping,
  setDateGrouping,
  dateDisplayFormat,
  setDateDisplayFormat,
}: PieChartConfigPanelProps) {
  const textColumns = columns.filter((column) => isChartDimensionColumn(column));
  const numberColumns = columns.filter((c) => c.dataType === 'number');
  const valueColumnId = valueColumnIds[0] || '';

  const selectedGroupColumn = columns.find((c) => c.id === groupByColumnId);
  const selectedValueColumn = columns.find((c) => c.id === valueColumnId);
  const showDateGrouping = isChartDateColumn(selectedGroupColumn);

  return (
    <div className="min-w-0">
      <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
        <h3 className="mb-2 text-sm font-semibold text-foreground">Chart data</h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="min-w-0 space-y-1">
            <label className="flex min-h-4 items-center text-xs font-medium text-foreground">
              Category column
            </label>
            <CustomDropdown
              trigger={
                <button
                  type="button"
                  aria-label="Category column"
                  disabled={!tableId || loadingColumns}
                  className={cn(
                    'flex items-center justify-between w-full h-9 px-3 text-sm text-left bg-background border border-input rounded-md transition-colors',
                    !tableId || loadingColumns ? 'opacity-50 cursor-not-allowed' : 'hover:bg-card hover:border-slate-300'
                  )}
                >
                  <span className="truncate font-medium text-slate-700">
                    {!tableId ? (
                      <span className="text-muted-foreground font-normal">Select source first</span>
                    ) : loadingColumns ? (
                      <span className="text-muted-foreground font-normal">Loading...</span>
                    ) : selectedGroupColumn ? (
                      selectedGroupColumn.name
                    ) : (
                      <span className="text-muted-foreground font-normal">Choose column...</span>
                    )}
                  </span>
                  <ChevronDown className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                </button>
              }
              matchWidth={true}
              className="w-full"
            >
              <CustomDropdownContent className="max-h-[300px] overflow-y-auto p-1 w-full">
                <div className="px-2 py-1.5 text-xs font-medium text-muted-foregroundr">Text, Select & Date</div>
                {textColumns.map((col) => (
                  <CustomDropdownItem
                    key={col.id}
                    onClick={() => setGroupByColumnId(col.id)}
                    className="flex items-center justify-between"
                  >
                    <span className={cn(col.id === groupByColumnId ? 'text-primary font-semibold' : '')}>{col.name}</span>
                    {col.id === groupByColumnId && <Check className="w-4 h-4 text-primary" />}
                  </CustomDropdownItem>
                ))}
                {numberColumns.length > 0 && (
                  <>
                    <div className="h-px bg-border my-1" />
                    <div className="px-2 py-1.5 text-xs font-medium text-muted-foregroundr">Numbers</div>
                    {numberColumns.map((col) => (
                      <CustomDropdownItem
                        key={col.id}
                        onClick={() => setGroupByColumnId(col.id)}
                        className="flex items-center justify-between"
                      >
                        <span className={cn(col.id === groupByColumnId ? 'text-primary font-semibold' : '')}>{col.name}</span>
                        {col.id === groupByColumnId && <Check className="w-4 h-4 text-primary" />}
                      </CustomDropdownItem>
                    ))}
                  </>
                )}
              </CustomDropdownContent>
            </CustomDropdown>
          </div>

          <div className="min-w-0 space-y-1">
            <label className="flex min-h-4 items-center text-xs font-medium text-foreground">
              Calculation
            </label>
            <CustomDropdown
              trigger={
                <button
                  type="button"
                  aria-label="Calculation"
                  className="flex items-center justify-between w-full h-9 px-3 text-sm text-left bg-background border border-input rounded-md transition-colors hover:bg-muted"
                >
                  <span className="truncate font-medium text-slate-700">
                    {aggregation === 'count' ? 'Count of Records' : aggregation === 'sum' ? 'Sum of Values' : 'Average of Values'}
                  </span>
                  <ChevronDown className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                </button>
              }
              matchWidth={true}
              className="w-full"
            >
              <CustomDropdownContent className="p-1 w-full">
                <CustomDropdownItem onClick={() => setAggregation('count')} className="flex items-center justify-between">
                  <span className={cn(aggregation === 'count' ? 'text-primary font-semibold' : '')}>Count of Records</span>
                  {aggregation === 'count' && <Check className="w-4 h-4 text-primary" />}
                </CustomDropdownItem>
                <CustomDropdownItem onClick={() => setAggregation('sum')} className="flex items-center justify-between">
                  <span className={cn(aggregation === 'sum' ? 'text-primary font-semibold' : '')}>Sum of Values</span>
                  {aggregation === 'sum' && <Check className="w-4 h-4 text-primary" />}
                </CustomDropdownItem>
                <CustomDropdownItem onClick={() => setAggregation('avg')} className="flex items-center justify-between">
                  <span className={cn(aggregation === 'avg' ? 'text-primary font-semibold' : '')}>Average of Values</span>
                  {aggregation === 'avg' && <Check className="w-4 h-4 text-primary" />}
                </CustomDropdownItem>
              </CustomDropdownContent>
            </CustomDropdown>
          </div>

          {aggregation !== 'count' && (
            <div className="min-w-0 space-y-1">
              <label className="flex min-h-4 items-center text-xs font-medium text-foreground">
                Value column
              </label>
              <CustomDropdown
                trigger={
                  <button
                    type="button"
                    aria-label="Value column"
                    disabled={!tableId || loadingColumns}
                    className={cn(
                      'flex items-center justify-between w-full h-9 px-3 text-sm text-left bg-background border border-input rounded-md transition-colors',
                      !tableId || loadingColumns ? 'opacity-50 cursor-not-allowed' : 'hover:bg-card hover:border-slate-300'
                    )}
                  >
                    <span className="truncate font-medium text-slate-700">
                      {selectedValueColumn ? (
                        selectedValueColumn.name
                      ) : (
                        <span className="text-muted-foreground font-normal">Choose value column...</span>
                      )}
                    </span>
                    <ChevronDown className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                  </button>
                }
                matchWidth={true}
                className="w-full"
              >
                <CustomDropdownContent className="max-h-[300px] overflow-y-auto p-1 w-full">
                  {numberColumns.map((col) => (
                    <CustomDropdownItem
                      key={col.id}
                      onClick={() => setValueColumnIds([col.id])}
                      className="flex items-center justify-between"
                    >
                      <span className={cn(col.id === valueColumnId ? 'text-primary font-semibold' : '')}>{col.name}</span>
                      {col.id === valueColumnId && <Check className="w-4 h-4 text-primary" />}
                    </CustomDropdownItem>
                  ))}
                </CustomDropdownContent>
              </CustomDropdown>
            </div>
          )}

          {showDateGrouping && (
            <div className="min-w-0 space-y-1 sm:col-span-2">
              <label className="flex min-h-4 items-center text-xs font-medium text-foreground">
                Date Grouping
              </label>
              <CustomDropdown
                trigger={
                  <button
                    type="button"
                    aria-label="Date grouping"
                    className="flex items-center justify-between w-full h-9 px-3 text-sm text-left bg-background border border-input rounded-md transition-colors hover:bg-muted"
                  >
                    <span className="truncate font-medium text-slate-700">
                      {dateGrouping === 'day' ? 'By Day' : dateGrouping === 'week' ? 'By Week' : dateGrouping === 'month' ? 'By Month' : dateGrouping === 'quarter' ? 'By Quarter' : 'By Year'}
                    </span>
                    <ChevronDown className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                  </button>
                }
                matchWidth={true}
                className="w-full"
              >
                <CustomDropdownContent className="p-1 w-full">
                  <CustomDropdownItem onClick={() => setDateGrouping('day')} className="flex items-center justify-between">
                    <span className={cn(dateGrouping === 'day' ? 'text-primary font-semibold' : '')}>By Day</span>
                    {dateGrouping === 'day' && <Check className="w-4 h-4 text-primary" />}
                  </CustomDropdownItem>
                  <CustomDropdownItem onClick={() => setDateGrouping('week')} className="flex items-center justify-between">
                    <span className={cn(dateGrouping === 'week' ? 'text-primary font-semibold' : '')}>By Week</span>
                    {dateGrouping === 'week' && <Check className="w-4 h-4 text-primary" />}
                  </CustomDropdownItem>
                  <CustomDropdownItem onClick={() => setDateGrouping('month')} className="flex items-center justify-between">
                    <span className={cn(dateGrouping === 'month' ? 'text-primary font-semibold' : '')}>By Month</span>
                    {dateGrouping === 'month' && <Check className="w-4 h-4 text-primary" />}
                  </CustomDropdownItem>
                  <CustomDropdownItem onClick={() => setDateGrouping('quarter')} className="flex items-center justify-between">
                    <span className={cn(dateGrouping === 'quarter' ? 'text-primary font-semibold' : '')}>By Quarter</span>
                    {dateGrouping === 'quarter' && <Check className="w-4 h-4 text-primary" />}
                  </CustomDropdownItem>
                  <CustomDropdownItem onClick={() => setDateGrouping('year')} className="flex items-center justify-between">
                    <span className={cn(dateGrouping === 'year' ? 'text-primary font-semibold' : '')}>By Year</span>
                    {dateGrouping === 'year' && <Check className="w-4 h-4 text-primary" />}
                  </CustomDropdownItem>
                </CustomDropdownContent>
              </CustomDropdown>
            </div>
          )}

          {showDateGrouping && (
            <div className="min-w-0 space-y-1 sm:col-span-2">
              <label className="flex min-h-4 items-center text-xs font-medium text-foreground">
                Display Format
              </label>
              <CustomDropdown
                trigger={
                  <button
                    type="button"
                    aria-label="Date display format"
                    className="flex items-center justify-between w-full h-9 px-3 text-sm text-left bg-background border border-input rounded-md transition-colors hover:bg-muted"
                  >
                    <span className="truncate font-medium text-slate-700">
                      {(() => {
                        const options = DATE_DISPLAY_OPTIONS[dateGrouping];
                        const active = options.find(o => o.value === dateDisplayFormat) || options[0];
                        return <>{active.label} <span className="text-muted-foreground font-normal ml-1">({active.example})</span></>;
                      })()}
                    </span>
                    <ChevronDown className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                  </button>
                }
                matchWidth={true}
                className="w-full"
              >
                <CustomDropdownContent className="p-1 w-full">
                  {DATE_DISPLAY_OPTIONS[dateGrouping].map((option) => {
                    const isActive = dateDisplayFormat === option.value || (!dateDisplayFormat && option === DATE_DISPLAY_OPTIONS[dateGrouping][0]);
                    return (
                      <CustomDropdownItem
                        key={option.value}
                        onClick={() => setDateDisplayFormat(option.value)}
                        className="flex items-center justify-between"
                      >
                        <div className="flex flex-col">
                          <span className={cn(isActive ? 'text-primary font-semibold' : 'font-medium')}>{option.label}</span>
                          <span className="text-[10px] text-muted-foreground">{option.example}</span>
                        </div>
                        {isActive && <Check className="w-4 h-4 text-primary flex-shrink-0" />}
                      </CustomDropdownItem>
                    );
                  })}
                </CustomDropdownContent>
              </CustomDropdown>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function PieChartStyleControls({
  innerRadius,
  setInnerRadius,
  showLabels,
  setShowLabels,
  showLegend,
  setShowLegend,
}: PieChartStyleControlsProps) {
  return (
    <div className="min-w-0">
      <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
        <h4 className="mb-2 text-sm font-semibold text-foreground">Appearance</h4>
        <div className="space-y-3">
          <div className="space-y-2 sm:space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-foreground">
                Donut hole size
              </label>
              <span className="text-xs text-slate-500 font-medium tabular-nums">{innerRadius}%</span>
            </div>
            <input
              type="range"
              aria-label="Donut hole size"
              min="0"
              max="80"
              value={innerRadius}
              onChange={(e) => setInnerRadius(Number(e.target.value))}
              className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:shadow-sm hover:[&::-webkit-slider-thumb]:bg-primary-hover [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-primary [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:cursor-pointer hover:[&::-moz-range-thumb]:bg-primary-hover"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground font-medium px-0.5">
              <span>Full Pie</span>
              <span>Donut</span>
            </div>
          </div>

          <div className="h-px bg-border" />

          <div className="grid grid-cols-2 gap-3">
            <label className="flex items-center gap-2 cursor-pointer rounded-md px-1.5 py-1.5 hover:bg-muted">
              <input
                type="checkbox"
                checked={showLegend}
                onChange={(e) => setShowLegend(e.target.checked)}
                className="size-4 shrink-0 accent-primary"
              />
              <span className="text-sm font-medium text-foreground">Show Legend</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer rounded-md px-1.5 py-1.5 hover:bg-muted">
              <input
                type="checkbox"
                checked={showLabels}
                onChange={(e) => setShowLabels(e.target.checked)}
                className="size-4 shrink-0 accent-primary"
              />
              <span className="text-sm font-medium text-foreground">Show Labels</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
