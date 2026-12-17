'use client';

import { LineChartConfigPanel, LineChartStyleControls } from './config';
import { LineChartPreview } from './preview';
import { PreviewSlot } from '../PreviewSlot';
import type { AggregationType, ChartDataPoint, ColumnInfo, DateDisplayFormat, DateGrouping } from '../types';

interface StepLineChartProps {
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
  showLegend: boolean;
  setShowLegend: (value: boolean) => void;
  showGrid: boolean;
  setShowGrid: (value: boolean) => void;
  showDataLabels: boolean;
  setShowDataLabels: (value: boolean) => void;
  showXAxis: boolean;
  setShowXAxis: (value: boolean) => void;
  showYAxis: boolean;
  setShowYAxis: (value: boolean) => void;
  xAxisLabel: string;
  setXAxisLabel: (value: string) => void;
  yAxisLabel: string;
  setYAxisLabel: (value: string) => void;
}

export function StepLineChart({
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
  showLegend,
  setShowLegend,
  showGrid,
  setShowGrid,
  showDataLabels,
  setShowDataLabels,
  showXAxis,
  setShowXAxis,
  showYAxis,
  setShowYAxis,
  xAxisLabel,
  setXAxisLabel,
  yAxisLabel,
  setYAxisLabel,
}: StepLineChartProps) {
  return (
    <div className="space-y-3">
      <LineChartConfigPanel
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
        <LineChartPreview
          previewData={previewData}
          loadingPreview={loadingPreview}
          chartName={chartName}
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
          className="my-0 px-0 sm:my-0 sm:px-0"
        />
      </PreviewSlot>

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
    </div>
  );
}
