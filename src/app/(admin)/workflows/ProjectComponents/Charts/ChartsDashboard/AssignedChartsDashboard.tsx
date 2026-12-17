'use client';

import React, { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react';
import { RefreshCw, FileBarChart } from 'lucide-react';
import { ContentLoader, Skeleton } from '@/components/ui/Skeleton';
import { PieChartPreview } from '@workflows/Charts/CreateChart/pie/preview';
import { LineChartPreview } from '@workflows/Charts/CreateChart/line/preview';
import { NumberCardPreview } from '@workflows/Charts/CreateChart/number/preview';
import { buildResolvedMetrics, type NumberMetric } from '@workflows/Charts/CreateChart/number/types';
import { BarChartPreview } from '@workflows/Charts/CreateChart/bar/preview';
import { derivePivotRenderConfig, PivotDisplayPreview } from '@workflows/Charts/CreateChart/pivot/display';
import { normalizePivotPageFilterValues, type ChartFormConfig, type ColumnInfo, type PivotDataPoint, type PivotMatrix } from '@workflows/Charts/CreateChart/types';

// ──────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────

interface AssignedChart {
    id: string;
    name: string;
    chartType: string;
    tableId: string;
    tableName: string | null;
    config: ChartFormConfig;
    sortOrder: number | null;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
    projectId: string;
    projectName: string | null;
}

interface ChartDataPoint {
    name: string;
    value: number;
    valuePattern?: string;
}

interface ChartWithData {
    chart: AssignedChart;
    data: ChartDataPoint[];
    pivotData: PivotDataPoint[];
    pivotMatrix: PivotMatrix | null;
    pivotFilterOptions: Record<string, string[]>;
    pivotColumns: ColumnInfo[];
    numberColumns: ColumnInfo[];
    loading: boolean;
    error: boolean;
}

interface ChartFetchResult {
    chartId: string;
    data: ChartDataPoint[];
    pivotData: PivotDataPoint[];
    pivotMatrix: PivotMatrix | null;
    pivotFilterOptions: Record<string, string[]>;
    pivotColumns: ColumnInfo[];
    numberColumns: ColumnInfo[];
    error: boolean;
}

interface AssignedChartsDashboardProps {
    projectId?: string;
}

const DASHBOARD_CHART_FETCH_CONCURRENCY = 4;

function getSavedPivotPageFilterValues(config?: ChartFormConfig | null): Record<string, string[]> {
    return normalizePivotPageFilterValues(config?.pivotPageFilterValues);
}

// ──────────────────────────────────────────────
// Component
// ──────────────────────────────────────────────

export default function AssignedChartsDashboard({ projectId }: AssignedChartsDashboardProps) {
    const [chartsWithData, setChartsWithData] = useState<ChartWithData[]>([]);
    const [pivotPageFilterValuesByChart, setPivotPageFilterValuesByChart] = useState<Record<string, Record<string, string[]>>>({});
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [animationCycle, setAnimationCycle] = useState(0);
    const chartsWithDataRef = useRef<ChartWithData[]>([]);
    const pivotPageFilterValuesByChartRef = useRef<Record<string, Record<string, string[]>>>({});

    useEffect(() => {
        chartsWithDataRef.current = chartsWithData;
    }, [chartsWithData]);

    useEffect(() => {
        pivotPageFilterValuesByChartRef.current = pivotPageFilterValuesByChart;
    }, [pivotPageFilterValuesByChart]);

    // Helper to fetch chart data from the API
    const requestChartData = useCallback(async (projectIdForChart: string, requestBody: Record<string, unknown>) => {
        const res = await fetch(`/api/admin/projects/${projectIdForChart}/charts/data`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify(requestBody),
        });
        return res.json();
    }, []);

    // Fetch a single chart's data (used for pivot filter refreshes)
    const refreshSinglePivotChart = useCallback(async (chartId: string, filterValues: Record<string, string[]>) => {
        setChartsWithData(prev => prev.map(item =>
            item.chart.id === chartId ? { ...item, loading: true } : item
        ));

        try {
            const chartItem = chartsWithDataRef.current.find(c => c.chart.id === chartId);
            if (!chartItem) return;

            const chart = chartItem.chart;
            const config = chart.config;

            const data = await requestChartData(chart.projectId, {
                chartId: chart.id,
                tableId: chart.tableId,
                chartType: chart.chartType,
                aggregation: config?.aggregation || 'count',
                valueColumnIds: config?.valueColumnIds ||
                    (config?.valueColumnId ? [config.valueColumnId] : undefined),
                pivotValueMetrics: Array.isArray(config?.pivotValueMetrics)
                    ? config.pivotValueMetrics
                    : undefined,
                dateGrouping: config?.dateGrouping,
                dateDisplayFormat: config?.dateDisplayFormat,
                pivotRowColumnId: config?.pivotRowColumnId,
                pivotColumnColumnId: config?.pivotColumnColumnId,
                pivotFilterColumnIds: config?.pivotFilterColumnIds,
                pivotFilterValues: Object.keys(filterValues).length > 0
                    ? filterValues
                    : undefined,
            });

            setChartsWithData(prev => prev.map(item => {
                if (item.chart.id !== chartId) return item;
                if (data.success) {
                    return {
                        ...item,
                        pivotData: data.data || [],
                        pivotMatrix: data.pivot || null,
                        pivotFilterOptions: data.filterOptions && typeof data.filterOptions === 'object'
                            ? data.filterOptions as Record<string, string[]>
                            : item.pivotFilterOptions,
                        pivotColumns: Array.isArray(data.columns)
                            ? data.columns as ColumnInfo[]
                            : item.pivotColumns,
                        loading: false,
                        error: false,
                    };
                }
                return { ...item, loading: false, error: true };
            }));
        } catch {
            setChartsWithData(prev => prev.map(item =>
                item.chart.id === chartId ? { ...item, loading: false, error: true } : item
            ));
        }
    }, [requestChartData]);

    // Fetch assigned charts and their data (initial load / manual refresh only)
    const fetchChartsAndData = useCallback(async (isRefresh = false) => {
        try {
            if (isRefresh) setRefreshing(true);
            else setLoading(true);

            // 1. Fetch assigned charts
            const assignedChartsUrl = projectId
                ? `/api/admin/charts/assigned?projectId=${encodeURIComponent(projectId)}`
                : '/api/admin/charts/assigned';
            const chartsRes = await fetch(assignedChartsUrl, {
                credentials: 'include',
            });
            const chartsJson = await chartsRes.json();

            if (!chartsJson.success) {
                console.error('Failed to fetch assigned charts:', chartsJson.error);
                return;
            }

            const assignedCharts: AssignedChart[] = chartsJson.data || [];

            if (assignedCharts.length === 0) {
                setChartsWithData([]);
                return;
            }

            // 2. Initialize chart state with loading indicators
            const initialState: ChartWithData[] = assignedCharts.map(chart => ({
                chart,
                data: [],
                pivotData: [],
                pivotMatrix: null,
                pivotFilterOptions: {},
                pivotColumns: [],
                numberColumns: [],
                loading: true,
                error: false,
            }));
            setChartsWithData(initialState);

            // 3. Fetch data for each chart with controlled concurrency
            const results: ChartFetchResult[] = [];
            for (let index = 0; index < assignedCharts.length; index += DASHBOARD_CHART_FETCH_CONCURRENCY) {
                const chartChunk = assignedCharts.slice(index, index + DASHBOARD_CHART_FETCH_CONCURRENCY);
                const chunkResults = await Promise.all(chartChunk.map(async (chart): Promise<ChartFetchResult> => {
                    try {
                        const isPivotChart = chart.chartType === 'pivot';
                        const config = chart.config;
                        const activePivotPageFilterValues = isPivotChart
                            ? (pivotPageFilterValuesByChartRef.current[chart.id] ?? getSavedPivotPageFilterValues(config))
                            : {};

                        const numberMetrics = Array.isArray(config?.numberMetrics)
                            ? config.numberMetrics as NumberMetric[]
                            : [];

                        if (chart.chartType === 'number' && numberMetrics.length > 0) {
                            const payload = await requestChartData(chart.projectId, {
                                chartId: chart.id,
                                tableId: chart.tableId,
                                chartType: 'number',
                                numberMetrics: numberMetrics.map((metric) => ({
                                    id: metric.id,
                                    aggregation: metric.aggregation,
                                    valueColumnId: metric.valueColumnId,
                                })),
                            });
                            if (!payload.success) {
                                return {
                                    chartId: chart.id,
                                    data: [],
                                    pivotData: [],
                                    pivotMatrix: null,
                                    pivotFilterOptions: {},
                                    pivotColumns: [],
                                    numberColumns: [],
                                    error: true,
                                };
                            }
                            const metricData: ChartDataPoint[] = Array.isArray(payload.data)
                                ? payload.data.map((item: ChartDataPoint) => ({
                                    name: String(item.name ?? ''),
                                    value: Number(item.value) || 0,
                                    valuePattern: item.valuePattern,
                                }))
                                : [];

                            return {
                                chartId: chart.id,
                                data: metricData,
                                pivotData: [],
                                pivotMatrix: null,
                                pivotFilterOptions: {},
                                pivotColumns: [],
                                numberColumns: Array.isArray(payload.columns) ? payload.columns as ColumnInfo[] : [],
                                error: false,
                            };
                        }

                        const data = await requestChartData(chart.projectId, {
                            chartId: chart.id,
                            tableId: chart.tableId,
                            chartType: chart.chartType,
                            groupByColumnId: chart.chartType === 'number' || isPivotChart
                                ? undefined
                                : config?.groupByColumnId,
                            aggregation: config?.aggregation || 'count',
                            valueColumnIds: config?.valueColumnIds ||
                                (config?.valueColumnId ? [config.valueColumnId] : undefined),
                            pivotValueMetrics: isPivotChart && Array.isArray(config?.pivotValueMetrics)
                                ? config.pivotValueMetrics
                                : undefined,
                            dateGrouping: chart.chartType !== 'number'
                                ? config?.dateGrouping
                                : undefined,
                            dateDisplayFormat: chart.chartType !== 'number'
                                ? config?.dateDisplayFormat
                                : undefined,
                            pivotRowColumnId: isPivotChart ? config?.pivotRowColumnId : undefined,
                            pivotColumnColumnId: isPivotChart ? config?.pivotColumnColumnId : undefined,
                            pivotFilterColumnIds: isPivotChart ? config?.pivotFilterColumnIds : undefined,
                            pivotFilterValues: isPivotChart && Object.keys(activePivotPageFilterValues).length > 0
                                ? activePivotPageFilterValues
                                : undefined,
                        });

                        if (data.success) {
                            const normalizedPoints: ChartDataPoint[] = isPivotChart
                                ? []
                                : (data.data || []).map((item: ChartDataPoint) => ({
                                    ...item,
                                    valuePattern: item.valuePattern ?? data.valuePattern,
                                }));
                            return {
                                chartId: chart.id,
                                data: normalizedPoints,
                                pivotData: isPivotChart ? (data.data || []) : [],
                                pivotMatrix: isPivotChart ? (data.pivot || null) : null,
                                pivotFilterOptions: isPivotChart && data.filterOptions && typeof data.filterOptions === 'object'
                                    ? data.filterOptions as Record<string, string[]>
                                    : {},
                                pivotColumns: isPivotChart && Array.isArray(data.columns)
                                    ? data.columns as ColumnInfo[]
                                    : [],
                                numberColumns: [],
                                error: false,
                            };
                        }
                        return {
                            chartId: chart.id,
                            data: [],
                            pivotData: [],
                            pivotMatrix: null,
                            pivotFilterOptions: {},
                            pivotColumns: [],
                            numberColumns: [],
                            error: true,
                        };
                    } catch {
                        return {
                            chartId: chart.id,
                            data: [],
                            pivotData: [],
                            pivotMatrix: null,
                            pivotFilterOptions: {},
                            pivotColumns: [],
                            numberColumns: [],
                            error: true,
                        };
                    }
                }));
                results.push(...chunkResults);
            }
            const resultsByChartId = new Map(results.map((result) => [result.chartId, result]));

            // 4. Merge data into chart state
            setChartsWithData(prev => prev.map(item => {
                const result = resultsByChartId.get(item.chart.id);
                if (result) {
                    return {
                        ...item,
                        data: result.data,
                        pivotData: result.pivotData,
                        pivotMatrix: result.pivotMatrix,
                        pivotFilterOptions: result.pivotFilterOptions,
                        pivotColumns: result.pivotColumns,
                        numberColumns: result.numberColumns,
                        loading: false,
                        error: result.error,
                    };
                }
                return { ...item, loading: false };
            }));
            setAnimationCycle(prev => prev + 1);

        } catch (error) {
            console.error('Failed to fetch assigned charts:', error);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [projectId, requestChartData]);

    useEffect(() => {
        fetchChartsAndData();
    }, [fetchChartsAndData]);

    // ─── Loading state ─────────────────────────
    return (
        <div className="flex h-full min-h-0 flex-col gap-4">
            {/* Header controls */}
            <div className="flex items-center justify-between flex-wrap gap-2">
                <h2 className="text-base font-semibold text-foreground">Assigned charts</h2>
                <button
                    onClick={() => fetchChartsAndData(true)}
                    disabled={refreshing}
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                    title="Refresh charts"
                    aria-label="Refresh charts"
                >
                    <RefreshCw size={16} className={refreshing ? 'motion-safe:animate-spin' : ''} />
                </button>
            </div>

            <ContentLoader
                loading={loading}
                minimumLoadingMs={200}
                skeleton={<AssignedChartsSkeleton />}
                className="flex min-h-0 flex-1 flex-col"
                contentClassName="flex min-h-0 flex-1 flex-col"
            >
                {chartsWithData.length === 0 ? (
                    <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center rounded-lg border border-border bg-card px-4 py-8 text-center md:p-12">
                        <div className="w-16 h-16 bg-card rounded-full flex items-center justify-center mx-auto mb-4 shadow-sm border border-gray-100">
                            <FileBarChart className="h-8 w-8 text-gray-300" />
                        </div>
                        <h3 className="text-lg font-bold text-gray-900 mb-2">
                            No Charts Assigned
                        </h3>
                        <p className="text-gray-500 max-w-sm mx-auto">
                            You don&apos;t have any charts assigned to you yet. Charts assigned to you or your teams will appear here.
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 items-start gap-4 pb-6 sm:pb-8 lg:auto-rows-[4px] lg:grid-flow-row-dense lg:grid-cols-2 lg:gap-y-0 lg:pb-4">
                        {chartsWithData.map(({ chart, data, pivotData, pivotMatrix, pivotFilterOptions, pivotColumns, numberColumns, loading: chartLoading, error }) => (
                            <DashboardChartCard
                                key={chart.id}
                                chart={chart}
                                data={data}
                                pivotData={pivotData}
                                pivotMatrix={pivotMatrix}
                                pivotFilterOptions={pivotFilterOptions}
                                pivotColumns={pivotColumns}
                                numberColumns={numberColumns}
                                pivotPageFilterValues={pivotPageFilterValuesByChart[chart.id] ?? getSavedPivotPageFilterValues(chart.config)}
                                onPivotPageFilterValuesChange={(chartId, values) => {
                                    setPivotPageFilterValuesByChart((prev) => {
                                        return {
                                            ...prev,
                                            [chartId]: values,
                                        };
                                    });
                                    // Only refresh this specific pivot chart, not the entire dashboard
                                    refreshSinglePivotChart(chartId, values);
                                }}
                                loading={chartLoading}
                                error={error}
                                animationCycle={animationCycle}
                            />
                        ))}
                    </div>
                )}
            </ContentLoader>
        </div>
    );
}

function AssignedChartsSkeleton() {
    return (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {Array.from({ length: 2 }).map((_, index) => (
                <div key={index} className="bg-card rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                    <div className="px-5 py-4 border-b border-gray-100 bg-gradient-to-r from-gray-50/80 to-card space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                                <Skeleton className="w-8 h-8 rounded-lg" />
                                <div className="space-y-2 min-w-0">
                                    <Skeleton className="h-4 w-36" />
                                    <Skeleton className="h-3 w-24" />
                                </div>
                            </div>
                            <Skeleton className="h-5 w-16 rounded-full" />
                        </div>
                        <Skeleton className="h-3 w-3/4" />
                    </div>
                    <div className="p-4 space-y-3">
                        <Skeleton className="h-4 w-32" />
                        <Skeleton className="h-56 w-full rounded-lg" />
                    </div>
                </div>
            ))}
        </div>
    );
}
// Chart Card Component
// ──────────────────────────────────────────────

function DashboardChartCard({
    chart,
    data,
    pivotData,
    pivotMatrix,
    pivotFilterOptions,
    pivotColumns,
    numberColumns,
    pivotPageFilterValues,
    onPivotPageFilterValuesChange,
    loading,
    error,
    animationCycle,
}: {
    chart: AssignedChart;
    data: ChartDataPoint[];
    pivotData: PivotDataPoint[];
    pivotMatrix: PivotMatrix | null;
    pivotFilterOptions: Record<string, string[]>;
    pivotColumns: ColumnInfo[];
    numberColumns: ColumnInfo[];
    pivotPageFilterValues: Record<string, string[]>;
    onPivotPageFilterValuesChange: (chartId: string, values: Record<string, string[]>) => void;
    loading: boolean;
    error: boolean;
    animationCycle: number;
}) {
    const config = chart.config;
    const noDataTitle = 'No data available';
    const noDataDescription = 'No data available for this chart configuration.';
    const cardRef = useRef<HTMLElement>(null);

    useLayoutEffect(() => {
        const card = cardRef.current;
        if (!card) return;

        const updateRowSpan = () => {
            // The desktop grid uses 4 px rows. Include the gap after each card.
            card.style.setProperty('--chart-card-rows', String(Math.ceil((card.offsetHeight + 16) / 4)));
        };
        updateRowSpan();
        const observer = new ResizeObserver(updateRowSpan);
        observer.observe(card);
        return () => observer.disconnect();
    }, []);

    return (
        <article
            ref={cardRef}
            className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card lg:[grid-row-end:span_var(--chart-card-rows)] lg:odd:col-start-1 lg:even:col-start-2"
        >
            <header className="border-b border-border px-4 py-2.5">
                <h3 className="break-words text-base font-semibold text-foreground">{chart.name}</h3>
                <p className="break-words text-sm text-muted-foreground">
                    {chart.projectName || 'Unknown Project'}
                    {chart.tableName && <> · {chart.tableName}</>}
                </p>
                {config?.description && (
                    <p className="mt-2 text-sm text-muted-foreground">{config.description}</p>
                )}
            </header>
            <div className="min-w-0 p-2 sm:p-3">
                {error ? (
                    <div className="flex items-center justify-center h-56 text-sm text-destructive">
                        Failed to load chart data.
                    </div>
                ) : chart.chartType === 'pie' ? (
                    <PieChartPreview
                        previewData={data}
                        loadingPreview={loading}
                        chartName={chart.name}
                        animationId={animationCycle}
                        innerRadius={config?.innerRadius ?? 40}
                        showLabels={config?.showLabels ?? false}
                        showLegend={config?.showLegend ?? true}
                        className="px-0 my-0"
                        containerHeight={320}
                        chartHeight={300}
                        emptyTitle={noDataTitle}
                        emptyDescription={noDataDescription}
                        flatShell
                    />
                ) : chart.chartType === 'bar' ? (
                    <BarChartPreview
                        previewData={data}
                        loadingPreview={loading}
                        chartName={chart.name}
                        animationId={animationCycle}
                        barOrientation={config?.barOrientation ?? 'vertical'}
                        showDataLabels={config?.showDataLabels ?? false}
                        showLegend={config?.showLegend ?? true}
                        barBorderRadius={config?.barBorderRadius ?? 4}
                        showGrid={config?.showGrid ?? true}
                        showXAxis={config?.showXAxis ?? true}
                        showYAxis={config?.showYAxis ?? true}
                        xAxisLabel={config?.xAxisLabel}
                        yAxisLabel={config?.yAxisLabel}
                        className="px-0 my-0"
                        containerHeight={320}
                        chartHeight={280}
                        emptyTitle={noDataTitle}
                        emptyDescription={noDataDescription}
                        flatShell
                    />
                ) : chart.chartType === 'pivot' ? (
                    (() => {
                        const pivotRender = derivePivotRenderConfig(config);
                        return (
                            <PivotDisplayPreview
                                pivotData={pivotData}
                                pivotMatrix={pivotMatrix}
                                loadingPreview={loading}
                                chartName={chart.name}
                                pivotDisplayType={pivotRender.displayType}
                                pivotChartType={pivotRender.chartType}
                                pivotColorScale={config?.pivotColorScale ?? 'sequential'}
                                pivotColorMin={config?.pivotColorMin ?? '#EFF6FF'}
                                pivotColorMid={config?.pivotColorMid ?? '#FFFFFF'}
                                pivotColorMax={config?.pivotColorMax ?? '#0EA5E9'}
                                pivotShowCellValues={config?.pivotShowCellValues ?? true}
                                pivotShowLegend={config?.pivotShowLegend ?? true}
                                pivotLabelRotation={config?.pivotLabelRotation ?? 0}
                                pivotShowTableWithNumber={config?.pivotShowTableWithNumber ?? true}
                                pivotColumnTitles={config?.pivotColumnTitles}
                                pivotFilters={config?.pivotFilters}
                                pivotFilterColumnIds={config?.pivotFilterColumnIds ?? []}
                                pivotPageFilterValues={pivotPageFilterValues}
                                onPageFilterValuesChange={(values) => onPivotPageFilterValuesChange(chart.id, values)}
                                pivotFilterOptions={pivotFilterOptions}
                                columns={pivotColumns}
                                barOrientation={config?.barOrientation ?? 'vertical'}
                                barLayout={pivotRender.barLayout}
                                showDataLabels={config?.showDataLabels ?? false}
                                showLegend={config?.showLegend ?? true}
                                barBorderRadius={config?.barBorderRadius ?? 4}
                                showGrid={config?.showGrid ?? true}
                                showXAxis={config?.showXAxis ?? true}
                                showYAxis={config?.showYAxis ?? true}
                                xAxisLabel={config?.xAxisLabel}
                                yAxisLabel={config?.yAxisLabel}
                                lineVariant={config?.lineVariant ?? 'line'}
                                lineCurve={config?.lineCurve ?? 'monotone'}
                                lineWidth={config?.lineWidth ?? 2}
                                lineColor={config?.lineColor ?? '#C41E3A'}
                                lineShowDots={config?.lineShowDots}
                                lineDotSize={config?.lineDotSize ?? 3}
                                lineAreaOpacity={config?.lineAreaOpacity ?? 0.3}
                                numberValueColor={config?.numberValueColor ?? '#0F172A'}
                                numberLabelPosition={config?.numberLabelPosition ?? 'below'}
                                numberPrefix={config?.numberPrefix ?? ''}
                                numberSuffix={config?.numberSuffix ?? ''}
                                numberFormat={config?.numberFormat ?? 'full'}
                                numberDecimals={config?.numberDecimals}
                                numberCardStyle={config?.numberCardStyle ?? 'minimal'}
                                numberValueSize={config?.numberValueSize ?? 'lg'}
                                numberMetrics={Array.isArray(config?.numberMetrics)
                                    ? config.numberMetrics as NumberMetric[]
                                    : undefined}
                                numberLayout={config?.numberLayout ?? 'stacked'}
                                flatShell
                                className="px-0 my-0"
                            />
                        );
                    })()
                ) : chart.chartType === 'line' ? (
                    <LineChartPreview
                        previewData={data}
                        loadingPreview={loading}
                        chartName={chart.name}
                        lineVariant={config?.lineVariant ?? 'line'}
                        lineCurve={config?.lineCurve ?? 'monotone'}
                        lineWidth={config?.lineWidth ?? 2}
                        lineColor={config?.lineColor ?? '#C41E3A'}
                        lineShowDots={config?.lineShowDots}
                        lineDotSize={config?.lineDotSize ?? 3}
                        lineAreaOpacity={config?.lineAreaOpacity ?? 0.3}
                        showLegend={config?.showLegend ?? true}
                        showGrid={config?.showGrid ?? true}
                        showDataLabels={config?.showDataLabels ?? false}
                        showXAxis={config?.showXAxis ?? true}
                        showYAxis={config?.showYAxis ?? true}
                        xAxisLabel={config?.xAxisLabel}
                        yAxisLabel={config?.yAxisLabel}
                        className="px-0 my-0"
                        chartHeight={270}
                        emptyTitle={noDataTitle}
                        emptyDescription={noDataDescription}
                        flatShell
                    />
                ) : chart.chartType === 'number' ? (
                    (() => {
                        const metrics = Array.isArray(config?.numberMetrics)
                            ? config.numberMetrics as NumberMetric[]
                            : [];
                        const resolvedMetrics = buildResolvedMetrics(metrics, data, numberColumns);

                        return (
                            <NumberCardPreview
                                previewData={data}
                                resolvedMetrics={resolvedMetrics.length > 0 ? resolvedMetrics : undefined}
                                loadingPreview={loading}
                                chartName={chart.name}
                                numberValueColor={config?.numberValueColor ?? '#0F172A'}
                                numberLabelPosition={config?.numberLabelPosition ?? 'below'}
                                numberPrefix={config?.numberPrefix ?? ''}
                                numberSuffix={config?.numberSuffix ?? ''}
                                numberFormat={config?.numberFormat ?? 'full'}
                                numberDecimals={config?.numberDecimals}
                                numberCardStyle={config?.numberCardStyle ?? 'minimal'}
                                numberValueSize={config?.numberValueSize ?? 'lg'}
                                numberLayout={config?.numberLayout ?? 'stacked'}
                                valuePattern={data[0]?.valuePattern}
                                className="px-0 my-0"
                                emptyTitle={noDataTitle}
                                emptyDescription={noDataDescription}
                                flatShell
                            />
                        );
                    })()
                ) : (
                    <div className="flex items-center justify-center h-56 text-sm text-muted-foreground">
                        Unsupported chart type.
                    </div>
                )}
            </div>
        </article>
    );
}
