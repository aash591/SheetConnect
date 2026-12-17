'use client';

import { useEffect, useMemo } from 'react';
import { BarChart3, Hash, Layers, Rows3, Table2, TrendingUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PivotChartConfigPanel, PivotChartStyleControls } from './config';
import { PIVOT_DISPLAY_OPTIONS, PivotDisplayPreview } from './display';
import { PreviewSlot } from '../PreviewSlot';
import { BarChartStyleControls } from '../bar/config';
import { LineChartStyleControls } from '../line/config';
import { createDefaultMetric, NumberCardStyleControls, PivotNumberMetricConfigPanel } from '../number/config';
import type { NumberMetric } from '../number/types';
import type {
  ColumnInfo,
  DateDisplayFormat,
  DateGrouping,
  PivotChartType,
  PivotColorScale,
  PivotDataPoint,
  PivotDisplayType,
  PivotLabelRotation,
  PivotMatrix,
  PivotValueMetric,
} from '../types';

interface StepPivotChartProps {
  /** Where to show the preview when it sits beside the controls. */
  previewTarget?: HTMLElement | null;
  tableId: string;
  chartName: string;
  setChartName: (value: string) => void;
  loadingColumns: boolean;
  columns: ColumnInfo[];
  pivotRowColumnId: string;
  setPivotRowColumnId: (value: string) => void;
  pivotColumnColumnId: string;
  setPivotColumnColumnId: (value: string) => void;
  pivotFilterColumnIds: string[];
  setPivotFilterColumnIds: (value: string[]) => void;
  pivotPageFilterValues: Record<string, string[]>;
  setPivotPageFilterValues: (value: Record<string, string[]>) => void;
  pivotFilterOptions: Record<string, string[]>;
  pivotValueMetrics: PivotValueMetric[];
  setPivotValueMetrics: (metrics: PivotValueMetric[]) => void;
  dateGrouping: DateGrouping;
  setDateGrouping: (value: DateGrouping) => void;
  dateDisplayFormat: DateDisplayFormat | undefined;
  setDateDisplayFormat: (value: DateDisplayFormat | undefined) => void;
  pivotPreviewData: PivotDataPoint[];
  pivotPreviewMatrix: PivotMatrix | null;
  loadingPreview: boolean;
  pivotDisplayType: PivotDisplayType;
  setPivotDisplayType: (value: PivotDisplayType) => void;
  pivotChartType: PivotChartType;
  setPivotChartType: (value: PivotChartType) => void;
  pivotColorScale: PivotColorScale;
  setPivotColorScale: (value: PivotColorScale) => void;
  pivotColorMin: string;
  setPivotColorMin: (value: string) => void;
  pivotColorMid: string;
  setPivotColorMid: (value: string) => void;
  pivotColorMax: string;
  setPivotColorMax: (value: string) => void;
  pivotShowCellValues: boolean;
  setPivotShowCellValues: (value: boolean) => void;
  pivotShowLegend: boolean;
  setPivotShowLegend: (value: boolean) => void;
  pivotLabelRotation: PivotLabelRotation;
  setPivotLabelRotation: (value: PivotLabelRotation) => void;
  pivotShowTableWithNumber: boolean;
  setPivotShowTableWithNumber: (value: boolean) => void;
  pivotColumnTitles: Record<string, string>;
  setPivotColumnTitles: (value: Record<string, string>) => void;
  pivotFilters: { columns?: string[]; rows?: string[] };
  setPivotFilters: (value: { columns?: string[]; rows?: string[] }) => void;
  barOrientation: 'vertical' | 'horizontal';
  setBarOrientation: (value: 'vertical' | 'horizontal') => void;
  barLayout: 'single' | 'grouped' | 'stacked';
  setBarLayout: (value: 'single' | 'grouped' | 'stacked') => void;
  showDataLabels: boolean;
  setShowDataLabels: (value: boolean) => void;
  showLegend: boolean;
  setShowLegend: (value: boolean) => void;
  barBorderRadius: number;
  setBarBorderRadius: (value: number) => void;
  showGrid: boolean;
  setShowGrid: (value: boolean) => void;
  showXAxis: boolean;
  setShowXAxis: (value: boolean) => void;
  showYAxis: boolean;
  setShowYAxis: (value: boolean) => void;
  xAxisLabel: string;
  setXAxisLabel: (value: string) => void;
  yAxisLabel: string;
  setYAxisLabel: (value: string) => void;
  lineVariant: 'line' | 'area';
  setLineVariant: (value: 'line' | 'area') => void;
  lineCurve: 'linear' | 'monotone' | 'step';
  setLineCurve: (value: 'linear' | 'monotone' | 'step') => void;
  lineWidth: number;
  setLineWidth: (value: number) => void;
  lineColor: string;
  setLineColor: (value: string) => void;
  lineShowDots: boolean;
  setLineShowDots: (value: boolean) => void;
  lineDotSize: number;
  setLineDotSize: (value: number) => void;
  lineAreaOpacity: number;
  setLineAreaOpacity: (value: number) => void;
  // Number card options
  numberValueColor: string;
  setNumberValueColor: (value: string) => void;
  numberLabelPosition: 'above' | 'below' | 'hidden';
  setNumberLabelPosition: (value: 'above' | 'below' | 'hidden') => void;
  numberPrefix: string;
  setNumberPrefix: (value: string) => void;
  numberSuffix: string;
  setNumberSuffix: (value: string) => void;
  numberFormat: 'full' | 'compact';
  setNumberFormat: (value: 'full' | 'compact') => void;
  numberMetrics: NumberMetric[];
  setNumberMetrics: (metrics: NumberMetric[]) => void;
  numberLayout: 'stacked' | 'grid' | 'inline';
  setNumberLayout: (value: 'stacked' | 'grid' | 'inline') => void;
}

