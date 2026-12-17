'use client';

import {
  Area,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LabelList,
  Label,
  Legend,
} from 'recharts';
import { TrendingUp, Pencil } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatCellDisplayValue, formatChartDateLabel } from '@/lib/utils/cell-value';
import { useEffect, useState } from 'react';
import { PreviewShell, PreviewHeaderIcon, PreviewHeaderBadge } from '../PreviewShell';
import { chartTooltipStyle, useReducedChartMotion } from '../chart-styles';

// ──────────────────────────────────────────────
// Constants & Formatters
// ──────────────────────────────────────────────

const MAX_LINE_POINTS = 50;
const CHART_HEIGHT = 360;
const LINE_SERIES_COLORS = [
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#06B6D4',
  '#EC4899',
  '#84CC16',
  '#F97316',
  '#6366F1',
];
const EMPTY_LABEL = '(Empty/Invalid)';

export interface LineSeriesDefinition {
  key: string;
  label: string;
  color?: string;
}

type LineDatum = {
  name: string;
  value?: number;
  [key: string]: string | number | undefined;
};

function normalizeLineSeries(
  series: LineSeriesDefinition[] | undefined,
  chartName?: string
): LineSeriesDefinition[] {
  if (series && series.length > 0) return series;
  return [{ key: 'value', label: chartName || 'Value' }];
}

function useIsMobileChartView(): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(max-width: 640px)');
    const update = (e?: MediaQueryListEvent) => setIsMobile(e ? e.matches : mediaQuery.matches);
    update();
    mediaQuery.addEventListener('change', update);
    return () => mediaQuery.removeEventListener('change', update);
  }, []);

  return isMobile;
}

function truncateLabel(label: string, maxLen: number = 16): string {
  if (!label) return EMPTY_LABEL;
  return label.length > maxLen ? label.substring(0, maxLen) + '...' : label;
}

function formatChartValue(value: number, valuePattern?: string): string {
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

function formatCompactValue(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Intl.NumberFormat(undefined, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

function formatPercent(ratio: number): string {
  const pct = ratio * 100;
  if (!Number.isFinite(pct) || pct <= 0) return '0%';
  return `${pct.toFixed(pct < 10 ? 1 : 0)}%`;
}

function EditLabelButton({ axis, onClick, className }: { axis: 'X' | 'Y'; onClick: () => void; className?: string }) {
  const label = `Edit ${axis}-axis title`;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "absolute z-20 inline-flex h-6 items-center gap-1 rounded-sm border border-border bg-card px-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
        className,
      )}
      aria-label={label}
      title={label}
    >
      <Pencil className="size-3" aria-hidden="true" />
      {axis}
    </button>
  );
}

function LabelEditor({
  value,
  onChange,
  onClose,
  className,
  style,
  autoFocus = true,
}: {
  value: string;
  onChange: (val: string) => void;
  onClose: () => void;
  className?: string;
  style?: React.CSSProperties;
  autoFocus?: boolean;
}) {
  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onClose();
      }}
      autoFocus={autoFocus}
      className={cn(
        "absolute z-30 rounded border border-input bg-card px-2 py-1 text-center text-xs font-semibold text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring min-w-[120px]",
        className
      )}
      style={style}
    />
  );
}

// ──────────────────────────────────────────────
// LineChartRenderer — pure chart (no decorative wrapper)
// ──────────────────────────────────────────────

interface LineChartRendererProps {
  data: LineDatum[];
  series?: LineSeriesDefinition[];
  chartName?: string;
  height?: number | string;
  valuePattern?: string;
  lineVariant?: 'line' | 'area';
  lineCurve?: 'linear' | 'monotone' | 'step';
  lineWidth?: number;
  lineColor?: string;
  lineShowDots?: boolean;
  lineDotSize?: number;
  lineAreaOpacity?: number;
  showLegend?: boolean;
  showGrid?: boolean;
  showDataLabels?: boolean;
  showXAxis?: boolean;
  showYAxis?: boolean;
  xAxisLabel?: string;
  yAxisLabel?: string;
  setXAxisLabel?: (value: string) => void;
  setYAxisLabel?: (value: string) => void;
}

