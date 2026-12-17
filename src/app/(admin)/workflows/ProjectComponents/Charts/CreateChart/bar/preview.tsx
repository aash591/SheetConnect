'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Label,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Pencil, Check } from 'lucide-react';
import type { ChartDataPoint } from '../types';
import { cn } from '@/lib/utils';
import { formatCellDisplayValue } from '@/lib/utils/cell-value';
import { PreviewShell, PreviewHeaderIcon, PreviewHeaderBadge } from '../PreviewShell';

import { chartSeriesColors, chartTooltipStyle, useReducedChartMotion } from '../chart-styles';

const MAX_BAR_CATEGORIES = 20;
const BAR_HEIGHT_PER_ITEM = 32;
const VERTICAL_CHART_HEIGHT = 360;
const DEFAULT_BAR_SERIES_KEY = 'value';
const EMPTY_LABEL = '(Empty/Invalid)';

function truncateLabel(label: string, maxLen = 16): string {
  if (!label) return EMPTY_LABEL;
  return label.length > maxLen ? `${label.substring(0, maxLen)}...` : label;
}

function normalizeCategoryLabel(value: unknown): string {
  const normalized = String(value ?? '').replace(/\s*\r?\n\s*/g, ' ').trim();
  return normalized || EMPTY_LABEL;
}

function formatCategoryTickLabel(value: string, maxLen = 14): string {
  const normalized = normalizeCategoryLabel(value);
  return truncateLabel(normalized, maxLen);
}

function measureTickLabelWidth(labels: string[], font = '11px sans-serif'): number {
  if (typeof document === 'undefined') {
    return labels.reduce((max, label) => Math.max(max, label.length * 5.5), 0);
  }

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) {
    return labels.reduce((max, label) => Math.max(max, label.length * 5.5), 0);
  }

  context.font = font;
  return labels.reduce((max, label) => {
    const lineWidth = label
      .split(/\r?\n/)
      .reduce((lineMax, line) => Math.max(lineMax, context.measureText(line).width), 0);
    return Math.max(max, lineWidth);
  }, 0);
}

