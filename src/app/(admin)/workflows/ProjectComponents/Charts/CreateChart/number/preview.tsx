'use client';

import { useState, type ReactNode } from 'react';
import { Hash, Pencil } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatCellDisplayValue, extractCurrencyAffixes } from '@/lib/utils/cell-value';
import { PreviewShell, PreviewHeaderIcon, PreviewHeaderBadge } from '../PreviewShell';
import type { ResolvedMetricValue } from './types';

export type { ResolvedMetricValue };

// ──────────────────────────────────────────────
// Formatters
// ──────────────────────────────────────────────

function formatChartValue(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Number.isInteger(value)) return value.toLocaleString();
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function formatNumberCardValue(value: number, format: 'full' | 'compact', decimals?: number, valuePattern?: string): string {
  if (!Number.isFinite(value)) return '0';

  const safeDecimals = typeof decimals === 'number'
    ? Math.max(0, Math.min(2, decimals))
    : undefined;

  // Extract currency prefix/suffix from the Excel format pattern (e.g. "$#,##0" → "$")
  const patternAffixes = valuePattern ? extractCurrencyAffixes(valuePattern) : null;

  if (format === 'compact') {
    const compactValue = Intl.NumberFormat(undefined, {
      notation: 'compact',
      minimumFractionDigits: safeDecimals ?? 0,
      maximumFractionDigits: safeDecimals ?? 1,
    }).format(value);
    // Wrap with currency prefix/suffix from the pattern
    if (patternAffixes && (patternAffixes.prefix || patternAffixes.suffix)) {
      return `${patternAffixes.prefix}${compactValue}${patternAffixes.suffix}`;
    }
    return compactValue;
  }

  if (valuePattern) {
    const formatted = formatCellDisplayValue({
      v: value,
      s: { n: { pattern: valuePattern } },
    });
    if (formatted !== '') return formatted;
  }

  if (safeDecimals !== undefined) {
    return value.toLocaleString(undefined, {
      minimumFractionDigits: safeDecimals,
      maximumFractionDigits: safeDecimals,
    });
  }

  return formatChartValue(value);
}

// ──────────────────────────────────────────────
// Resolved metric value (imported from ./types)
// ──────────────────────────────────────────────

// ──────────────────────────────────────────────
// NumberCardRenderer — multi-metric card
// ──────────────────────────────────────────────

interface NumberCardRendererProps {
  /** Pre-resolved metric values (for multi-metric mode) */
  resolvedMetrics?: ResolvedMetricValue[];
  /** Legacy: single data array mode */
  data?: { name: string; value: number; valuePattern?: string }[];
  chartName?: string;
  numberValueColor?: string;
  numberLabelPosition?: 'above' | 'below' | 'hidden';
  numberPrefix?: string;
  numberSuffix?: string;
  numberFormat?: 'full' | 'compact';
  valuePattern?: string;
  numberDecimals?: number;
  numberCardStyle?: 'minimal' | 'bordered' | 'icon';
  numberValueSize?: 'sm' | 'md' | 'lg';
  numberLayout?: 'stacked' | 'grid' | 'inline';
  onChartNameChange?: (value: string) => void;
  onMetricLabelChange?: (metricId: string, value: string) => void;
}