export function LineChartRenderer({
  data,
  series,
  chartName,
  height = CHART_HEIGHT,
  valuePattern,
  lineVariant = 'line',
  lineCurve = 'monotone',
  lineWidth = 2,
  lineColor = '#C41E3A',
  lineShowDots,
  lineDotSize = 3,
  lineAreaOpacity = 0.3,
  showLegend = true,
  showGrid = true,
  showDataLabels = false,
  showXAxis = true,
  showYAxis = true,
  xAxisLabel,
  yAxisLabel,
  setXAxisLabel,
  setYAxisLabel,
}: LineChartRendererProps) {
  const reducedMotion = useReducedChartMotion();
  const [editingAxis, setEditingAxis] = useState<'x' | 'y' | null>(null);
  const isMobile = useIsMobileChartView();

  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-slate-400">
        No data available
      </div>
    );
  }

  const isTruncated = data.length > MAX_LINE_POINTS;
  const displayData = isTruncated ? data.slice(0, MAX_LINE_POINTS) : data;
  const normalizedSeries = normalizeLineSeries(series, chartName);
  const isSingleSeries = normalizedSeries.length <= 1;
  const seriesColors = normalizedSeries.map((definition, index) => {
    if (definition.color) return definition.color;
    if (index === 0) return lineColor;
    return LINE_SERIES_COLORS[(index - 1) % LINE_SERIES_COLORS.length];
  });

  const normalizedLineData: LineDatum[] = displayData.map((item) => {
    const point: LineDatum = {
      name: String(item.name ?? EMPTY_LABEL),
    };
    normalizedSeries.forEach((definition) => {
      point[definition.key] = Number(item[definition.key]) || 0;
    });
    return point;
  });

  const primarySeriesKey = normalizedSeries[0]?.key || 'value';
  const lineTotalValue = normalizedLineData.reduce(
    (sum, item) => sum + (Number(item[primarySeriesKey]) || 0),
    0
  );
  const hasXLabel = !!xAxisLabel?.trim();
  const hasYLabel = !!(!isMobile && yAxisLabel?.trim());
  const xTickAngle = normalizedLineData.length > 10 ? -45 : 0;
  const effectiveShowDots = lineShowDots ?? (normalizedLineData.length <= 20);
  const dotForColor = (color: string) => (
    effectiveShowDots
      ? { fill: color, strokeWidth: 0, r: lineDotSize }
      : false
  );
  const activeDotForColor = (color: string) => (
    effectiveShowDots
      ? { r: lineDotSize + 2, fill: color }
      : { r: 4, fill: color }
  );

  const lineTooltipContent = ({ active, payload, label }: any) => {
    if (!active || !payload || payload.length === 0) return null;
    const entries = payload
      .map((entry: any, index: number) => ({
        key: `${String(entry.dataKey || entry.name || 'value')}-${index}`,
        name: String(entry.name || entry.dataKey || 'Value'),
        value: Number(entry.value) || 0,
        color: entry.color as string | undefined,
      }))
      .filter((entry: { value: number }) => Number.isFinite(entry.value));

    if (entries.length === 0) return null;

    const numericValue = entries[0].value;
    const percent = lineTotalValue > 0 ? formatPercent(numericValue / lineTotalValue) : '0%';

    return (
      <div
        style={{ ...chartTooltipStyle, padding: '8px 10px' }}
      >
        {showLegend && (
          <p className="mb-1 font-semibold">
            {truncateLabel(formatChartDateLabel(label), 30)}
          </p>
        )}
        {entries.map((entry: { key: string; name: string; value: number; color?: string }) => (
          <p key={entry.key} className="flex items-center gap-1.5">
            {!isSingleSeries && (
              <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: entry.color || '#94a3b8' }} />
            )}
            {!isSingleSeries && <span className="font-medium">{entry.name}:</span>}
            <span className="font-semibold">{formatChartValue(entry.value, valuePattern)}</span>
            {isSingleSeries && (
              <span className="text-muted-foreground">({percent})</span>
            )}
          </p>
        ))}
        {!isSingleSeries && entries.length > 1 && (
          <p className="mt-1 text-xs text-muted-foreground">
            Total: {formatChartValue(entries.reduce((sum: number, entry: { value: number }) => sum + entry.value, 0), valuePattern)}
          </p>
        )}
      </div>
    );
  };

  // Keep a measurable chart area when parent flex heights collapse on mobile.
  const minChartHeight = typeof height === 'number'
    ? `${Math.max(220, height)}px`
    : (height === '100%' ? '220px' : undefined);

  return (
    <div
      className="w-full h-full flex flex-col relative group"
      style={minChartHeight ? { minHeight: minChartHeight } : undefined}
    >
      {/* Edit Buttons Overlay */}
      {showYAxis && setYAxisLabel && (
        <>
          {!editingAxis && (
            <EditLabelButton
              axis="Y"
              onClick={() => setEditingAxis('y')}
              className="top-1/2 left-0 -translate-y-1/2"
            />
          )}
          {editingAxis === 'y' && (
            <LabelEditor
              value={yAxisLabel || ''}
              onChange={setYAxisLabel}
              onClose={() => setEditingAxis(null)}
              className="origin-left"
              style={{
                top: '50%',
                left: '24px',
                transform: 'translateY(-50%) rotate(-90deg) translateX(-50%)',
              }}
            />
          )}
        </>
      )}

      {showXAxis && setXAxisLabel && (
        <>
          {!editingAxis && (
            <EditLabelButton
              axis="X"
              onClick={() => setEditingAxis('x')}
              className="bottom-1 left-1/2 -translate-x-1/2"
            />
          )}
          {editingAxis === 'x' && (
            <LabelEditor
              value={xAxisLabel || ''}
              onChange={setXAxisLabel}
              onClose={() => setEditingAxis(null)}
              style={{ bottom: '4px', left: '50%', transform: 'translateX(-50%)' }}
            />
          )}
        </>
      )}

      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart
          data={normalizedLineData}
          margin={{
            top: showLegend && normalizedSeries.length > 1 ? 20 : 5,
            right: isMobile ? 8 : 12,
            left: isMobile ? -12 : (hasYLabel ? 20 : -10),
            bottom: hasXLabel ? 30 : (xTickAngle ? 20 : 8),
          }}
        >
          {showGrid && <CartesianGrid strokeDasharray="3 3" stroke="var(--admin-border)" />}
          <XAxis
            dataKey="name"
            hide={!showXAxis}
            tick={showLegend ? { fontSize: 10, fill: 'var(--admin-text-muted)' } : false}
            tickLine={false}
            axisLine={{ stroke: 'var(--admin-border)' }}
            interval={normalizedLineData.length > 15 ? Math.floor(normalizedLineData.length / 10) : 0}
            angle={xTickAngle}
            textAnchor={xTickAngle ? 'end' : 'middle'}
            height={xTickAngle ? 60 : 30}
            tickFormatter={(value: string) => truncateLabel(formatChartDateLabel(value), 12)}
          >
            {hasXLabel && showXAxis && (
              <Label
                value={xAxisLabel}
                position="insideBottom"
                offset={xTickAngle ? -15 : -10}
                style={{ fontSize: 11, fill: 'var(--admin-text)', fontWeight: 600 }}
              />
            )}
          </XAxis>
          <YAxis
            hide={!showYAxis}
            tick={{ fontSize: 10, fill: 'var(--admin-text-muted)' }}
            tickLine={false}
            axisLine={false}
            width={isMobile ? 32 : 44}
            tickMargin={isMobile ? 2 : 6}
            tickFormatter={(value: number) => (
              valuePattern
                ? formatChartValue(value, valuePattern)
                : (Math.abs(value) >= 1000 ? formatCompactValue(value) : formatChartValue(value))
            )}
          >
            {hasYLabel && showYAxis && (
              <Label
                value={yAxisLabel}
                angle={-90}
                position="insideLeft"
                offset={20}
                style={{ fontSize: 11, fill: 'var(--admin-text)', fontWeight: 600, textAnchor: 'middle' }}
              />
            )}
          </YAxis>
          <Tooltip
            isAnimationActive={!reducedMotion}
            content={lineTooltipContent}
          />
          {showLegend && normalizedSeries.length > 1 && (
            <Legend
              verticalAlign="top"
              align="right"
              wrapperStyle={{ fontSize: 11, paddingBottom: 6 }}
            />
          )}
          {normalizedSeries.map((definition, index) => {
            const seriesColor = seriesColors[index] || lineColor;

            if (lineVariant === 'area') {
              return (
                <Area
                  key={definition.key}
                  type={lineCurve}
                  dataKey={definition.key}
                  name={definition.label}
                  stroke={seriesColor}
                  fill={seriesColor}
                  fillOpacity={isSingleSeries ? lineAreaOpacity : Math.min(lineAreaOpacity, 0.2)}
                  strokeWidth={lineWidth}
                  dot={dotForColor(seriesColor)}
                  activeDot={activeDotForColor(seriesColor)}
                  isAnimationActive={!reducedMotion}
                >
                  {showDataLabels && (
                    <LabelList
                      dataKey={definition.key}
                      position="top"
                      formatter={(value: number | string) => formatChartValue(Number(value) || 0, valuePattern)}
                      style={{ fill: 'var(--admin-text)', fontSize: 10, fontWeight: 600 }}
                    />
                  )}
                </Area>
              );
            }

            return (
              <Line
                key={definition.key}
                type={lineCurve}
                dataKey={definition.key}
                name={definition.label}
                stroke={seriesColor}
                strokeWidth={lineWidth}
                dot={dotForColor(seriesColor)}
                activeDot={activeDotForColor(seriesColor)}
                isAnimationActive={!reducedMotion}
              >
                {showDataLabels && (
                  <LabelList
                    dataKey={definition.key}
                    position="top"
                    formatter={(value: number | string) => formatChartValue(Number(value) || 0, valuePattern)}
                    style={{ fill: 'var(--admin-text)', fontSize: 10, fontWeight: 600 }}
                  />
                )}
              </Line>
            );
          })}
        </ComposedChart>
      </ResponsiveContainer>
      {isTruncated && (
        <p className="text-[10px] text-slate-400 text-center mt-1">
          Showing first {MAX_LINE_POINTS} of {data.length} data points
        </p>
      )}
    </div>
  );
}

