'use client';

import {
  Pie,
  PieChart,
  Cell,
  Tooltip,
  ResponsiveContainer,
  Sector,
  type SectorProps,
} from 'recharts';
import { useState } from 'react';
import { PieChart as PieChartIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PreviewShell, PreviewHeaderIcon, PreviewHeaderBadge } from '../PreviewShell';
import { chartSeriesColors, chartTooltipStyle, useReducedChartMotion } from '../chart-styles';

// ──────────────────────────────────────────────
// Constants
// ──────────────────────────────────────────────

const MAX_PIE_CATEGORIES = 12;

function formatChartValue(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Number.isInteger(value)) return value.toLocaleString();
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function formatPiePercent(ratio: number): string {
  const pct = ratio * 100;
  if (!Number.isFinite(pct) || pct <= 0) return '0%';
  return `${pct.toFixed(pct < 10 ? 1 : 0)}%`;
}

function renderSelectedSlice(sector: SectorProps) {
  const { cx = 0, cy = 0, startAngle = 0, endAngle = 0, outerRadius = 0 } = sector;
  const angle = -(startAngle + endAngle) * Math.PI / 360;
  const offset = Math.min(10, outerRadius * 0.12);

  return (
    <Sector
      {...sector}
      cx={cx + Math.cos(angle) * offset}
      cy={cy + Math.sin(angle) * offset}
    />
  );
}

interface PieChartRendererProps {
  data: { name: string; value: number }[];
  chartName?: string;
  height?: number;
  innerRadius?: number;
  showLabels?: boolean;
  showLegend?: boolean;
  animationId?: number;
}

