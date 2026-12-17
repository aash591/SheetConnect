'use client';

import { useMemo, useState } from 'react';
import { NumberCardConfigPanel, NumberCardStyleControls, createDefaultMetric } from './config';
import { NumberCardPreview } from './preview';
import { PreviewSlot } from '../PreviewSlot';
import type { AggregationType, ChartDataPoint, ColumnInfo } from '../types';
import { autoMetricLabel, type NumberMetric, type ResolvedMetricValue } from './types';

interface StepNumberCardProps {
  /** Where to show the preview when it sits beside the controls. */
  previewTarget?: HTMLElement | null;
  tableId: string;
  chartName: string;
  setChartName: (value: string) => void;
  loadingColumns: boolean;
  columns: ColumnInfo[];
  // Legacy props kept for backwards compat with CreateChartModal
  aggregation: AggregationType;
  setAggregation: (value: AggregationType) => void;
  valueColumnIds: string[];
  setValueColumnIds: (value: string[]) => void;
  previewData: ChartDataPoint[];
  loadingPreview: boolean;
  // Number card styling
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
  // Multi-metric props
  numberMetrics?: NumberMetric[];
  setNumberMetrics?: (metrics: NumberMetric[]) => void;
  numberLayout?: 'stacked' | 'grid' | 'inline';
  setNumberLayout?: (value: 'stacked' | 'grid' | 'inline') => void;
}

export function StepNumberCard({
  previewTarget,
  tableId,
  chartName,
  setChartName,
  loadingColumns,
  columns,
  aggregation,
  setAggregation,
  valueColumnIds,
  setValueColumnIds,
  previewData,
  loadingPreview,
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
  numberLayout = 'stacked',
  setNumberLayout,
}: StepNumberCardProps) {
  // Local stable metrics state — created once, survives re-renders
  const [localMetrics, setLocalMetrics] = useState<NumberMetric[]>(() =>
    numberMetrics && numberMetrics.length > 0
      ? numberMetrics
      : [createDefaultMetric({
        aggregation,
        valueColumnId: valueColumnIds[0] || '',
        color: numberValueColor,
        prefix: numberPrefix,
        suffix: numberSuffix,
      })]
  );

  // Sync from parent when numberMetrics changes externally (e.g. edit mode).
  // Done during render rather than in an effect so the sync lands in the same pass.
  const [appliedMetrics, setAppliedMetrics] = useState(numberMetrics);
  if (appliedMetrics !== numberMetrics) {
    setAppliedMetrics(numberMetrics);
    if (numberMetrics && numberMetrics.length > 0) {
      setLocalMetrics(numberMetrics);
    }
  }

  const metrics = localMetrics;

  const handleSetMetrics = (newMetrics: NumberMetric[]) => {
    setLocalMetrics(newMetrics);
    if (setNumberMetrics) {
      setNumberMetrics(newMetrics);
    }
    // Also sync the primary metric to the legacy state so existing save/preview works
    if (newMetrics.length > 0) {
      const primary = newMetrics[0];
      setAggregation(primary.aggregation as AggregationType);
      setValueColumnIds(primary.valueColumnId ? [primary.valueColumnId] : []);
      setNumberValueColor(primary.color);
      setNumberPrefix(primary.prefix);
      setNumberSuffix(primary.suffix);
    }
  };

  const handleMetricLabelChange = (metricId: string, label: string) => {
    const nextMetrics = metrics.map((metric) => (
      metric.id === metricId ? { ...metric, label } : metric
    ));
    setLocalMetrics(nextMetrics);
    if (setNumberMetrics) {
      setNumberMetrics(nextMetrics);
    }
  };

  // Resolve metric values from previewData for the preview
  const resolvedMetrics = useMemo<ResolvedMetricValue[]>(() => {
    if (!previewData || previewData.length === 0) return [];

    const metricById = new Map(previewData.map((d) => [String(d.name), d]));
    const fallbackTotal = previewData.reduce((s, d) => s + d.value, 0);
    const fallbackPattern = previewData.find((d) => typeof d.valuePattern === 'string' && d.valuePattern.trim().length > 0)?.valuePattern;

    return metrics.map((m) => {
      const point = metricById.get(m.id);
      const value = point ? (Number(point.value) || 0) : fallbackTotal;

      const isCountLike = m.aggregation === 'count' || m.aggregation === 'countDistinct';

      // Only apply currency/number format patterns for sum/avg metrics.
      // Count metrics are plain numbers and should never inherit currency formatting.
      const metricPattern = isCountLike
        ? undefined
        : (point?.valuePattern || fallbackPattern);

      return {
        id: m.id,
        label: m.label || autoMetricLabel(m, columns),
        value,
        valuePattern: metricPattern,
        color: m.color,
        prefix: m.prefix,
        suffix: m.suffix,
      };
    });
  }, [previewData, metrics, columns]);

  return (
    <div className="space-y-3">
      <NumberCardConfigPanel
        tableId={tableId}
        loadingColumns={loadingColumns}
        columns={columns}
        metrics={metrics}
        setMetrics={handleSetMetrics}
      />

      <PreviewSlot target={previewTarget}>
        <NumberCardPreview
          previewData={previewData}
          resolvedMetrics={resolvedMetrics.length > 0 ? resolvedMetrics : undefined}
          loadingPreview={loadingPreview}
          chartName={chartName}
          onChartNameChange={setChartName}
          onMetricLabelChange={handleMetricLabelChange}
          numberValueColor={numberValueColor}
          numberLabelPosition={numberLabelPosition}
          numberPrefix={numberPrefix}
          numberSuffix={numberSuffix}
          numberFormat={numberFormat}
          valuePattern={previewData[0]?.valuePattern}
          numberLayout={numberLayout}
          className="my-0 px-0 sm:my-0 sm:px-0"
        />
      </PreviewSlot>

      <NumberCardStyleControls
        numberLabelPosition={numberLabelPosition}
        setNumberLabelPosition={setNumberLabelPosition}
        numberFormat={numberFormat}
        setNumberFormat={setNumberFormat}
        numberLayout={numberLayout}
        setNumberLayout={setNumberLayout ?? (() => { })}
      />
    </div>
  );
}