export function StepPivotChart({
  previewTarget,
  tableId,
  chartName,
  setChartName,
  loadingColumns,
  columns,
  pivotRowColumnId,
  setPivotRowColumnId,
  pivotColumnColumnId,
  setPivotColumnColumnId,
  pivotFilterColumnIds,
  setPivotFilterColumnIds,
  pivotPageFilterValues,
  setPivotPageFilterValues,
  pivotFilterOptions,
  pivotValueMetrics,
  setPivotValueMetrics,
  dateGrouping,
  setDateGrouping,
  dateDisplayFormat,
  setDateDisplayFormat,
  pivotPreviewData,
  pivotPreviewMatrix,
  loadingPreview,
  pivotDisplayType,
  setPivotDisplayType,
  pivotChartType,
  setPivotChartType,
  pivotColorScale,
  setPivotColorScale,
  pivotColorMin,
  setPivotColorMin,
  pivotColorMid,
  setPivotColorMid,
  pivotColorMax,
  setPivotColorMax,
  pivotShowCellValues,
  setPivotShowCellValues,
  pivotShowLegend,
  setPivotShowLegend,
  pivotLabelRotation,
  setPivotLabelRotation,
  pivotShowTableWithNumber,
  setPivotShowTableWithNumber,
  pivotColumnTitles,
  setPivotColumnTitles,
  pivotFilters,
  setPivotFilters,
  barOrientation,
  setBarOrientation,
  barLayout,
  setBarLayout,
  showDataLabels,
  setShowDataLabels,
  showLegend,
  setShowLegend,
  barBorderRadius,
  setBarBorderRadius,
  showGrid,
  setShowGrid,
  showXAxis,
  setShowXAxis,
  showYAxis,
  setShowYAxis,
  xAxisLabel,
  setXAxisLabel,
  yAxisLabel,
  setYAxisLabel,
  lineVariant,
  setLineVariant,
  lineCurve,
  setLineCurve,
  lineWidth,
  setLineWidth,
  lineColor,
  setLineColor,
  lineShowDots,
  setLineShowDots,
  lineDotSize,
  setLineDotSize,
  lineAreaOpacity,
  setLineAreaOpacity,
  numberValueColor,
  setNumberValueColor,
  numberLabelPosition,
  setNumberLabelPosition,
  numberPrefix,
  setNumberPrefix,
  numberSuffix,
  setNumberSuffix,
  numberFormat,
  setNumberFormat,
  numberMetrics,
  setNumberMetrics,
  numberLayout,
  setNumberLayout,
}: StepPivotChartProps) {
  const handleDisplayChange = (value: PivotDisplayType) => {
    setPivotDisplayType(value);
    if (value === 'table' || value === 'heatmap') {
      setPivotChartType(value);
    }
    if (value === 'bar' && barLayout === 'single') {
      setBarLayout('grouped');
    }
  };

  const pivotColumnOptions = useMemo(() => {
    if (pivotPreviewMatrix?.columns?.length) return pivotPreviewMatrix.columns;
    return Array.from(
      new Set(
        pivotPreviewData
          .map((point) => String(point.columnLabel || '').trim())
          .filter(Boolean)
      )
    );
  }, [pivotPreviewData, pivotPreviewMatrix]);

  useEffect(() => {
    if (pivotDisplayType !== 'number') return;
    if (numberMetrics.length > 0) return;
    setNumberMetrics([
      createDefaultMetric({
        color: numberValueColor,
        prefix: numberPrefix,
        suffix: numberSuffix,
      }),
    ]);
  }, [pivotDisplayType, numberMetrics, setNumberMetrics, numberValueColor, numberPrefix, numberSuffix]);

  const handleMetricLabelChange = (metricId: string, label: string) => {
    setNumberMetrics(numberMetrics.map((metric) => (
      metric.id === metricId ? { ...metric, label } : metric
    )));
  };

  const displayTypePanel = (
    <div className="min-w-0">
      <div className="space-y-2.5 rounded-lg border border-border bg-card p-3">
        <div className="flex items-center gap-2">
          <h4 className="text-sm font-semibold text-foreground">Appearance</h4>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-3 2xl:grid-cols-6 gap-1.5">
          {PIVOT_DISPLAY_OPTIONS.map((option) => {
            const Icon = option.icon;
            const active = pivotDisplayType === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => handleDisplayChange(option.id)}
                title={option.description}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 transition-colors',
                  active
                    ? 'border-primary bg-primary/5 shadow-sm'
                    : 'border-slate-200 hover:border-slate-300 bg-card'
                )}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                <span className={cn('text-[10px] font-semibold leading-tight text-center', active ? 'text-primary' : 'text-slate-600')}>
                  {option.label}
                </span>
              </button>
            );
          })}
        </div>

        {pivotDisplayType === 'bar' && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wide flex items-center gap-1"><Rows3 className="w-3 h-3 text-slate-500" />Orient.</span>
              <div className="flex bg-card rounded-lg p-0.5 border border-slate-200">
                <button type="button" onClick={() => setBarOrientation('vertical')} className={cn('px-2 h-6 rounded-md text-[10px] font-bold uppercase tracking-wide transition-all', barOrientation === 'vertical' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50')}>V</button>
                <button type="button" onClick={() => setBarOrientation('horizontal')} className={cn('px-2 h-6 rounded-md text-[10px] font-bold uppercase tracking-wide transition-all', barOrientation === 'horizontal' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50')}>H</button>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wide flex items-center gap-1"><Layers className="w-3 h-3 text-slate-500" />Series</span>
              <div className="flex bg-card rounded-lg p-0.5 border border-slate-200">
                <button type="button" onClick={() => setBarLayout('grouped')} className={cn('px-2 h-6 rounded-md text-[10px] font-bold uppercase tracking-wide transition-all', barLayout === 'grouped' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50')}>Group</button>
                <button type="button" onClick={() => setBarLayout('stacked')} className={cn('px-2 h-6 rounded-md text-[10px] font-bold uppercase tracking-wide transition-all', barLayout === 'stacked' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50')}>Stack</button>
              </div>
            </div>
          </div>
        )}

        {pivotDisplayType === 'line' && (
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-2 text-[11px] text-slate-600 flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
            Plots one line per pivot value series (column/aggregation).
          </div>
        )}

        {pivotDisplayType === 'number' && (
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-2 text-[11px] text-slate-600 flex items-center gap-1.5">
            <Hash className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
            Uses pivot values for number cards.
          </div>
        )}

        {(pivotDisplayType === 'bar' || pivotDisplayType === 'line') && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
            <div>
              <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wide block">
                Dashboard Table Visibility
              </span>
              <p className="mt-1 text-[11px] text-slate-500">
                The pivot table always stays visible in the editor. This toggle only affects the dashboard chart.
              </p>
            </div>

            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-card px-3 py-2 cursor-pointer">
              <span className="text-xs font-medium text-slate-700">Show pivot table on dashboard</span>
              <input
                type="checkbox"
                checked={pivotShowTableWithNumber}
                onChange={(event) => setPivotShowTableWithNumber(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary focus:ring-offset-0 cursor-pointer"
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      <PivotChartConfigPanel
        tableId={tableId}
        loadingColumns={loadingColumns}
        columns={columns}
        pivotRowColumnId={pivotRowColumnId}
        setPivotRowColumnId={setPivotRowColumnId}
        pivotColumnColumnId={pivotColumnColumnId}
        setPivotColumnColumnId={setPivotColumnColumnId}
        pivotFilterColumnIds={pivotFilterColumnIds}
        setPivotFilterColumnIds={setPivotFilterColumnIds}
        pivotValueMetrics={pivotValueMetrics}
        setPivotValueMetrics={setPivotValueMetrics}
        dateGrouping={dateGrouping}
        setDateGrouping={setDateGrouping}
        dateDisplayFormat={dateDisplayFormat}
        setDateDisplayFormat={setDateDisplayFormat}
      />

      <PreviewSlot target={previewTarget}>
        <PivotDisplayPreview
          pivotData={pivotPreviewData}
          pivotMatrix={pivotPreviewMatrix}
          loadingPreview={loadingPreview}
          chartName={chartName}
          pivotDisplayType={pivotDisplayType}
          pivotChartType={pivotChartType}
          pivotColorScale={pivotColorScale}
          pivotColorMin={pivotColorMin}
          pivotColorMid={pivotColorMid}
          pivotColorMax={pivotColorMax}
          pivotShowCellValues={pivotShowCellValues}
          pivotShowLegend={pivotShowLegend}
          pivotLabelRotation={pivotLabelRotation}
          pivotShowTableWithNumber={true}
          pivotColumnTitles={pivotColumnTitles}
          onColumnTitleChange={setPivotColumnTitles}
          pivotFilters={pivotFilters}
          onFiltersChange={setPivotFilters}
          pivotFilterColumnIds={pivotFilterColumnIds}
          pivotPageFilterValues={pivotPageFilterValues}
          onPageFilterValuesChange={setPivotPageFilterValues}
          pivotFilterOptions={pivotFilterOptions}
          columns={columns}
          barOrientation={barOrientation}
          barLayout={barLayout}
          showDataLabels={showDataLabels}
          showLegend={showLegend}
          barBorderRadius={barBorderRadius}
          showGrid={showGrid}
          showXAxis={showXAxis}
          showYAxis={showYAxis}
          xAxisLabel={xAxisLabel}
          setXAxisLabel={setXAxisLabel}
          yAxisLabel={yAxisLabel}
          setYAxisLabel={setYAxisLabel}
          lineVariant={lineVariant}
          lineCurve={lineCurve}
          lineWidth={lineWidth}
          lineColor={lineColor}
          lineShowDots={lineShowDots}
          lineDotSize={lineDotSize}
          lineAreaOpacity={lineAreaOpacity}
          numberValueColor={numberValueColor}
          numberLabelPosition={numberLabelPosition}
          numberPrefix={numberPrefix}
          numberSuffix={numberSuffix}
          numberFormat={numberFormat}
          numberMetrics={numberMetrics}
          numberLayout={numberLayout}
          onChartNameChange={setChartName}
          onMetricLabelChange={handleMetricLabelChange}
          className={previewTarget ? 'my-0 px-0 sm:my-0 sm:px-0' : 'my-0 max-h-[70vh] overflow-y-auto px-0 sm:my-0 sm:px-0'}
        />
      </PreviewSlot>

      {displayTypePanel}

      {pivotDisplayType === 'number' && (
        <PivotNumberMetricConfigPanel
          metrics={numberMetrics}
          setMetrics={setNumberMetrics}
          pivotColumns={pivotColumnOptions}
          defaultColor={numberValueColor}
          defaultPrefix={numberPrefix}
          defaultSuffix={numberSuffix}
        />
      )}

      <PivotChartStyleControls
        pivotChartType={pivotDisplayType === 'heatmap' ? 'heatmap' : 'table'}
        setPivotChartType={setPivotChartType}
        pivotColorScale={pivotColorScale}
        setPivotColorScale={setPivotColorScale}
        pivotColorMin={pivotColorMin}
        setPivotColorMin={setPivotColorMin}
        pivotColorMid={pivotColorMid}
        setPivotColorMid={setPivotColorMid}
        pivotColorMax={pivotColorMax}
        setPivotColorMax={setPivotColorMax}
        pivotShowCellValues={pivotShowCellValues}
        setPivotShowCellValues={setPivotShowCellValues}
        pivotShowLegend={pivotShowLegend}
        setPivotShowLegend={setPivotShowLegend}
        pivotLabelRotation={pivotLabelRotation}
        setPivotLabelRotation={setPivotLabelRotation}
      />

      {pivotDisplayType === 'bar' && (
        <BarChartStyleControls
          barOrientation={barOrientation}
          setBarOrientation={setBarOrientation}
          showDataLabels={showDataLabels}
          setShowDataLabels={setShowDataLabels}
          showLegend={showLegend}
          setShowLegend={setShowLegend}
          barBorderRadius={barBorderRadius}
          setBarBorderRadius={setBarBorderRadius}
          showGrid={showGrid}
          setShowGrid={setShowGrid}
          showXAxis={showXAxis}
          setShowXAxis={setShowXAxis}
          showYAxis={showYAxis}
          setShowYAxis={setShowYAxis}
          xAxisLabel={xAxisLabel}
          setXAxisLabel={setXAxisLabel}
          yAxisLabel={yAxisLabel}
          setYAxisLabel={setYAxisLabel}
        />
      )}

      {pivotDisplayType === 'line' && (
        <LineChartStyleControls
          lineVariant={lineVariant}
          setLineVariant={setLineVariant}
          lineCurve={lineCurve}
          setLineCurve={setLineCurve}
          lineWidth={lineWidth}
          setLineWidth={setLineWidth}
          lineColor={lineColor}
          setLineColor={setLineColor}
          lineShowDots={lineShowDots}
          setLineShowDots={setLineShowDots}
          lineDotSize={lineDotSize}
          setLineDotSize={setLineDotSize}
          lineAreaOpacity={lineAreaOpacity}
          setLineAreaOpacity={setLineAreaOpacity}
          showLegend={showLegend}
          setShowLegend={setShowLegend}
          showGrid={showGrid}
          setShowGrid={setShowGrid}
          showDataLabels={showDataLabels}
          setShowDataLabels={setShowDataLabels}
          showXAxis={showXAxis}
          setShowXAxis={setShowXAxis}
          showYAxis={showYAxis}
          setShowYAxis={setShowYAxis}
          xAxisLabel={xAxisLabel}
          setXAxisLabel={setXAxisLabel}
          yAxisLabel={yAxisLabel}
          setYAxisLabel={setYAxisLabel}
        />
      )}

      {pivotDisplayType === 'number' && (
        <NumberCardStyleControls
          numberLabelPosition={numberLabelPosition}
          setNumberLabelPosition={setNumberLabelPosition}
          numberFormat={numberFormat}
          setNumberFormat={setNumberFormat}
          numberLayout={numberLayout}
          setNumberLayout={setNumberLayout}
          pivotShowTableWithNumber={pivotShowTableWithNumber}
          setPivotShowTableWithNumber={setPivotShowTableWithNumber}
        />
      )}
    </div>
  );
}