export function PieChartRenderer({
  data,
  chartName,
  height = 300,
  innerRadius = 0,
  showLabels = false,
  showLegend = true,
  animationId = 0,
}: PieChartRendererProps) {
  const reducedMotion = useReducedChartMotion();
  const [selection, setSelection] = useState<{ index: number; name: string } | null>(null);
  if (!data?.length) {
    return <p className="py-6 text-center text-sm text-muted-foreground">No chart data available.</p>;
  }

  const shown = data.slice(0, MAX_PIE_CATEGORIES);
  const remaining = data.slice(MAX_PIE_CATEGORIES);
  const pieData = remaining.length
    ? [...shown, { name: `Others (${remaining.length})`, value: remaining.reduce((sum, item) => sum + item.value, 0) }]
    : shown;
  const total = pieData.reduce((sum, item) => sum + item.value, 0);
  const selectedIndex = selection && pieData[selection.index]?.name === selection.name ? selection.index : -1;
  const hasKey = showLabels || showLegend;
  const chartHeight = Math.max(180, height);
  const radius = 88;

  return (
    <div
      className={cn(
        'grid w-full min-w-0 items-center gap-2 sm:gap-4',
        hasKey && 'grid-cols-[minmax(0,4fr)_minmax(0,5fr)]',
      )}
    >
      <div
        className="min-w-0 [&_.recharts-pie-sector]:cursor-pointer"
        style={{ height: chartHeight }}
        onMouseDown={(event) => {
          if (event.button === 0 && event.target instanceof Element && event.target.closest('.recharts-pie-sector')) {
            event.preventDefault();
          }
        }}
      >
        <ResponsiveContainer width="100%" height="100%">
          <PieChart margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
            <Pie
              data={pieData}
              outerRadius={`${radius}%`}
              innerRadius={`${radius * Math.min(80, Math.max(0, innerRadius)) / 100}%`}
              dataKey="value"
              nameKey="name"
              activeIndex={selectedIndex}
              activeShape={renderSelectedSlice}
              onClick={(_, index) => {
                setSelection(index === selectedIndex ? null : { index, name: pieData[index].name });
              }}
              strokeWidth={1}
              stroke="hsl(var(--card))"
              isAnimationActive={!reducedMotion}
              animationId={animationId}
              rootTabIndex={-1}
            >
              {pieData.map((item, index) => (
                <Cell key={`${item.name}-${index}`} fill={chartSeriesColors[index % chartSeriesColors.length]} />
              ))}
            </Pie>
            <Tooltip
              cursor={false}
              contentStyle={chartTooltipStyle}
              itemStyle={{ color: 'hsl(var(--popover-foreground))' }}
              isAnimationActive={!reducedMotion}
              formatter={(value: number | string) => {
                const numericValue = Number(value) || 0;
                return `${formatChartValue(numericValue)} (${formatPiePercent(total > 0 ? numericValue / total : 0)})`;
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      {hasKey && (
        <ul
          role="list"
          aria-label={chartName ? `${chartName} categories` : 'Chart categories'}
          tabIndex={0}
          className="min-w-0 divide-y divide-border overflow-y-auto pr-2 focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
          style={{ maxHeight: chartHeight }}
        >
          {pieData.map((item, index) => (
            <li
              key={`${item.name}-${index}`}
              className="grid grid-cols-[0.5rem_minmax(0,1fr)] items-baseline gap-x-2 gap-y-0.5 py-1.5 text-xs leading-snug text-foreground sm:grid-cols-[0.5rem_minmax(0,1fr)_auto] sm:text-sm"
            >
              <span aria-hidden="true" className="size-2 self-start translate-y-1 rounded-sm" style={{ backgroundColor: chartSeriesColors[index % chartSeriesColors.length] }} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{item.name}</span>
              {showLabels && (
                <span className="col-start-2 whitespace-nowrap text-xs tabular-nums text-muted-foreground sm:col-start-3">
                  <strong className="font-semibold text-foreground">{formatChartValue(item.value)}</strong>
                  {' '}({formatPiePercent(total > 0 ? item.value / total : 0)})
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ──────────────────────────────────────────────
// PieChartPreview — decorative wrapper (for create modal)
// ──────────────────────────────────────────────

interface PieChartPreviewProps {
  previewData: { name: string; value: number }[];
  loadingPreview: boolean;
  chartName: string;
  innerRadius: number;
  showLabels: boolean;
  showLegend: boolean;
  className?: string;
  chartHeight?: number;
  containerHeight?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  flatShell?: boolean;
  animationId?: number;
}

export function PieChartPreview({
  previewData,
  loadingPreview,
  chartName,
  innerRadius,
  showLabels,
  showLegend,
  className,
  chartHeight,
  containerHeight = 450,
  emptyTitle,
  emptyDescription,
  flatShell,
  animationId = 0,
}: PieChartPreviewProps) {
  const safePreviewData = Array.isArray(previewData) ? previewData : [];
  const totalValue = safePreviewData.reduce((sum, item) => sum + (item.value || 0), 0);
  const isCompact = Boolean(flatShell);

  // Use a fixed height for the preview card to ensure charts render correctly
  // The ResponsiveContainer needs a parent with strict height context to work reliably
  const targetChartHeight = chartHeight ?? (isCompact ? 260 : (containerHeight - 80));
  const availableChartHeight = Math.max(
    isCompact ? 220 : 180,
    targetChartHeight,
  );
  const resolvedContainerHeight = isCompact
    ? '100%'
    : containerHeight;

  return (
    <PreviewShell
      className={cn('flex-1', className)}
      style={isCompact ? undefined : { height: resolvedContainerHeight }}
      flat={flatShell}
      cardClassName="h-full flex flex-col overflow-hidden"
      headerClassName="flex-shrink-0"
      bodyClassName={cn(
        'flex-1 flex items-center justify-center min-h-0',
        isCompact ? 'p-1.5' : 'p-4',
      )}
      loading={loadingPreview}
      hasData={safePreviewData.length > 0}
      loadingContainerClassName="h-full flex items-center justify-center gap-2 z-10 py-0"
      contentContainerClassName="w-full h-full z-10"
      emptyContainerClassName="flex flex-col items-center text-center z-10 py-6"
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      emptyDescriptionClassName="max-w-[260px]"
      headerLeft={(
        <div className="flex items-center gap-2.5">
          <PreviewHeaderIcon>
            <PieChartIcon className="w-4 h-4 text-primary" />
          </PreviewHeaderIcon>
          {safePreviewData.length > 0 && (
            <PreviewHeaderBadge>
              {safePreviewData.length} segments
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
      <PieChartRenderer
        key={animationId}
        data={safePreviewData}
        chartName={chartName || 'Chart Preview'}
        height={availableChartHeight}
        innerRadius={innerRadius}
        showLabels={showLabels}
        showLegend={showLegend}
        animationId={animationId}
      />
    </PreviewShell>
  );
}