function formatValue(value: number, valuePattern?: string): string {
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

function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Intl.NumberFormat(undefined, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

function axisValueFmt(value: number, valuePattern?: string): string {
  if (valuePattern) return formatValue(value, valuePattern);
  return Math.abs(value) >= 1000 ? formatCompact(value) : formatValue(value);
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

export interface BarSeriesDefinition {
  key: string;
  label: string;
  color?: string;
}

export type BarDatum = { name: string;[key: string]: string | number | undefined };

function normalizeBarSeries(series: BarSeriesDefinition[] | undefined, chartName: string): BarSeriesDefinition[] {
  if (series && series.length > 0) return series;
  return [{ key: DEFAULT_BAR_SERIES_KEY, label: chartName || 'Value' }];
}

function sumSeriesValues(data: BarDatum[], series: BarSeriesDefinition[]): number {
  return data.reduce((sum, item) => (
    sum + series.reduce((seriesSum, definition) => seriesSum + (Number(item[definition.key]) || 0), 0)
  ), 0);
}

const CustomTooltip = ({ active, payload, label, totalValue, isSingleSeries, valuePattern }: any) => {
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

  return (
    <div style={{ ...chartTooltipStyle, padding: '8px 12px' }}>
      <p className="mb-1 max-w-64 break-words font-semibold">{normalizeCategoryLabel(label)}</p>
      {entries.map((entry: { key: string; name: string; value: number; color?: string }) => (
        <p key={entry.key} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: entry.color || '#94a3b8' }} />
          {!isSingleSeries && <span className="font-medium">{entry.name}:</span>}
          <span>{formatValue(entry.value, valuePattern)}</span>
          {isSingleSeries && (
            <span className="text-muted-foreground">
              ({totalValue > 0 ? ((entry.value / totalValue) * 100).toFixed(1) : '0'}%)
            </span>
          )}
        </p>
      ))}
      {entries.length > 1 && (
        <p className="mt-1 text-xs text-muted-foreground">
          Total: {formatValue(entries.reduce((sum: number, entry: { value: number }) => sum + entry.value, 0), valuePattern)}
        </p>
      )}
    </div>
  );
};

// ... imports ...

export interface BarChartCommonProps {
  data: BarDatum[];
  chartName: string;
  chartHeight?: number | string;
  showDataLabels: boolean;
  showLegend: boolean;
  barBorderRadius: number;
  showGrid: boolean;
  showXAxis: boolean;
  showYAxis: boolean;
  xAxisLabel?: string;
  yAxisLabel?: string;
  barLayout?: 'single' | 'grouped' | 'stacked';
  series?: BarSeriesDefinition[];
  valuePattern?: string;
  setXAxisLabel?: (value: string) => void;
  setYAxisLabel?: (value: string) => void;
  barOrientation: 'vertical' | 'horizontal';
  animationId?: number;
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

function VerticalBarChart({
  data,
  chartName,
  chartHeight,
  showDataLabels,
  showLegend,
  barBorderRadius,
  showGrid,
  showXAxis,
  showYAxis,
  xAxisLabel,
  yAxisLabel,
  barLayout = 'single',
  series,
  valuePattern,
  setXAxisLabel,
  setYAxisLabel,
  animationId = 0,
}: BarChartCommonProps) {
  const isMobile = useIsMobileChartView();
  const reducedMotion = useReducedChartMotion();
  const normalizedSeries = normalizeBarSeries(series, chartName);
  const effectiveChartHeight = typeof chartHeight === 'string' ? chartHeight : Math.max(220, chartHeight ?? VERTICAL_CHART_HEIGHT);
  const isSingleSeries = normalizedSeries.length <= 1;
  const effectiveLayout = isSingleSeries
    ? 'single'
    : (barLayout === 'stacked' ? 'stacked' : 'grouped');
  const hasXLabel = !!xAxisLabel?.trim();
  const hasYLabel = !!(!isMobile && yAxisLabel?.trim());
  const needsAngle = data.length > 5;
  const totalValue = sumSeriesValues(data, normalizedSeries);

  const [editingAxis, setEditingAxis] = useState<'x' | 'y' | null>(null);

  return (
    <div style={{ width: '100%', height: effectiveChartHeight }} className="relative group">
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

      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          key={`vertical-bar-chart-${animationId}`}
          data={data}
          layout="horizontal"
          margin={{
            top: 20,
            right: isMobile ? (showDataLabels ? 14 : 8) : (showDataLabels ? 28 : 15),
            // Keep mobile tick labels inside the card. The old negative margin
            // clipped the left-most digits when a chart was shown in the drawer.
            left: isMobile ? 6 : (hasYLabel ? 20 : -5),
            bottom: hasXLabel ? 40 : (needsAngle ? 30 : 25), // Reduced jump variance
          }}
        >
          {showGrid && <CartesianGrid stroke="var(--admin-border)" vertical={false} />}
          <XAxis
            dataKey="name"
            type="category"
            hide={!showXAxis}
            tick={showLegend ? { fontSize: 11, fill: 'var(--admin-text-muted)' } : false}
            tickLine={false}
            axisLine={{ stroke: 'var(--admin-border)' }}
            interval={0}
            angle={needsAngle ? -45 : 0}
            textAnchor={needsAngle ? 'end' : 'middle'}
            height={needsAngle ? 60 : 30}
            tickFormatter={(value: string) => formatCategoryTickLabel(value, 12)}
          >
            {hasXLabel && showXAxis && (
              <Label
                value={xAxisLabel}
                position="insideBottom"
                offset={needsAngle ? -15 : -10}
                style={{ fontSize: 11, fill: 'var(--admin-text)', fontWeight: 600 }}
              />
            )}
          </XAxis>
          <YAxis
            type="number"
            hide={!showYAxis}
            tick={{ fontSize: 11, fill: 'var(--admin-text-muted)' }}
            tickLine={false}
            axisLine={false}
            width={isMobile ? 32 : 44}
            tickMargin={isMobile ? 2 : 6}
            tickFormatter={(value: number) => axisValueFmt(value, valuePattern)}
          >
            {hasYLabel && showYAxis && (
              <Label
                value={yAxisLabel}
                angle={-90}
                position="insideLeft"
                offset={8}
                style={{ fontSize: 11, fill: 'var(--admin-text)', fontWeight: 600, textAnchor: 'middle' }}
              />
            )}
          </YAxis>
          <Tooltip isAnimationActive={!reducedMotion} cursor={{ fill: 'rgba(148,163,184,0.10)' }} content={<CustomTooltip totalValue={totalValue} isSingleSeries={isSingleSeries} valuePattern={valuePattern} />} />
          {normalizedSeries.map((definition, seriesIndex) => (
            <Bar
              key={definition.key}
              dataKey={definition.key}
              name={definition.label}
              stackId={effectiveLayout === 'stacked' ? 'pivot-stack' : undefined}
              fill={definition.color || chartSeriesColors[seriesIndex % chartSeriesColors.length]}
              radius={[barBorderRadius, barBorderRadius, 0, 0]}
              minPointSize={2}
              maxBarSize={50}
              isAnimationActive={!reducedMotion}
              animationId={animationId + seriesIndex}
            >
              {showDataLabels && (
                <LabelList
                  dataKey={definition.key}
                  position="top"
                  formatter={(value: number | string) => formatValue(Number(value) || 0, valuePattern)}
                  style={{ fill: 'var(--admin-text)', fontSize: 11, fontWeight: 600 }}
                />
              )}
            </Bar>
          ))}
          {!isSingleSeries && showLegend && (
            <Legend
              wrapperStyle={{ fontSize: '11px', color: 'var(--admin-text-muted)', paddingTop: '10px' }}
              iconType="circle"
              verticalAlign="bottom"
              height={36}
            />
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function HorizontalBarChart({
  data,
  chartName,
  chartHeight,
  showDataLabels,
  showLegend,
  barBorderRadius,
  showGrid,
  showXAxis,
  showYAxis,
  xAxisLabel,
  yAxisLabel,
  barLayout = 'single',
  series,
  valuePattern,
  setXAxisLabel,
  setYAxisLabel,
  animationId = 0,
}: BarChartCommonProps) {
  const reducedMotion = useReducedChartMotion();
  const normalizedSeries = normalizeBarSeries(series, chartName);
  const isSingleSeries = normalizedSeries.length <= 1;
  const effectiveLayout = isSingleSeries
    ? 'single'
    : (barLayout === 'stacked' ? 'stacked' : 'grouped');
  const hasXLabel = !!xAxisLabel?.trim();
  const hasYLabel = !!yAxisLabel?.trim();
  const isMobile = useIsMobileChartView();
  const yTickLabelMaxLen = isMobile ? 20 : 28;
  const yTickLabels = useMemo(
    () => data.map((item) => formatCategoryTickLabel(String(item.name ?? EMPTY_LABEL), yTickLabelMaxLen)),
    [data, yTickLabelMaxLen]
  );
  const measuredTickWidth = useMemo(
    () => measureTickLabelWidth(yTickLabels),
    [yTickLabels]
  );
  const dynamicYAxisWidth = showYAxis
    ? Math.max(24, Math.min(isMobile ? 108 : 168, Math.ceil(measuredTickWidth) + (hasYLabel ? 14 : 8)))
    : 0;
  const dynamicLeftMargin = showYAxis ? (hasYLabel ? 8 : 0) : 1;
  const effectiveChartHeight = typeof chartHeight === 'string' && chartHeight !== '100%'
    ? chartHeight
    : Math.max(typeof chartHeight === 'number' ? chartHeight : 300, data.length * BAR_HEIGHT_PER_ITEM + (hasXLabel ? 64 : 48));
  const totalValue = sumSeriesValues(data, normalizedSeries);

  const [editingAxis, setEditingAxis] = useState<'x' | 'y' | null>(null);

  return (
    <div style={{ width: '100%', height: effectiveChartHeight }} className="relative group">
      {/* Edit Buttons Overlay */}
      {showYAxis && setYAxisLabel && (
        <>
          <EditLabelButton
            axis="Y"
            onClick={() => setEditingAxis('y')}
            className="top-1/2 -left-2 -translate-y-1/2"
          />
          {editingAxis === 'y' && (
            <LabelEditor
              value={yAxisLabel || ''}
              onChange={setYAxisLabel}
              onClose={() => setEditingAxis(null)}
              style={{ top: '50%', left: -10 }}
            />
          )}
        </>
      )}

      {showXAxis && setXAxisLabel && (
        <>
          <EditLabelButton
            axis="X"
            onClick={() => setEditingAxis('x')}
            className="bottom-0 left-1/2 -translate-x-1/2 translate-y-2"
          />
          {editingAxis === 'x' && (
            <LabelEditor
              value={xAxisLabel || ''}
              onChange={setXAxisLabel}
              onClose={() => setEditingAxis(null)}
              style={{ bottom: 0, left: '50%' }}
            />
          )}
        </>
      )}

      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          key={`horizontal-bar-chart-${animationId}`}
          data={data}
          layout="vertical"
          margin={{
            top: 12,
            right: showDataLabels ? 48 : 16,
            left: dynamicLeftMargin,
            bottom: hasXLabel ? 26 : 10,
          }}
        >
          {showGrid && <CartesianGrid stroke="var(--admin-border)" horizontal={false} />}
          <XAxis
            type="number"
            hide={!showXAxis}
            tick={{ fontSize: 11, fill: 'var(--admin-text-muted)' }}
            tickLine={false}
            axisLine={{ stroke: 'var(--admin-border)' }}
            tickFormatter={(value: number) => axisValueFmt(value, valuePattern)}
          >
            {hasXLabel && showXAxis && (
              <Label
                value={xAxisLabel}
                position="insideBottom"
                offset={-10}
                style={{ fontSize: 11, fill: 'var(--admin-text)', fontWeight: 600 }}
              />
            )}
          </XAxis>
          <YAxis
            dataKey="name"
            type="category"
            hide={!showYAxis}
            interval={0}
            allowDuplicatedCategory
            tick={showLegend ? { fontSize: 11, fill: 'var(--admin-text-muted)' } : false}
            tickLine={false}
            axisLine={false}
            tickMargin={2}
            width={dynamicYAxisWidth}
            tickFormatter={(value: string) => formatCategoryTickLabel(value, yTickLabelMaxLen)}
          >
            {hasYLabel && showYAxis && (
              <Label
                value={yAxisLabel}
                angle={-90}
                position="insideLeft"
                offset={0}
                style={{ fontSize: 11, fill: 'var(--admin-text)', fontWeight: 600, textAnchor: 'middle' }}
              />
            )}
          </YAxis>
          <Tooltip isAnimationActive={!reducedMotion} cursor={{ fill: 'rgba(148,163,184,0.06)' }} content={<CustomTooltip totalValue={totalValue} isSingleSeries={isSingleSeries} valuePattern={valuePattern} />} />
          {normalizedSeries.map((definition, seriesIndex) => (
            <Bar
              key={definition.key}
              dataKey={definition.key}
              name={definition.label}
              stackId={effectiveLayout === 'stacked' ? 'pivot-stack' : undefined}
              fill={definition.color || chartSeriesColors[seriesIndex % chartSeriesColors.length]}
              radius={[0, barBorderRadius, barBorderRadius, 0]}
              minPointSize={2}
              maxBarSize={20}
              isAnimationActive={!reducedMotion}
              animationId={animationId + seriesIndex}
            >
              {showDataLabels && (
                <LabelList
                  dataKey={definition.key}
                  position="right"
                  formatter={(value: number | string) => formatValue(Number(value) || 0, valuePattern)}
                  style={{ fill: 'var(--admin-text)', fontSize: 11, fontWeight: 600 }}
                />
              )}
            </Bar>
          ))}
          {!isSingleSeries && showLegend && (
            <Legend
              wrapperStyle={{ fontSize: '11px', color: 'var(--admin-text-muted)', paddingTop: '10px' }}
              iconType="circle"
              verticalAlign="bottom"
              height={36}
            />
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

interface BarChartPreviewProps {
  previewData: ChartDataPoint[];
  loadingPreview: boolean;
  chartName: string;
  barOrientation: 'vertical' | 'horizontal';
  showDataLabels: boolean;
  showLegend: boolean;
  barBorderRadius: number;
  showGrid: boolean;
  showXAxis: boolean;
  showYAxis: boolean;
  xAxisLabel?: string;
  yAxisLabel?: string;
  setXAxisLabel?: (value: string) => void;
  setYAxisLabel?: (value: string) => void;
  containerHeight?: number;
  chartHeight?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  flatShell?: boolean;
  className?: string;
  animationId?: number;
}

export function BarChartPreview({
  previewData,
  loadingPreview,
  chartName,
  barOrientation,
  showDataLabels,
  showLegend,
  barBorderRadius,
  showGrid,
  showXAxis,
  showYAxis,
  xAxisLabel,
  yAxisLabel,
  setXAxisLabel,
  setYAxisLabel,
  containerHeight = 450,
  chartHeight,
  emptyTitle,
  emptyDescription,
  flatShell,
  className,
  animationId = 0,
}: BarChartPreviewProps) {
  const isCompact = Boolean(flatShell);
  // ... existing memo ...
  const { displayData, isTruncated, totalValue } = useMemo(() => {
    const safe = Array.isArray(previewData) ? previewData : [];
    const capped = safe.length > MAX_BAR_CATEGORIES;
    const items: BarDatum[] = (capped ? safe.slice(0, MAX_BAR_CATEGORIES) : safe).map((item) => ({
      name: normalizeCategoryLabel(item.name),
      value: Number(item.value) || 0,
    }));

    return {
      displayData: items,
      isTruncated: capped,
      totalValue: safe.reduce((sum, item) => sum + (Number(item.value) || 0), 0),
    };
  }, [previewData]);
  const resolvedChartHeight = chartHeight
    ?? (isCompact ? (barOrientation === 'horizontal' ? 300 : '100%') : undefined);
  const resolvedContainerHeight = isCompact
    ? '100%'
    : containerHeight;

  const chartProps: BarChartCommonProps = {
    data: displayData,
    chartName: chartName || 'Chart Preview',
    chartHeight: resolvedChartHeight,
    showDataLabels,
    showLegend,
    barBorderRadius,
    showGrid,
    showXAxis,
    showYAxis,
    xAxisLabel,
    yAxisLabel,
    setXAxisLabel,
    setYAxisLabel,
    barOrientation,
    animationId,
  };

  return (
    <PreviewShell
      className={cn('flex-1', className)}
      style={isCompact ? undefined : { height: resolvedContainerHeight }}
      flat={flatShell}
      cardClassName="h-full flex flex-col overflow-hidden"
      headerClassName="flex-shrink-0"
      bodyClassName={cn('flex-1 flex flex-col min-h-0', isCompact ? 'p-1.5' : 'p-4')}
      loading={loadingPreview}
      hasData={displayData.length > 0}
      loadingContainerClassName="flex-1 flex flex-col items-center justify-center gap-2 z-10 py-0"
      contentContainerClassName={cn(
        'flex-1 w-full min-h-0',
        isCompact && barOrientation === 'vertical'
          ? 'overflow-hidden'
          : 'overflow-y-auto overflow-x-hidden custom-scrollbar',
      )}
      emptyContainerClassName="flex-1 flex flex-col items-center justify-center text-center z-10 py-0"
      emptyDescriptionClassName="max-w-[260px]"
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      headerLeft={(
        <div className="flex items-center gap-2.5">
          <PreviewHeaderIcon>
            <BarChart3 className="w-4 h-4 text-primary" />
          </PreviewHeaderIcon>
          {displayData.length > 0 && (
            <PreviewHeaderBadge>
              {displayData.length} categories
            </PreviewHeaderBadge>
          )}
        </div>
      )}
      headerRight={displayData.length > 0 ? (
        <PreviewHeaderBadge className="tabular-nums">
          Total {totalValue.toLocaleString()}
        </PreviewHeaderBadge>
      ) : undefined}
    >
      <div className={cn(
        'flex flex-col',
        isCompact
          ? (barOrientation === 'horizontal' ? 'pl-0 pr-1 pt-1' : 'px-1 pt-1')
          : (barOrientation === 'horizontal' ? 'py-3 pr-3 pl-0 min-h-full' : 'p-4 min-h-full'),
      )}>
        {barOrientation === 'horizontal'
          ? <HorizontalBarChart {...chartProps} />
          : <VerticalBarChart {...chartProps} />}
        {isTruncated && (
          <p className="text-[10px] text-muted-foreground text-center mt-2 pb-2">
            Showing top {MAX_BAR_CATEGORIES} of {previewData.length} categories
          </p>
        )}
      </div>
    </PreviewShell>
  );
}

export { VerticalBarChart, HorizontalBarChart };