// ──────────────────────────────────────────────
// LineChartPreview — decorative wrapper (for create modal)
// ──────────────────────────────────────────────

interface LineChartPreviewProps {
  previewData: { name: string; value: number }[];
  loadingPreview: boolean;
  chartName: string;
  lineVariant: 'line' | 'area';
  lineCurve: 'linear' | 'monotone' | 'step';
  lineWidth: number;
  lineColor: string;
  lineShowDots?: boolean;
  lineDotSize: number;
  lineAreaOpacity: number;
  showLegend: boolean;
  showGrid: boolean;
  showDataLabels: boolean;
  showXAxis: boolean;
  showYAxis: boolean;
  xAxisLabel?: string;
  yAxisLabel?: string;
  className?: string;
  chartHeight?: number | string;
  setXAxisLabel?: (value: string) => void;
  setYAxisLabel?: (value: string) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  flatShell?: boolean;
}

export function LineChartPreview({
  previewData,
  loadingPreview,
  chartName,
  lineVariant,
  lineCurve,
  lineWidth,
  lineColor,
  lineShowDots,
  lineDotSize,
  lineAreaOpacity,
  showLegend,
  showGrid,
  showDataLabels,
  showXAxis,
  showYAxis,
  xAxisLabel,
  yAxisLabel,
  className,
  chartHeight,
  setXAxisLabel,
  setYAxisLabel,
  emptyTitle,
  emptyDescription,
  flatShell,
}: LineChartPreviewProps) {
  const safePreviewData = Array.isArray(previewData) ? previewData : [];
  const totalValue = safePreviewData.reduce((sum, item) => sum + (item.value || 0), 0);
  const isCompact = Boolean(flatShell);
  const resolvedChartHeight = isCompact
    ? (typeof chartHeight === 'number'
      ? chartHeight
      : (chartHeight && chartHeight !== '100%' ? chartHeight : 260))
    : (chartHeight ?? CHART_HEIGHT);

  return (
    <PreviewShell
      className={cn(isCompact ? 'flex-1 min-h-0' : 'flex-shrink-0', className)}
      style={isCompact ? undefined : undefined}
      flat={flatShell}
      loading={loadingPreview}
      hasData={safePreviewData.length > 0}
      bodyClassName={cn(isCompact ? 'p-1.5 min-h-0' : 'p-4 min-h-[340px]')}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      emptyDescriptionClassName="max-w-[260px]"
      headerLeft={(
        <div className="flex items-center gap-2.5">
          <PreviewHeaderIcon>
            <TrendingUp className="w-4 h-4 text-primary" />
          </PreviewHeaderIcon>
          {safePreviewData.length > 0 && (
            <PreviewHeaderBadge>
              {safePreviewData.length} points
            </PreviewHeaderBadge>
          )}
        </div>
      )}
      headerRight={safePreviewData.length > 0 ? (
        <PreviewHeaderBadge className="tabular-nums">
          Total {totalValue.toLocaleString()}
        </PreviewHeaderBadge>
      ) : undefined}
    >
      <LineChartRenderer
        data={safePreviewData}
        chartName={chartName || 'Chart Preview'}
        height={resolvedChartHeight}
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
    </PreviewShell>
  );
}