export function NumberCardRenderer({
  resolvedMetrics,
  data,
  chartName,
  numberValueColor = '#0F172A',
  numberLabelPosition = 'below',
  numberPrefix = '',
  numberSuffix = '',
  numberFormat = 'full',
  valuePattern,
  numberDecimals,
  numberCardStyle = 'minimal',
  numberValueSize = 'lg',
  numberLayout = 'stacked',
  onChartNameChange,
  onMetricLabelChange,
}: NumberCardRendererProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [editingMetricId, setEditingMetricId] = useState<string | null>(null);
  const [metricLabelDraft, setMetricLabelDraft] = useState('');

  // Build the metrics to render
  let metricsToRender: ResolvedMetricValue[];

  if (resolvedMetrics && resolvedMetrics.length > 0) {
    metricsToRender = resolvedMetrics;
  } else if (data && data.length > 0) {
    // Legacy single-value mode
    const total = data.reduce((sum, d) => sum + d.value, 0);
    metricsToRender = [{
      label: chartName || 'Total',
      value: total,
      valuePattern,
      color: numberValueColor,
      prefix: numberPrefix,
      suffix: numberSuffix,
    }];
  } else {
    return (
      <div className="flex items-center justify-center h-full text-sm text-slate-400">
        No data available
      </div>
    );
  }

  const isMulti = metricsToRender.length > 1;
  const shouldShowLabel = numberLabelPosition !== 'hidden';

  // Size scale based on how many metrics
  const valueSizeClass = isMulti
    ? 'text-3xl'
    : numberValueSize === 'sm'
      ? 'text-3xl'
      : numberValueSize === 'md'
        ? 'text-4xl'
        : 'text-5xl';

  // Layout containers
  const layoutClass = isMulti
    ? numberLayout === 'grid'
      ? 'grid grid-cols-2 gap-4'
      : numberLayout === 'inline'
        ? 'flex flex-wrap items-center justify-center gap-6'
        : 'flex flex-col items-center gap-4'
    : 'flex flex-col items-center justify-center';

  const cardStyleClass = numberCardStyle === 'bordered' || numberCardStyle === 'icon'
    ? 'rounded-2xl border border-slate-200 bg-card shadow-sm px-6 py-8'
    : '';

  // --- Title editing helpers ---
  const startEditingTitle = () => {
    setTitleDraft(chartName || '');
    setEditingTitle(true);
  };
  const commitTitle = () => {
    onChartNameChange?.(titleDraft);
    setEditingTitle(false);
  };

  // --- Metric label editing helpers ---
  const startEditingMetricLabel = (metricKey: string, currentLabel: string) => {
    setMetricLabelDraft(currentLabel);
    setEditingMetricId(metricKey);
  };
  const commitMetricLabel = (metricId: string) => {
    onMetricLabelChange?.(metricId, metricLabelDraft);
    setEditingMetricId(null);
  };

  // Inline label editor used for both "above" and "below" positions
  const renderLabelEditor = (m: ResolvedMetricValue, metricKey: string, canEdit: boolean) => (
    <div className={cn(numberLabelPosition === 'above' ? 'mb-1' : 'mt-1.5', 'flex items-center gap-1')}>
      {editingMetricId === metricKey && canEdit ? (
        <input
          type="text"
          value={metricLabelDraft}
          onChange={(e) => setMetricLabelDraft(e.target.value)}
          onBlur={() => commitMetricLabel(m.id!)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitMetricLabel(m.id!);
            } else if (e.key === 'Escape') {
              setEditingMetricId(null);
            }
          }}
          autoFocus
          className="h-6 min-w-[80px] max-w-[160px] px-2 text-xs text-slate-600 bg-card border border-slate-200 rounded-md focus:outline-none focus:border-slate-300"
        />
      ) : (
        <p className="text-xs text-slate-500">{m.label}</p>
      )}
      {canEdit && (
        <button
          type="button"
          onClick={() =>
            editingMetricId === metricKey
              ? commitMetricLabel(m.id!)
              : startEditingMetricLabel(metricKey, m.label)
          }
          className="w-5 h-5 rounded-md border border-slate-200 bg-card text-slate-500 hover:text-slate-700 hover:border-slate-300 transition-colors inline-flex items-center justify-center"
          title="Edit metric label"
        >
          <Pencil className="w-2.5 h-2.5" />
        </button>
      )}
    </div>
  );

  return (
    <div className={`flex flex-col items-center justify-center h-full ${cardStyleClass}`}>
      {/* Card Title for multi-metric */}
      {isMulti && chartName && (
        <div className="mb-4 flex items-center gap-1.5">
          {editingTitle && onChartNameChange ? (
            <input
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitTitle();
                } else if (e.key === 'Escape') {
                  setEditingTitle(false);
                }
              }}
              autoFocus
              className="h-7 min-w-[120px] max-w-[220px] px-2 text-sm font-medium text-slate-600 bg-card border border-slate-200 rounded-md focus:outline-none focus:border-slate-300"
            />
          ) : (
            <p className="text-sm font-medium text-slate-500">{chartName}</p>
          )}
          {onChartNameChange && (
            <button
              type="button"
              onClick={() => editingTitle ? commitTitle() : startEditingTitle()}
              className="w-6 h-6 rounded-md border border-slate-200 bg-card text-slate-500 hover:text-slate-700 hover:border-slate-300 transition-colors inline-flex items-center justify-center"
              title="Edit title"
            >
              <Pencil className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      <div className={layoutClass}>
        {metricsToRender.map((m, i) => {
          const metricKey = m.id ?? `metric_${i}`;
          const canEditMetricLabel = Boolean(m.id && onMetricLabelChange);
          const formatted = formatNumberCardValue(m.value, numberFormat, numberDecimals, m.valuePattern);
          const isLastOddInGrid = isMulti && numberLayout === 'grid' && metricsToRender.length % 2 !== 0 && i === metricsToRender.length - 1;
          return (
            <div key={i} className={cn(
              'flex flex-col items-center',
              isMulti && numberLayout === 'stacked' && i > 0 && 'pt-3 border-t border-slate-100',
              isMulti && numberLayout === 'grid' && 'bg-slate-50/50 rounded-xl p-4 border border-slate-100',
              isLastOddInGrid && 'col-span-2',
            )}>
              {shouldShowLabel && numberLabelPosition === 'above' && renderLabelEditor(m, metricKey, canEditMetricLabel)}
              <p
                className={cn(
                  valueSizeClass,
                  'font-bold tabular-nums leading-none transition-colors'
                )}
                style={{ color: m.color }}
              >
                {m.prefix}{formatted}{m.suffix}
              </p>
              {shouldShowLabel && numberLabelPosition === 'below' && renderLabelEditor(m, metricKey, canEditMetricLabel)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────
// NumberCardPreview — decorative wrapper
// ──────────────────────────────────────────────

interface NumberCardPreviewProps {
  previewData: { name: string; value: number; valuePattern?: string }[];
  resolvedMetrics?: ResolvedMetricValue[];
  loadingPreview: boolean;
  chartName: string;
  numberValueColor: string;
  numberLabelPosition: 'above' | 'below' | 'hidden';
  numberPrefix: string;
  numberSuffix: string;
  numberFormat: 'full' | 'compact';
  valuePattern?: string;
  numberDecimals?: number;
  numberCardStyle?: 'minimal' | 'bordered' | 'icon';
  numberValueSize?: 'sm' | 'md' | 'lg';
  numberLayout?: 'stacked' | 'grid' | 'inline';
  onChartNameChange?: (value: string) => void;
  onMetricLabelChange?: (metricId: string, value: string) => void;
  className?: string;
  chartHeight?: number;
  headerBadgeLabel?: string;
  headerRightContent?: ReactNode;
  loadingMessage?: string;
  emptyIcon?: ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  flatShell?: boolean;
}

export function NumberCardPreview({
  previewData,
  resolvedMetrics,
  loadingPreview,
  chartName,
  numberValueColor,
  numberLabelPosition,
  numberPrefix,
  numberSuffix,
  numberFormat,
  valuePattern,
  numberDecimals,
  numberCardStyle,
  numberValueSize,
  numberLayout = 'stacked',
  onChartNameChange,
  onMetricLabelChange,
  className,
  headerBadgeLabel,
  headerRightContent,
  loadingMessage = 'Refreshing metric...',
  emptyIcon,
  emptyTitle = 'No metric data yet',
  emptyDescription = 'Pick a data source and add metrics to generate a multi-value card preview.',
  flatShell,
}: NumberCardPreviewProps) {
  const safePreviewData = Array.isArray(previewData) ? previewData : [];
  const hasMetrics = (resolvedMetrics && resolvedMetrics.length > 0) || safePreviewData.length > 0;
  const metricCount = resolvedMetrics?.length || (safePreviewData.length > 0 ? 1 : 0);
  const isCompact = Boolean(flatShell);

  return (
    <PreviewShell
      className={cn(isCompact ? 'flex-1 min-h-0' : 'flex-shrink-0', className)}
      style={isCompact ? undefined : undefined}
      flat={flatShell}
      loading={loadingPreview}
      hasData={hasMetrics}
      loadingMessage={loadingMessage}
      emptyIcon={emptyIcon}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      bodyClassName={cn(isCompact ? 'p-1.5 min-h-0' : 'p-4 min-h-[260px]')}
      headerLeft={(
        <div className="flex items-center gap-2.5">
          <PreviewHeaderIcon>
            <Hash className="w-4 h-4 text-primary" />
          </PreviewHeaderIcon>
          <PreviewHeaderBadge>
            {headerBadgeLabel ?? (metricCount > 1 ? `${metricCount} metrics` : 'headline metric')}
          </PreviewHeaderBadge>
        </div>
      )}
      headerRight={headerRightContent ? (
        <div className="flex items-center gap-2">
          {headerRightContent}
        </div>
      ) : undefined}
    >
      <NumberCardRenderer
        resolvedMetrics={resolvedMetrics}
        data={safePreviewData}
        chartName={chartName || 'Metric'}
        numberValueColor={numberValueColor}
        numberLabelPosition={numberLabelPosition}
        numberPrefix={numberPrefix}
        numberSuffix={numberSuffix}
        numberFormat={numberFormat}
        valuePattern={valuePattern}
        numberDecimals={numberDecimals}
        numberCardStyle={numberCardStyle}
        numberValueSize={numberValueSize}
        numberLayout={numberLayout}
        onChartNameChange={onChartNameChange}
        onMetricLabelChange={onMetricLabelChange}
      />
    </PreviewShell>
  );
}
