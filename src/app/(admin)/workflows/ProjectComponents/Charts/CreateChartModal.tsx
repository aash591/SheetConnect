'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import TableSelector from '../Actions/ActionBuilder/TableSelector';
import MultiTeamMemberSelector from '../Actions/ActionBuilder/MultiTeamMemberSelector';
import { jiggle } from '../Actions/ActionBuilder/CreateWorkFlow/jiggle';
import { CHART_TYPES } from './CreateChart/constants';
import { StepPieChart } from './CreateChart/pie/StepPieChart';
import { StepBarChart } from './CreateChart/bar/StepBarChart';
import { StepLineChart } from './CreateChart/line/StepLineChart';
import { StepNumberCard } from './CreateChart/number/StepNumberCard';
import { StepPivotChart } from './CreateChart/pivot/StepPivotChart';
import { normalizePivotBarLayout, normalizePivotChartType, normalizePivotDisplayType } from './CreateChart/pivot/display';
import { isChartDateColumn } from './CreateChart/column-utils';
import type { NumberMetric } from './CreateChart/number/types';
import type {
  AggregationType,
  AssignmentSelection,
  ChartDataPoint,
  ChartFormConfig,
  ChartType,
  ColumnInfo,
  DateDisplayFormat,
  DateGrouping,
  EditableChart,
  PivotChartType,
  PivotColorScale,
  PivotDataPoint,
  PivotDisplayType,
  PivotLabelRotation,
  PivotMatrix,
  PivotValueAggregation,
  PivotValueMetric,
} from './CreateChart/types';
import { normalizePivotPageFilterValues } from './CreateChart/types';

interface CreateChartModalProps {
  projectId?: string;
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  editChart?: EditableChart | null;
}

const CHART_PREVIEW_ROW_LIMIT = 2000;
/** From this width up, the preview sits beside the controls. */
const SPLIT_VIEW_QUERY = '(min-width: 1280px)';

