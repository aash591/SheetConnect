'use client';

import { BarChartConfigPanel, BarChartStyleControls } from './config';
import { BarChartPreview } from './preview';
import { PreviewSlot } from '../PreviewSlot';
import type { ChartDataPoint, ColumnInfo, AggregationType, DateDisplayFormat, DateGrouping } from '../types';

interface StepBarChartProps {
  /** Where to show the preview when it sits beside the controls. */
  previewTarget?: HTMLElement | null;
  tableId: string;
  chartName: string;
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
  previewData: ChartDataPoint[];
  loadingPreview: boolean;
  barOrientation: 'vertical' | 'horizontal';
  setBarOrientation: (value: 'vertical' | 'horizontal') => void;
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
}

export function StepBarChart({
  previewTarget,
  tableId,
  chartName,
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
  previewData,
  loadingPreview,
  barOrientation,
  setBarOrientation,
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
}: StepBarChartProps) {
  return (
    <div className="space-y-3">
      <BarChartConfigPanel
        tableId={tableId}
        loadingColumns={loadingColumns}
        columns={columns}
        groupByColumnId={groupByColumnId}
        setGroupByColumnId={setGroupByColumnId}
        aggregation={aggregation}
        setAggregation={setAggregation}
        valueColumnIds={valueColumnIds}
        setValueColumnIds={setValueColumnIds}
        dateGrouping={dateGrouping}
        setDateGrouping={setDateGrouping}
        dateDisplayFormat={dateDisplayFormat}
        setDateDisplayFormat={setDateDisplayFormat}
      />

      <PreviewSlot target={previewTarget}>
        <BarChartPreview
          previewData={previewData}
          loadingPreview={loadingPreview}
          chartName={chartName}
          barOrientation={barOrientation}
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
          containerHeight={400}
          className="my-0 px-0 sm:my-0 sm:px-0"
        />
      </PreviewSlot>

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
    </div>
  );
}
