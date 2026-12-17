'use client';

import { PieChartConfigPanel, PieChartStyleControls } from './config';
import { PieChartPreview } from './preview';
import { PreviewSlot } from '../PreviewSlot';
import type { ChartDataPoint, ColumnInfo, AggregationType, DateDisplayFormat, DateGrouping } from '../types';

interface StepPieChartProps {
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
  innerRadius: number;
  setInnerRadius: (value: number) => void;
  showLabels: boolean;
  setShowLabels: (value: boolean) => void;
  showLegend: boolean;
  setShowLegend: (value: boolean) => void;
}

export function StepPieChart({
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
  innerRadius,
  setInnerRadius,
  showLabels,
  setShowLabels,
  showLegend,
  setShowLegend,
}: StepPieChartProps) {
  return (
    <div className="space-y-3">
      <PieChartConfigPanel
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
        <PieChartPreview
          previewData={previewData}
          loadingPreview={loadingPreview}
          chartName={chartName}
          innerRadius={innerRadius}
          showLabels={showLabels}
          showLegend={showLegend}
          className="my-0 px-0 sm:my-0 sm:px-0"
        />
      </PreviewSlot>

      <PieChartStyleControls
        innerRadius={innerRadius}
        setInnerRadius={setInnerRadius}
        showLabels={showLabels}
        setShowLabels={setShowLabels}
        showLegend={showLegend}
        setShowLegend={setShowLegend}
      />
    </div>
  );
}