function useSplitView() {
  const [split, setSplit] = useState(() => typeof window !== 'undefined' && window.matchMedia(SPLIT_VIEW_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(SPLIT_VIEW_QUERY);
    const update = () => setSplit(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return split;
}

function normalizeChartType(value: string | undefined): ChartType {
  if (value === 'pie' || value === 'bar' || value === 'line' || value === 'number' || value === 'pivot') {
    return value;
  }
  return 'bar';
}

function getDefaultName(chartType: ChartType): string {
  switch (chartType) {
    case 'pie': return 'Category Breakdown';
    case 'bar': return 'Category Comparison';
    case 'line': return 'Trend Overview';
    case 'number': return 'Total Overview';
    case 'pivot': return 'Pivot Analysis';
    default: return 'New Chart';
  }
}

let pivotValueMetricSequence = 0;
function createPivotValueMetric(partial?: Partial<PivotValueMetric>): PivotValueMetric {
  pivotValueMetricSequence += 1;
  return {
    id: `pivot_metric_${Date.now()}_${pivotValueMetricSequence}`,
    aggregation: 'count',
    valueColumnId: '',
    ...partial,
  };
}

function normalizePivotValueAggregation(value: unknown): PivotValueAggregation {
  if (value === 'sum' || value === 'avg' || value === 'count') {
    return value;
  }
  return 'count';
}

function normalizePivotValueMetrics(
  input: unknown,
  fallbackAggregation: AggregationType,
  fallbackValueColumnIds: string[]
): PivotValueMetric[] {
  if (Array.isArray(input)) {
    const normalized = input
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const metric = item as Partial<PivotValueMetric>;
        const aggregation = normalizePivotValueAggregation(metric.aggregation);
        const valueColumnId = typeof metric.valueColumnId === 'string' ? metric.valueColumnId : '';
        return createPivotValueMetric({
          id: typeof metric.id === 'string' && metric.id.length > 0 ? metric.id : undefined,
          aggregation,
          valueColumnId,
        });
      })
      .filter((metric): metric is PivotValueMetric => Boolean(metric));

    if (normalized.length > 0) {
      return normalized;
    }
  }

  const normalizedFallbackAggregation = normalizePivotValueAggregation(fallbackAggregation);
  const fallbackValueColumnId = fallbackValueColumnIds[0] || '';
  return [
    createPivotValueMetric({
      aggregation: normalizedFallbackAggregation,
      valueColumnId: fallbackValueColumnId,
    }),
  ];
}

function sanitizePivotValueMetrics(metrics: PivotValueMetric[]): PivotValueMetric[] {
  return metrics.map((metric) => {
    const aggregation = normalizePivotValueAggregation(metric.aggregation);
    const valueColumnId = typeof metric.valueColumnId === 'string' ? metric.valueColumnId : '';
    return {
      id: metric.id || createPivotValueMetric().id,
      aggregation,
      valueColumnId,
    };
  });
}

export type { ChartFormConfig };

type Tab = 'chart' | 'settings';

/** Something to fix before saving, and where to show it. */
interface Problem {
  message: string;
  area: 'sheet' | 'name' | 'data';
}

function FieldError({ message }: { message?: string }) {
  return message ? <p role="alert" className="text-sm font-medium text-status-red">{message}</p> : null;
}

export default function CreateChartModal({
  projectId,
  open,
  onClose,
  onSuccess,
  editChart,
}: CreateChartModalProps) {
  // State
  const [tab, setTab] = useState<Tab>('chart');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [pendingTableId, setPendingTableId] = useState<string | null>(null);
  // What the chart looked like when the user first touched the editor. Taken then, not
  // on open, so defaults filled in while loading don't count as the user's changes.
  const baselineRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const wideScreen = useSplitView();
  const [previewPane, setPreviewPane] = useState<HTMLDivElement | null>(null);
  const [chartType, setChartType] = useState<ChartType>('bar');
  const [tableId, setTableId] = useState('');
  const [chartName, setChartName] = useState('');
  const [description, setDescription] = useState('');
  const [groupByColumnId, setGroupByColumnId] = useState('');
  const [pivotRowColumnId, setPivotRowColumnId] = useState('');
  const [pivotColumnColumnId, setPivotColumnColumnId] = useState('');
  const [pivotFilterColumnIds, setPivotFilterColumnIds] = useState<string[]>([]);
  const [pivotPageFilterValues, setPivotPageFilterValues] = useState<Record<string, string[]>>({});
  const [pivotFilterOptions, setPivotFilterOptions] = useState<Record<string, string[]>>({});
  const [aggregation, setAggregation] = useState<AggregationType>('count');
  const [valueColumnIds, setValueColumnIds] = useState<string[]>([]);
  const [pivotValueMetrics, setPivotValueMetrics] = useState<PivotValueMetric[]>([]);
  const [dateGrouping, setDateGrouping] = useState<DateGrouping>('day');
  const [dateDisplayFormat, setDateDisplayFormat] = useState<DateDisplayFormat | undefined>(undefined);
  const [assignments, setAssignments] = useState<AssignmentSelection>({ teamIds: [], memberIds: [] });

  // Pie chart styling options
  const [innerRadius, setInnerRadius] = useState(40);
  const [showLabels, setShowLabels] = useState(false);
  const [showLegend, setShowLegend] = useState(true);

  // Bar chart styling options
  const [barOrientation, setBarOrientation] = useState<'vertical' | 'horizontal'>('vertical');
  const [barLayout, setBarLayout] = useState<'single' | 'grouped' | 'stacked'>('single');
  const [showDataLabels, setShowDataLabels] = useState(false);
  const [showXAxis, setShowXAxis] = useState(true);
  const [showYAxis, setShowYAxis] = useState(true);
  const [xAxisLabel, setXAxisLabel] = useState('');
  const [yAxisLabel, setYAxisLabel] = useState('');
  const [barBorderRadius, setBarBorderRadius] = useState(4);
  const [barGap] = useState(8);
  const [categoryGap] = useState(20);
  const [maxBarWidth] = useState(40);
  const [showGrid, setShowGrid] = useState(true);

  // Line chart styling options
  const [lineVariant, setLineVariant] = useState<'line' | 'area'>('line');
  const [lineCurve, setLineCurve] = useState<'linear' | 'monotone' | 'step'>('monotone');
  const [lineWidth, setLineWidth] = useState(2);
  const [lineColor, setLineColor] = useState('#C41E3A');
  const [lineShowDots, setLineShowDots] = useState(true);
  const [lineShowDotsCustomized, setLineShowDotsCustomized] = useState(false);
  const [lineDotSize, setLineDotSize] = useState(3);
  const [lineAreaOpacity, setLineAreaOpacity] = useState(0.3);

  // Number card styling options
  const [numberValueColor, setNumberValueColor] = useState('#0F172A');
  const [numberLabelPosition, setNumberLabelPosition] = useState<'above' | 'below' | 'hidden'>('below');
  const [numberPrefix, setNumberPrefix] = useState('');
  const [numberSuffix, setNumberSuffix] = useState('');
  const [numberFormat, setNumberFormat] = useState<'full' | 'compact'>('full');
  const [numberMetrics, setNumberMetrics] = useState<NumberMetric[]>([]);
  const [numberLayout, setNumberLayout] = useState<'stacked' | 'grid' | 'inline'>('stacked');

  // Pivot styling options
  const [pivotDisplayType, setPivotDisplayType] = useState<PivotDisplayType>('table');
  const [pivotChartType, setPivotChartType] = useState<PivotChartType>('table');
  const [pivotColorScale, setPivotColorScale] = useState<PivotColorScale>('sequential');
  const [pivotColorMin, setPivotColorMin] = useState('#EFF6FF');
  const [pivotColorMid, setPivotColorMid] = useState('#FFFFFF');
  const [pivotColorMax, setPivotColorMax] = useState('#0EA5E9');
  const [pivotShowCellValues, setPivotShowCellValues] = useState(true);
  const [pivotShowLegend, setPivotShowLegend] = useState(true);
  const [pivotLabelRotation, setPivotLabelRotation] = useState<PivotLabelRotation>(0);
  const [pivotShowTableWithNumber, setPivotShowTableWithNumber] = useState(true);
  const [pivotColumnTitles, setPivotColumnTitles] = useState<Record<string, string>>({});
  const [pivotFilters, setPivotFilters] = useState<{ columns?: string[]; rows?: string[] }>({});

  // Data State
  const [columns, setColumns] = useState<ColumnInfo[]>([]);
  const [previewData, setPreviewData] = useState<ChartDataPoint[]>([]);
  const [pivotPreviewData, setPivotPreviewData] = useState<PivotDataPoint[]>([]);
  const [pivotPreviewMatrix, setPivotPreviewMatrix] = useState<PivotMatrix | null>(null);

  // Loading State
  const [loadingColumns, setLoadingColumns] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const previewAbortRef = useRef<AbortController | null>(null);
  const previewRequestIdRef = useRef(0);

  const isEditMode = Boolean(editChart);
  const requiresValueColumn = aggregation === 'sum' || aggregation === 'avg';
  const isPivotChart = chartType === 'pivot';
  const selectedGroupColumn = useMemo(
    () => columns.find((column) => column.id === groupByColumnId),
    [columns, groupByColumnId]
  );
  const selectedPivotRowColumn = useMemo(
    () => columns.find((column) => column.id === pivotRowColumnId),
    [columns, pivotRowColumnId]
  );
  const selectedPivotColumnColumn = useMemo(
    () => columns.find((column) => column.id === pivotColumnColumnId),
    [columns, pivotColumnColumnId]
  );
  const supportsDateGrouping = isPivotChart
    ? isChartDateColumn(selectedPivotRowColumn) || isChartDateColumn(selectedPivotColumnColumn)
    : isChartDateColumn(selectedGroupColumn);
  const sanitizedPivotMetrics = useMemo(
    () => sanitizePivotValueMetrics(pivotValueMetrics),
    [pivotValueMetrics]
  );
  const primaryPivotMetric = sanitizedPivotMetrics[0];
  const numberMetricQueryMetrics = useMemo(
    () => numberMetrics.map((metric) => ({
      id: metric.id,
      aggregation: metric.aggregation,
      valueColumnId: metric.valueColumnId,
    })),
    [numberMetrics]
  );

  // Effects
  useEffect(() => {
    if (!open) return;

    baselineRef.current = null;
    setTab('chart');
    setProblem(null);
    setConfirmDiscard(false);
    setPendingTableId(null);

    if (editChart) {
      setChartType(normalizeChartType(editChart.chartType));
      setTableId(editChart.tableId);
      setChartName(editChart.name);
      setDescription(editChart.config?.description || '');
      const normalizedEditChartType = normalizeChartType(editChart.chartType);
      const isEditingPivotChart = normalizedEditChartType === 'pivot';
      setGroupByColumnId(editChart.config?.groupByColumnId || '');
      const cfg = editChart.config;
      const legacyPivotChartType = cfg.pivotChartType as unknown;
      const nextPivotDisplayType = normalizePivotDisplayType(cfg.pivotDisplayType, legacyPivotChartType);
      const nextPivotChartType = normalizePivotChartType(
        nextPivotDisplayType === 'table' || nextPivotDisplayType === 'heatmap'
          ? nextPivotDisplayType
          : legacyPivotChartType
      );
      setPivotRowColumnId(cfg.pivotRowColumnId || '');
      setPivotColumnColumnId(cfg.pivotColumnColumnId || '');
      setPivotFilterColumnIds(cfg.pivotFilterColumnIds || []);
      setPivotPageFilterValues(normalizePivotPageFilterValues(cfg.pivotPageFilterValues));
      const legacyValueColumnIds = cfg.valueColumnIds || (cfg.valueColumnId ? [cfg.valueColumnId] : []);
      if (isEditingPivotChart) {
        const normalizedPivotMetrics = normalizePivotValueMetrics(
          cfg.pivotValueMetrics,
          cfg.aggregation || 'count',
          legacyValueColumnIds
        );
        setPivotValueMetrics(normalizedPivotMetrics);
        setAggregation(normalizedPivotMetrics[0]?.aggregation ?? (cfg.aggregation || 'count'));
        setValueColumnIds(normalizedPivotMetrics[0]?.valueColumnId ? [normalizedPivotMetrics[0].valueColumnId] : []);
      } else {
        setAggregation(cfg.aggregation || 'count');
        setValueColumnIds(legacyValueColumnIds);
        setPivotValueMetrics([]);
      }
      setDateGrouping(cfg.dateGrouping ?? 'day');
      setDateDisplayFormat(cfg.dateDisplayFormat ?? undefined);
      setAssignments(cfg.assignments || { teamIds: [], memberIds: [] });
      setInnerRadius(cfg.innerRadius ?? 40);
      setShowLabels(cfg.showLabels ?? false);
      setShowLegend(cfg.showLegend ?? true);
      setBarOrientation(cfg.barOrientation || 'vertical');
      setBarLayout(normalizePivotBarLayout(cfg.barLayout, legacyPivotChartType));
      setShowDataLabels(cfg.showDataLabels || false);
      setShowXAxis(cfg.showXAxis ?? true);
      setShowYAxis(cfg.showYAxis ?? true);
      setXAxisLabel(cfg.xAxisLabel || '');
      setYAxisLabel(cfg.yAxisLabel || '');
      setBarBorderRadius(cfg.barBorderRadius ?? 4);
      setShowGrid(cfg.showGrid ?? true);
      setLineVariant(cfg.lineVariant ?? 'line');
      setLineCurve(cfg.lineCurve ?? 'monotone');
      setLineWidth(cfg.lineWidth ?? 2);
      setLineColor(cfg.lineColor ?? '#C41E3A');
      setLineShowDots(cfg.lineShowDots ?? true);
      setLineShowDotsCustomized(cfg.lineShowDots !== undefined);
      setLineDotSize(cfg.lineDotSize ?? 3);
      setLineAreaOpacity(cfg.lineAreaOpacity ?? 0.3);
      setNumberValueColor(cfg.numberValueColor ?? '#0F172A');
      setNumberLabelPosition(cfg.numberLabelPosition ?? 'below');
      setNumberPrefix(cfg.numberPrefix ?? '');
      setNumberSuffix(cfg.numberSuffix ?? '');
      setNumberFormat(cfg.numberFormat ?? 'full');
      setNumberMetrics(Array.isArray(cfg.numberMetrics) ? cfg.numberMetrics : []);
      setNumberLayout(cfg.numberLayout ?? 'stacked');
      setPivotDisplayType(nextPivotDisplayType);
      setPivotChartType(nextPivotChartType);
      setPivotColorScale(cfg.pivotColorScale ?? 'sequential');
      setPivotColorMin(cfg.pivotColorMin ?? '#EFF6FF');
      setPivotColorMid(cfg.pivotColorMid ?? '#FFFFFF');
      setPivotColorMax(cfg.pivotColorMax ?? '#0EA5E9');
      setPivotShowCellValues(cfg.pivotShowCellValues ?? true);
      setPivotShowLegend(cfg.pivotShowLegend ?? true);
      setPivotLabelRotation(cfg.pivotLabelRotation ?? 0);
      setPivotShowTableWithNumber(cfg.pivotShowTableWithNumber ?? true);
      setPivotColumnTitles(cfg.pivotColumnTitles ?? {});
      setPivotFilters(cfg.pivotFilters ?? {});
      setPivotPreviewData([]);
      setPivotPreviewMatrix(null);
      setError('');
    } else {
      setChartType('bar');
      setTableId('');
      setChartName(getDefaultName('bar'));
      setDescription('');
      setGroupByColumnId('');
      setPivotRowColumnId('');
      setPivotColumnColumnId('');
      setPivotFilterColumnIds([]);
      setPivotPageFilterValues({});
      setAggregation('count');
      setValueColumnIds([]);
      setPivotValueMetrics([]);
      setDateGrouping('day');
      setDateDisplayFormat(undefined);
      setAssignments({ teamIds: [], memberIds: [] });
      setInnerRadius(40);
      setShowLabels(false);
      setShowLegend(true);
      setBarOrientation('vertical');
      setBarLayout('single');
      setShowDataLabels(false);
      setShowXAxis(true);
      setShowYAxis(true);
      setXAxisLabel('');
      setYAxisLabel('');
      setBarBorderRadius(4);
      setShowGrid(true);
      setLineVariant('line');
      setLineCurve('monotone');
      setLineWidth(2);
      setLineColor('#C41E3A');
      setLineShowDots(true);
      setLineShowDotsCustomized(false);
      setLineDotSize(3);
      setLineAreaOpacity(0.3);
      setNumberValueColor('#0F172A');
      setNumberLabelPosition('below');
      setNumberPrefix('');
      setNumberSuffix('');
      setNumberFormat('full');
      setNumberMetrics([]);
      setNumberLayout('stacked');
      setPivotDisplayType('table');
      setPivotChartType('table');
      setPivotColorScale('sequential');
      setPivotColorMin('#EFF6FF');
      setPivotColorMid('#FFFFFF');
      setPivotColorMax('#0EA5E9');
      setPivotShowCellValues(true);
      setPivotShowLegend(true);
      setPivotLabelRotation(0);
      setPivotShowTableWithNumber(true);
      setPivotColumnTitles({});
      setPivotFilters({});
      setPreviewData([]);
      setPivotPreviewData([]);
      setPivotPreviewMatrix(null);
      setError('');
    }
  }, [open, editChart]);

  useEffect(() => {
    if (open) return;
    previewAbortRef.current?.abort();
    previewAbortRef.current = null;
    setLoadingPreview(false);
  }, [open]);

  useEffect(() => {
    return () => {
      previewAbortRef.current?.abort();
    };
  }, []);

  // Fetch Columns
  useEffect(() => {
    if (!projectId || !tableId) {
      setColumns([]);
      return;
    }

    let cancelled = false;
    const fetchColumns = async () => {
      setLoadingColumns(true);
      try {
        const response = await fetch(`/api/admin/projects/${projectId}/charts/data`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ tableId, columnsOnly: true }),
        });
        const payload = await response.json();
        if (!cancelled && payload.success) {
          setColumns(payload.columns || []);
        }
      } catch (fetchError) {
        console.error('Failed to fetch chart columns:', fetchError);
      } finally {
        if (!cancelled) setLoadingColumns(false);
      }
    };

    fetchColumns();
    return () => { cancelled = true; };
  }, [projectId, tableId]);

  // Auto-set Defaults
  useEffect(() => {
    if (chartType === 'number' || chartType === 'pivot') {
      setGroupByColumnId('');
    }
  }, [chartType]);

  useEffect(() => {
    if (chartType !== 'pivot' || pivotValueMetrics.length === 0) return;

    const primaryMetric = pivotValueMetrics[0];
    const nextAggregation = primaryMetric.aggregation;
    const nextValueColumnIds = primaryMetric.valueColumnId ? [primaryMetric.valueColumnId] : [];

    if (aggregation !== nextAggregation) {
      setAggregation(nextAggregation);
    }

    const sameValueSelection = valueColumnIds.length === nextValueColumnIds.length
      && valueColumnIds.every((value, index) => value === nextValueColumnIds[index]);
    if (!sameValueSelection) {
      setValueColumnIds(nextValueColumnIds);
    }
  }, [chartType, pivotValueMetrics, aggregation, valueColumnIds]);

  useEffect(() => {
    if (aggregation === 'count' || aggregation === 'countDistinct') {
      // Number cards support optional column-based count (COUNT(column)) and countDistinct.
      if (chartType === 'number' || chartType === 'pivot') return;
      setValueColumnIds([]);
      return;
    }
    // Don't auto-select for multiple columns, user should choose
  }, [aggregation, chartType]);

  useEffect(() => {
    if (!groupByColumnId && chartType !== 'number' && chartType !== 'pivot' && columns.length > 0 && !isEditMode) {
      setGroupByColumnId(columns[0].id);
    }
  }, [groupByColumnId, chartType, columns, isEditMode]);

  // Note: No auto-select for pivotRowColumnId — user drags fields into Rows manually

  useEffect(() => {
    if (!isEditMode) {
      setChartName((prev) => {
        const defaults = ['Category Breakdown', 'Category Comparison', 'Trend Overview', 'Total Overview', 'Pivot Analysis', 'New Chart', ''];
        if (defaults.includes(prev.trim())) {
          return getDefaultName(chartType);
        }
        return prev;
      });
    }
  }, [chartType, isEditMode]);

  useEffect(() => {
    if (chartType !== 'line' || lineShowDotsCustomized) return;
    setLineShowDots(previewData.length <= 20);
  }, [chartType, previewData.length, lineShowDotsCustomized]);

  // Fetch Preview
  const fetchPreview = useCallback(async () => {
    if (!projectId || !tableId) return;

    if (isPivotChart && !pivotRowColumnId && !pivotColumnColumnId) {
      setPivotPreviewData([]);
      setPivotPreviewMatrix(null);
      return;
    }
    if (!isPivotChart && chartType !== 'number' && !groupByColumnId) {
      setPreviewData([]);
      return;
    }
    if (isPivotChart) {
      if (sanitizedPivotMetrics.length === 0) {
        setPivotPreviewData([]);
        setPivotPreviewMatrix(null);
        return;
      }
      const invalidPivotMetric = sanitizedPivotMetrics.find(
        (metric) => (metric.aggregation === 'sum' || metric.aggregation === 'avg') && !metric.valueColumnId
      );
      if (invalidPivotMetric) {
        setPivotPreviewData([]);
        setPivotPreviewMatrix(null);
        return;
      }
    } else if (requiresValueColumn && valueColumnIds.length === 0) {
      if (isPivotChart) {
        setPivotPreviewData([]);
        setPivotPreviewMatrix(null);
      } else {
        setPreviewData([]);
      }
      return;
    }

    previewAbortRef.current?.abort();
    const abortController = new AbortController();
    previewAbortRef.current = abortController;
    const requestId = previewRequestIdRef.current + 1;
    previewRequestIdRef.current = requestId;

    const requestPreview = async (requestBody: Record<string, unknown>) => {
      const response = await fetch(`/api/admin/projects/${projectId}/charts/data`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        signal: abortController.signal,
        body: JSON.stringify({
          ...requestBody,
          preview: true,
          previewRowLimit: CHART_PREVIEW_ROW_LIMIT,
        }),
      });
      return response.json();
    };

    setLoadingPreview(true);
    try {
      if (chartType === 'number' && numberMetricQueryMetrics.length > 0) {
        const payload = await requestPreview({
          tableId,
          chartType: 'number',
          numberMetrics: numberMetricQueryMetrics.map((metric) => ({
            id: metric.id,
            aggregation: metric.aggregation,
            valueColumnId: metric.valueColumnId,
          })),
        });
        const metricRows = Array.isArray(payload?.data)
          ? payload.data as Array<{ name?: string; value?: number | string | null; valuePattern?: string }>
          : [];
        const metricRowById = new Map(
          metricRows.map((row) => [String(row.name ?? ''), row])
        );
        const metricData = numberMetricQueryMetrics.map((metric) => {
          const matched = metricRowById.get(metric.id);
          return {
            name: metric.id,
            value: Number(matched?.value ?? 0) || 0,
            valuePattern: typeof matched?.valuePattern === 'string' ? matched.valuePattern : undefined,
          };
        });

        if (previewRequestIdRef.current !== requestId) return;
        setPreviewData(metricData);
        setPivotPreviewData([]);
        setPivotPreviewMatrix(null);
        return;
      }

      const shouldIncludeCountColumn = chartType === 'number' && aggregation === 'count' && valueColumnIds.length > 0;
      const payload = await requestPreview({
        tableId,
        chartType,
        aggregation: isPivotChart ? (primaryPivotMetric?.aggregation ?? 'count') : aggregation,
        valueColumnIds: isPivotChart
          ? (primaryPivotMetric?.valueColumnId ? [primaryPivotMetric.valueColumnId] : undefined)
          : (requiresValueColumn || shouldIncludeCountColumn) ? valueColumnIds : undefined,
        groupByColumnId: !isPivotChart && chartType !== 'number' ? groupByColumnId : undefined,
        dateGrouping: chartType !== 'number' && supportsDateGrouping ? dateGrouping : undefined,
        dateDisplayFormat: chartType !== 'number' && supportsDateGrouping ? dateDisplayFormat : undefined,
        pivotRowColumnId: isPivotChart && pivotRowColumnId ? pivotRowColumnId : undefined,
        pivotColumnColumnId: isPivotChart && pivotColumnColumnId ? pivotColumnColumnId : undefined,
        pivotFilterColumnIds: isPivotChart ? pivotFilterColumnIds : undefined,
        pivotFilterValues: isPivotChart && Object.keys(pivotPageFilterValues).length > 0 ? pivotPageFilterValues : undefined,
        pivotValueMetrics: isPivotChart ? sanitizedPivotMetrics : undefined,
      });

      if (previewRequestIdRef.current !== requestId) return;
      if (payload.success) {
        if (isPivotChart) {
          setPivotPreviewData(payload.data || []);
          setPivotPreviewMatrix(payload.pivot || null);
          if (payload.filterOptions) {
            setPivotFilterOptions(payload.filterOptions);
          }
          setPreviewData([]);
        } else {
          const points = (payload.data || []).map((item: ChartDataPoint) => ({
            ...item,
            valuePattern: item.valuePattern ?? payload.valuePattern,
          }));
          setPreviewData(points);
          setPivotPreviewData([]);
          setPivotPreviewMatrix(null);
        }
      }
    } catch (previewError) {
      if (previewError instanceof DOMException && previewError.name === 'AbortError') {
        return;
      }
      console.error('Failed to fetch chart preview:', previewError);
    } finally {
      if (previewRequestIdRef.current === requestId) {
        setLoadingPreview(false);
      }
    }
  }, [
    projectId,
    tableId,
    chartType,
    isPivotChart,
    groupByColumnId,
    pivotRowColumnId,
    pivotColumnColumnId,
    pivotFilterColumnIds,
    pivotPageFilterValues,
    sanitizedPivotMetrics,
    primaryPivotMetric,
    aggregation,
    requiresValueColumn,
    valueColumnIds,
    numberMetricQueryMetrics,
    dateGrouping,
    dateDisplayFormat,
    supportsDateGrouping,
  ]);

  // Debounced Preview
  useEffect(() => {
    if (!open) return;
    // Trigger preview even if step < 3, assuming we have enough data
    const timer = setTimeout(fetchPreview, 300);
    return () => clearTimeout(timer);
  }, [open, fetchPreview]);


  const findProblem = (): Problem | null => {
    if (!tableId) return { message: 'Choose a sheet.', area: 'sheet' };
    if (!chartName.trim()) return { message: 'Give the chart a name.', area: 'name' };
    if (columns.length === 0) return { message: 'The sheet columns could not be loaded. Choose the sheet again.', area: 'sheet' };

    const data = (message: string): Problem => ({ message, area: 'data' });
    if (chartType === 'pivot') {
      if (!pivotRowColumnId && !pivotColumnColumnId) return data('Add at least one Row or Column field to the pivot.');
      if (sanitizedPivotMetrics.length === 0) return data('Add at least one value to the pivot.');
      if (sanitizedPivotMetrics.some((metric) => (metric.aggregation === 'sum' || metric.aggregation === 'avg') && !metric.valueColumnId)) {
        return data('Choose a number column for each Sum or Average value.');
      }
      return null;
    }
    if (chartType === 'number') {
      if (numberMetrics.some((metric) => (metric.aggregation === 'sum' || metric.aggregation === 'avg' || metric.aggregation === 'countDistinct') && !metric.valueColumnId)) {
        return data('Choose a column for each Sum, Average or Count Unique metric.');
      }
    } else if (!groupByColumnId) {
      return data('Choose a label column (Category).');
    }
    if (requiresValueColumn && valueColumnIds.length === 0) return data('Choose a value column for this calculation.');
    return null;
  };

  const buildPayload = () => {
    const resolvedAggregation = chartType === 'pivot'
      ? (primaryPivotMetric?.aggregation ?? 'count')
      : aggregation;
    const resolvedValueColumnIds = chartType === 'pivot'
      ? (primaryPivotMetric?.valueColumnId ? [primaryPivotMetric.valueColumnId] : [])
      : valueColumnIds;

    const config: ChartFormConfig = {
      groupByColumnId: chartType === 'number' || chartType === 'pivot' ? undefined : groupByColumnId,
      aggregation: resolvedAggregation,
      valueColumnIds: resolvedValueColumnIds.length > 0 ? resolvedValueColumnIds : undefined,
      valueColumnId: resolvedValueColumnIds[0], // LEGACY
      pivotValueMetrics: chartType === 'pivot' && sanitizedPivotMetrics.length > 0 ? sanitizedPivotMetrics : undefined,
      dateGrouping: chartType !== 'number' && supportsDateGrouping ? dateGrouping : undefined,
      dateDisplayFormat: chartType !== 'number' && supportsDateGrouping ? dateDisplayFormat : undefined,
      pivotRowColumnId: chartType === 'pivot' && pivotRowColumnId ? pivotRowColumnId : undefined,
      pivotColumnColumnId: chartType === 'pivot' && pivotColumnColumnId ? pivotColumnColumnId : undefined,
      pivotFilterColumnIds: chartType === 'pivot' ? pivotFilterColumnIds : undefined,
      pivotDisplayType: chartType === 'pivot' ? pivotDisplayType : undefined,
      pivotChartType: chartType === 'pivot' && (pivotDisplayType === 'table' || pivotDisplayType === 'heatmap') ? pivotDisplayType : undefined,
      pivotColorScale: chartType === 'pivot' ? pivotColorScale : undefined,
      pivotColorMin: chartType === 'pivot' ? pivotColorMin : undefined,
      pivotColorMid: chartType === 'pivot' ? pivotColorMid : undefined,
      pivotColorMax: chartType === 'pivot' ? pivotColorMax : undefined,
      pivotShowCellValues: chartType === 'pivot' ? pivotShowCellValues : undefined,
      pivotShowLegend: chartType === 'pivot' ? pivotShowLegend : undefined,
      pivotLabelRotation: chartType === 'pivot' ? pivotLabelRotation : undefined,
      pivotShowTableWithNumber: chartType === 'pivot' ? pivotShowTableWithNumber : undefined,
      pivotColumnTitles: chartType === 'pivot' && Object.keys(pivotColumnTitles).length > 0 ? pivotColumnTitles : undefined,
      pivotFilters: chartType === 'pivot' && (pivotFilters.columns?.length || pivotFilters.rows?.length) ? pivotFilters : undefined,
      pivotPageFilterValues: chartType === 'pivot' && Object.keys(pivotPageFilterValues).length > 0
        ? pivotPageFilterValues
        : undefined,
      assignments, // Include assignments in config
      description, // Include description in config
      innerRadius, // Pie chart donut hole size
      showLabels, // Pie chart label lines
      showLegend, // Pie chart legend
      // Bar options — skip for pivot when display type is not bar
      ...(!isPivotChart || pivotDisplayType === 'bar' ? {
        barOrientation,
        barLayout,
        barBorderRadius,
        barGap,
        categoryGap,
        maxBarWidth,
      } : {}),
      // Shared display options
      showDataLabels,
      showXAxis,
      showYAxis,
      xAxisLabel,
      yAxisLabel,
      showGrid,
      // Line options — skip for pivot when display type is not line
      ...(!isPivotChart || pivotDisplayType === 'line' ? {
        lineVariant,
        lineCurve,
        lineWidth,
        lineColor,
        lineShowDots,
        lineDotSize,
        lineAreaOpacity,
      } : {}),
      // Number card options — save for standalone number charts AND pivot number display
      ...(chartType === 'number' || (isPivotChart && pivotDisplayType === 'number') ? {
        numberValueColor,
        numberLabelPosition,
        numberPrefix,
        numberSuffix,
        numberFormat,
        numberMetrics: numberMetrics.length > 0 ? numberMetrics : undefined,
        numberLayout,
      } : {}),
    };

    return { name: chartName.trim(), chartType, tableId, config };
  };

  const snapshot = JSON.stringify(buildPayload());
  const isDirty = baselineRef.current !== null && snapshot !== baselineRef.current;

  const rememberBaseline = () => {
    if (baselineRef.current === null && !loadingColumns) baselineRef.current = snapshot;
  };

  // An error is stale as soon as anything changes.
  useEffect(() => {
    setProblem(null);
    setError('');
  }, [snapshot]);

  useEffect(() => {
    if (!open || !isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [open, isDirty]);

  const showProblem = (next: Problem) => {
    setProblem(next);
    setTab('chart');
    // Wait for the tab to render before scrolling to the problem.
    setTimeout(() => {
      const element = document.getElementById(`chart-${next.area}`);
      element?.scrollIntoView({ behavior: 'smooth', block: next.area === 'data' ? 'start' : 'center' });
      if (next.area === 'name') element?.querySelector('input')?.focus({ preventScroll: true });
      jiggle(element);
    }, 50);
  };

  const selectTab = (next: Tab) => {
    setTab(next);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  /** Switches sheet and forgets every choice that pointed at the old sheet's columns. */
  const selectSheet = (nextTableId: string) => {
    setPendingTableId(null);
    setTableId(nextTableId);
    setColumns([]);
    setGroupByColumnId('');
    setValueColumnIds([]);
    setAggregation('count');
    setDateDisplayFormat(undefined);
    setPivotRowColumnId('');
    setPivotColumnColumnId('');
    setPivotFilterColumnIds([]);
    setPivotPageFilterValues({});
    setPivotFilterOptions({});
    setPivotValueMetrics([]);
    setPivotColumnTitles({});
    setPivotFilters({});
    setNumberMetrics([]);
    setPreviewData([]);
    setPivotPreviewData([]);
    setPivotPreviewMatrix(null);
  };

  const requestSheet = (nextTableId: string) => {
    if (nextTableId === tableId) return;
    const hasColumnWork = Boolean(tableId) && (isEditMode || valueColumnIds.length > 0 || numberMetrics.length > 0
      || Boolean(pivotRowColumnId || pivotColumnColumnId) || pivotFilterColumnIds.length > 0);
    if (hasColumnWork) setPendingTableId(nextTableId);
    else selectSheet(nextTableId);
  };

  const requestClose = () => {
    if (saving) return;
    if (isDirty) setConfirmDiscard(true);
    else onClose();
  };

  const handleSubmit = async () => {
    const found = findProblem();
    if (found) {
      showProblem(found);
      return;
    }

    if (!projectId) {
      setError('Project ID is missing.');
      return;
    }

    setSaving(true);
    setError('');

    try {
      const url = isEditMode && editChart
        ? `/api/admin/projects/${projectId}/charts/${editChart.id}`
        : `/api/admin/projects/${projectId}/charts`;

      const response = await fetch(url, {
        method: isEditMode ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(buildPayload()),
      });

      const payload = await response.json();
      if (!payload.success) {
        setError(payload.error || 'Failed to save chart.');
        return;
      }

      onSuccess();
      onClose();
    } catch (submitError) {
      console.error('Failed to save chart:', submitError);
      setError('Failed to save chart. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'chart', label: 'Chart' },
    { id: 'settings', label: 'Settings' },
  ];
  const problemAt = (area: Problem['area']) => (problem?.area === area ? problem.message : undefined);
  const splitView = wideScreen && tab === 'chart';
  const previewTarget = splitView ? previewPane : null;
  // Wider than the action editor for pivots, which place fields side by side.
  const pageWidth = isPivotChart ? 'max-w-4xl' : 'max-w-2xl';

  return (
    <>
      <Dialog open={open} onOpenChange={(isOpen) => !isOpen && requestClose()} closeOnBackdropClick={false} className="fixed inset-0 max-w-none">
        <div
          data-chart-modal="true"
          onPointerDownCapture={rememberBaseline}
          onKeyDownCapture={rememberBaseline}
          className="flex h-full w-full flex-col bg-background text-foreground"
        >
          {/* Top bar: one row on wider screens; the tabs wrap below on phones. */}
          <header className="flex flex-shrink-0 flex-wrap items-center gap-x-2 border-b border-border bg-card px-2 sm:grid sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:px-4">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5">
              <button
                type="button"
                onClick={requestClose}
                disabled={saving}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
                aria-label="Close editor"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <DialogTitle className="truncate text-sm font-semibold leading-tight sm:text-base">
                  {chartName.trim() || 'Untitled chart'}
                </DialogTitle>
                <DialogDescription className="truncate text-xs leading-tight text-muted-foreground">
                  {isEditMode ? 'Editing chart' : 'New chart'}{isDirty ? ' · Unsaved changes' : ''}
                </DialogDescription>
              </div>
            </div>
            <nav className="order-last flex w-full justify-center gap-6 sm:order-none sm:w-auto sm:self-stretch" role="tablist" aria-label="Chart editor">
              {tabs.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`chart-tab-${id}`}
                  aria-controls="chart-editor-panel"
                  aria-selected={tab === id}
                  onClick={() => selectTab(id)}
                  className={cn(
                    // The matching top border keeps the label centred above the underline.
                    'border-y-2 border-t-transparent px-2 py-1 text-sm font-semibold transition-colors',
                    tab === id ? 'border-b-primary text-primary' : 'border-b-transparent text-muted-foreground hover:text-foreground'
                  )}
                >
                  {label}
                </button>
              ))}
            </nav>
            <div className="flex flex-shrink-0 items-center gap-2 py-1.5 sm:justify-self-end">
              {!wideScreen && tab === 'chart' && tableId && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 border-border bg-card px-2 text-xs"
                  onClick={() => {
                    const heading = scrollRef.current?.querySelector<HTMLElement>('[data-chart-preview-heading]');
                    heading?.focus({ preventScroll: true });
                    heading?.scrollIntoView({ block: 'start' });
                  }}
                >
                  Preview
                </Button>
              )}
              <Button
                type="button"
                onClick={handleSubmit}
                disabled={saving || loadingColumns || (isEditMode && !isDirty)}
                className="h-8 px-3 text-xs disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
              >
                {saving ? (
                  <span className="popup-button-loading">
                    <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
                    {isEditMode ? 'Saving...' : 'Publishing...'}
                  </span>
                ) : (
                  isEditMode ? 'Save' : 'Publish'
                )}
              </Button>
            </div>
          </header>

          {error && (
            <div role="alert" className="flex-shrink-0 border-b border-destructive/20 bg-destructive/10 px-4 py-2 text-center text-sm font-medium text-status-red">
              {error}
            </div>
          )}

          {/* Toggling the split only changes classes around the controls, so they keep their state. */}
          <div className="flex min-h-0 flex-1">
            {splitView && (
              <section data-chart-preview-pane="true" aria-label="Preview pane" className="min-w-0 flex-1 overflow-auto border-r border-border px-4 py-3 xl:px-5 xl:py-4">
                {tableId ? (
                  <div ref={setPreviewPane} className="mx-auto w-full max-w-5xl" />
                ) : (
                  <div className="mx-auto max-w-5xl space-y-2">
                    <h2 className="text-sm font-semibold text-foreground">Preview</h2>
                    <p className="rounded-lg border border-dashed border-border bg-card p-5 text-sm text-muted-foreground">
                      Choose a sheet to preview the chart.
                    </p>
                  </div>
                )}
              </section>
            )}
          <div
            ref={scrollRef}
            data-chart-step-viewport="true"
            id="chart-editor-panel"
            role="tabpanel"
            aria-labelledby={`chart-tab-${tab}`}
            className={cn(
              'min-h-0 overflow-y-auto overflow-x-hidden px-3 py-3 sm:px-4',
              splitView ? 'w-[46%] max-w-[780px] shrink-0' : 'flex-1 sm:py-4'
            )}
          >
            <div className={cn('mx-auto w-full space-y-3 pb-8', splitView ? 'max-w-none' : pageWidth)}>
              {tab === 'settings' ? (
                <section className="rounded-lg border border-border bg-card p-3 sm:p-4">
                  <MultiTeamMemberSelector
                    projectId={projectId}
                    value={assignments}
                    onChange={setAssignments}
                    label="Who can see this chart"
                    helpText="Choose teams or individual members."
                    className="w-full"
                  />
                </section>
              ) : (
                <>
                  <div className="rounded-lg border border-border bg-card">
                    <div id="chart-sheet" className="space-y-1 border-b border-border px-3 py-2.5 sm:px-4">
                      <TableSelector
                        projectId={projectId}
                        value={tableId}
                        onValueChange={requestSheet}
                        required
                        label="Sheet"
                        className="[&_button#table-selector]:h-9 [&_button#table-selector]:rounded-md [&_button#table-selector]:border-input [&_button#table-selector:focus-visible]:outline [&_button#table-selector:focus-visible]:outline-1 [&_button#table-selector:focus-visible]:outline-ring"
                      />
                      <FieldError message={problemAt('sheet')} />
                    </div>

                    <div className="space-y-2.5 px-3 py-3 sm:px-4">
                      <div className="space-y-1">
                        <p id="chart-type-label" className="text-sm font-medium">Chart type</p>
                        <div className="flex flex-wrap gap-1" role="radiogroup" aria-labelledby="chart-type-label">
                          {CHART_TYPES.map((option) => (
                            <button
                              key={option.id}
                              type="button"
                              role="radio"
                              aria-checked={chartType === option.id}
                              title={option.description}
                              onClick={() => setChartType(option.id)}
                              className={cn(
                                'inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors',
                                chartType === option.id ? 'border-primary-line bg-primary-soft text-primary' : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                              )}
                            >
                              <option.icon className="size-3.5" aria-hidden="true" />
                              {option.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div id="chart-name" className="space-y-1">
                        <label className="block space-y-1">
                          <span className="block text-sm font-medium">Chart name</span>
                          <input
                            value={chartName}
                            onChange={(event) => setChartName(event.target.value)}
                            placeholder="Untitled chart"
                            aria-invalid={Boolean(problemAt('name'))}
                            className={cn(
                              'h-9 w-full rounded-md border bg-background px-2.5 text-base text-foreground placeholder:text-muted-foreground sm:text-sm',
                              problemAt('name') ? 'border-destructive' : 'border-input'
                            )}
                          />
                        </label>
                        <FieldError message={problemAt('name')} />
                      </div>
                      <label className="block space-y-1">
                        <span className="block text-sm font-medium">Description <span className="font-normal text-muted-foreground">(optional)</span></span>
                        <textarea
                          value={description}
                          onChange={(event) => setDescription(event.target.value)}
                          rows={1}
                          className="block min-h-9 w-full resize-y rounded-md border border-input bg-background px-2.5 py-1.5 text-base text-foreground sm:text-sm"
                        />
                      </label>
                    </div>
                  </div>

                  {!tableId ? (
                    !splitView && <p className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
                      Choose a sheet to start building your chart.
                    </p>
                  ) : (
                    <section id="chart-data" className="space-y-2">
                      <FieldError message={problemAt('data')} />
                      {/* Remounts for a new sheet: the number card keeps its own copy of its metrics. */}
                      <div key={tableId} className="min-w-0 text-sm">
                        {chartType === 'pie' ? (
                          <StepPieChart
                            previewTarget={previewTarget}
                            tableId={tableId}
                            chartName={chartName}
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
                            previewData={previewData}
                            loadingPreview={loadingPreview}
                            innerRadius={innerRadius}
                            setInnerRadius={setInnerRadius}
                            showLabels={showLabels}
                            setShowLabels={setShowLabels}
                            showLegend={showLegend}
                            setShowLegend={setShowLegend}
                          />
                        ) : chartType === 'bar' ? (
                          <StepBarChart
                            previewTarget={previewTarget}
                            tableId={tableId}
                            chartName={chartName}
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
                            previewData={previewData}
                            loadingPreview={loadingPreview}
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
                        ) : chartType === 'line' ? (
                          <StepLineChart
                            previewTarget={previewTarget}
                            tableId={tableId}
                            chartName={chartName}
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
                            previewData={previewData}
                            loadingPreview={loadingPreview}
                            lineVariant={lineVariant}
                            setLineVariant={setLineVariant}
                            lineCurve={lineCurve}
                            setLineCurve={setLineCurve}
                            lineWidth={lineWidth}
                            setLineWidth={setLineWidth}
                            lineColor={lineColor}
                            setLineColor={setLineColor}
                            lineShowDots={lineShowDots}
                            setLineShowDots={(value) => {
                              setLineShowDots(value);
                              setLineShowDotsCustomized(true);
                            }}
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
                        ) : chartType === 'pivot' ? (
                          <StepPivotChart
                            previewTarget={previewTarget}
                            tableId={tableId}
                            chartName={chartName}
                            setChartName={setChartName}
                            loadingColumns={loadingColumns}
                            columns={columns}
                            pivotRowColumnId={pivotRowColumnId}
                            setPivotRowColumnId={setPivotRowColumnId}
                            pivotColumnColumnId={pivotColumnColumnId}
                            setPivotColumnColumnId={setPivotColumnColumnId}
                            pivotFilterColumnIds={pivotFilterColumnIds}
                            setPivotFilterColumnIds={setPivotFilterColumnIds}
                            pivotPageFilterValues={pivotPageFilterValues}
                            setPivotPageFilterValues={setPivotPageFilterValues}
                            pivotFilterOptions={pivotFilterOptions}
                            pivotValueMetrics={pivotValueMetrics}
                            setPivotValueMetrics={setPivotValueMetrics}
                            dateGrouping={dateGrouping}
                            setDateGrouping={setDateGrouping}
                            dateDisplayFormat={dateDisplayFormat}
                            setDateDisplayFormat={setDateDisplayFormat}
                            pivotPreviewData={pivotPreviewData}
                            pivotPreviewMatrix={pivotPreviewMatrix}
                            loadingPreview={loadingPreview}
                            pivotDisplayType={pivotDisplayType}
                            setPivotDisplayType={setPivotDisplayType}
                            pivotChartType={pivotChartType}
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
                            pivotShowTableWithNumber={pivotShowTableWithNumber}
                            setPivotShowTableWithNumber={setPivotShowTableWithNumber}
                            pivotColumnTitles={pivotColumnTitles}
                            setPivotColumnTitles={setPivotColumnTitles}
                            pivotFilters={pivotFilters}
                            setPivotFilters={setPivotFilters}
                            barOrientation={barOrientation}
                            setBarOrientation={setBarOrientation}
                            barLayout={barLayout}
                            setBarLayout={setBarLayout}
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
                            lineVariant={lineVariant}
                            setLineVariant={setLineVariant}
                            lineCurve={lineCurve}
                            setLineCurve={setLineCurve}
                            lineWidth={lineWidth}
                            setLineWidth={setLineWidth}
                            lineColor={lineColor}
                            setLineColor={setLineColor}
                            lineShowDots={lineShowDots}
                            setLineShowDots={(value) => {
                              setLineShowDots(value);
                              setLineShowDotsCustomized(true);
                            }}
                            lineDotSize={lineDotSize}
                            setLineDotSize={setLineDotSize}
                            lineAreaOpacity={lineAreaOpacity}
                            setLineAreaOpacity={setLineAreaOpacity}
                            numberValueColor={numberValueColor}
                            setNumberValueColor={setNumberValueColor}
                            numberLabelPosition={numberLabelPosition}
                            setNumberLabelPosition={setNumberLabelPosition}
                            numberPrefix={numberPrefix}
                            setNumberPrefix={setNumberPrefix}
                            numberSuffix={numberSuffix}
                            setNumberSuffix={setNumberSuffix}
                            numberFormat={numberFormat}
                            setNumberFormat={setNumberFormat}
                            numberMetrics={numberMetrics}
                            setNumberMetrics={setNumberMetrics}
                            numberLayout={numberLayout}
                            setNumberLayout={setNumberLayout}
                          />
                        ) : chartType === 'number' ? (
                          <StepNumberCard
                            previewTarget={previewTarget}
                            tableId={tableId}
                            chartName={chartName}
                            setChartName={setChartName}
                            loadingColumns={loadingColumns}
                            columns={columns}
                            aggregation={aggregation}
                            setAggregation={setAggregation}
                            valueColumnIds={valueColumnIds}
                            setValueColumnIds={setValueColumnIds}
                            previewData={previewData}
                            loadingPreview={loadingPreview}
                            numberValueColor={numberValueColor}
                            setNumberValueColor={setNumberValueColor}
                            numberLabelPosition={numberLabelPosition}
                            setNumberLabelPosition={setNumberLabelPosition}
                            numberPrefix={numberPrefix}
                            setNumberPrefix={setNumberPrefix}
                            numberSuffix={numberSuffix}
                            setNumberSuffix={setNumberSuffix}
                            numberFormat={numberFormat}
                            setNumberFormat={setNumberFormat}
                            numberMetrics={numberMetrics}
                            setNumberMetrics={setNumberMetrics}
                            numberLayout={numberLayout}
                            setNumberLayout={setNumberLayout}
                          />
                        ) : null}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>
          </div>
          </div>
        </div>
      </Dialog>

      <Dialog open={open && confirmDiscard} onOpenChange={setConfirmDiscard} className="max-w-sm">
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Discard changes?</DialogTitle>
            <DialogDescription>
              Your changes to this chart have not been {isEditMode ? 'saved' : 'published'}.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmDiscard(false)} className="popup-button-secondary">
              Keep editing
            </Button>
            <Button
              type="button"
              onClick={() => {
                setConfirmDiscard(false);
                onClose();
              }}
              className="popup-button-primary"
            >
              Discard
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={open && pendingTableId !== null} onOpenChange={(isOpen) => !isOpen && setPendingTableId(null)} className="max-w-sm">
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Change sheet?</DialogTitle>
            <DialogDescription>
              The columns and filters you chose belong to the current sheet and will be cleared.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPendingTableId(null)} className="popup-button-secondary">
              Cancel
            </Button>
            <Button type="button" onClick={() => pendingTableId && selectSheet(pendingTableId)} className="popup-button-primary">
              Change sheet
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
