'use client';

import { useState, useEffect, useCallback } from 'react';
import { BarChart3, Plus, Edit, Trash2, Loader2, ToggleLeft, ToggleRight, ShieldAlert } from 'lucide-react';
import SidebarWithTable, { SidebarItem } from '../../workflow/SidebarWithTable';
import { Button } from '@/components/ui/Button';
import CreateChartModal from '../CreateChartModal';
import type { ChartFormConfig } from '../CreateChartModal';
import { LineChartPreview } from '../CreateChart/line/preview';
import { NumberCardPreview } from '../CreateChart/number/preview';
import { buildResolvedMetrics, type NumberMetric } from '../CreateChart/number/types';
import { PieChartPreview } from '../CreateChart/pie/preview';
import { BarChartPreview } from '../CreateChart/bar/preview';
import { derivePivotRenderConfig, PivotDisplayPreview } from '../CreateChart/pivot/display';
import { normalizePivotPageFilterValues, type ColumnInfo, type PivotDataPoint, type PivotMatrix } from '../CreateChart/types';
import { DeleteConfirmationDialog, DeleteDataCard } from '@/components/ui/DeleteConfirmationDialog';
import { useToast } from '@/components/ui/Toast';
import { useProjectPermissions } from '@/hooks/useProjectPermissions';
import { arrayMove } from '@dnd-kit/sortable';

// ─── Types ───────────────────────────────────────────────────────────────
interface ChartRecord {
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
}

interface ChartDataPoint {
    name: string;
    value: number;
    valuePattern?: string;
}

interface ChartsSidebarProps {
    projectId?: string;
}

function getSavedPivotPageFilterValues(config?: ChartFormConfig | null): Record<string, string[]> {
    return normalizePivotPageFilterValues(config?.pivotPageFilterValues);
}

export default function ChartsSidebar({ projectId }: ChartsSidebarProps) {
    const { can, loading: permissionsLoading } = useProjectPermissions(projectId);
    const toast = useToast();
    const [charts, setCharts] = useState<ChartRecord[]>([]);
    const [selectedChart, setSelectedChart] = useState<ChartRecord | null>(null);
    const [chartData, setChartData] = useState<ChartDataPoint[]>([]);
    const [pivotData, setPivotData] = useState<PivotDataPoint[]>([]);
    const [pivotMatrix, setPivotMatrix] = useState<PivotMatrix | null>(null);
    const [pivotFilterOptions, setPivotFilterOptions] = useState<Record<string, string[]>>({});
    const [pivotColumns, setPivotColumns] = useState<ColumnInfo[]>([]);
    const [numberColumns, setNumberColumns] = useState<ColumnInfo[]>([]);
    const [pivotPageFilterValuesByChart, setPivotPageFilterValuesByChart] = useState<Record<string, Record<string, string[]>>>({});
    const [loading, setLoading] = useState(true);
    const [loadingData, setLoadingData] = useState(false);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [editingChart, setEditingChart] = useState<ChartRecord | null>(null);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [chartToDelete, setChartToDelete] = useState<ChartRecord | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [chartAnimationCycle, setChartAnimationCycle] = useState(0);

    // ─── Fetch charts ────────────────────────────────────────────────
    const fetchCharts = useCallback(async () => {
        if (!projectId) return [];
        setLoading(true);
        try {
            const res = await fetch(`/api/admin/projects/${projectId}/charts`, {
                credentials: 'include',
            });
            const data = await res.json();
            if (data.success) {
                const newCharts = (data.data || []) as ChartRecord[];
                setCharts(newCharts);
                return newCharts;
            }
        } catch (err) {
            console.error('Failed to fetch charts:', err);
        } finally {
            setLoading(false);
        }
        return [];
    }, [projectId]);

    useEffect(() => {
        fetchCharts();
    }, [fetchCharts]);

    // ─── Fetch chart data when selection changes ─────────────────────
    useEffect(() => {
        if (!selectedChart || !projectId) {
            setChartData([]);
            setPivotData([]);
            setPivotMatrix(null);
            setPivotFilterOptions({});
            setPivotColumns([]);
            setNumberColumns([]);
            return;
        }

        const fetchData = async () => {
            setLoadingData(true);
            try {
                const isPivotChart = selectedChart.chartType === 'pivot';
                const activePivotPageFilterValues = isPivotChart
                    ? (pivotPageFilterValuesByChart[selectedChart.id] ?? getSavedPivotPageFilterValues(selectedChart.config))
                    : {};
                const requestChartData = async (requestBody: Record<string, unknown>) => {
                    const res = await fetch(`/api/admin/projects/${projectId}/charts/data`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include',
                        body: JSON.stringify(requestBody),
                    });
                    return res.json();
                };

                const numberMetrics = Array.isArray(selectedChart.config?.numberMetrics)
                    ? selectedChart.config.numberMetrics as NumberMetric[]
                    : [];

                if (selectedChart.chartType === 'number' && numberMetrics.length > 0) {
                    const payload = await requestChartData({
                        chartId: selectedChart.id,
                        tableId: selectedChart.tableId,
                        chartType: 'number',
                        numberMetrics: numberMetrics.map((metric) => ({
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
                    const metricData = numberMetrics.map((metric) => {
                        const matched = metricRowById.get(metric.id);
                        return {
                            name: metric.id,
                            value: Number(matched?.value ?? 0) || 0,
                            valuePattern: typeof matched?.valuePattern === 'string' ? matched.valuePattern : undefined,
                        };
                    });

                    setChartData(metricData);
                    setPivotData([]);
                    setPivotMatrix(null);
                    setPivotFilterOptions({});
                    setPivotColumns([]);
                    setNumberColumns(Array.isArray(payload?.columns) ? payload.columns as ColumnInfo[] : []);
                    setChartAnimationCycle((prev) => prev + 1);
                    return;
                }

                const data = await requestChartData({
                    chartId: selectedChart.id,
                    tableId: selectedChart.tableId,
                    chartType: selectedChart.chartType,
                    groupByColumnId: selectedChart.chartType === 'number' || isPivotChart
                        ? undefined
                        : selectedChart.config?.groupByColumnId,
                    aggregation: selectedChart.config?.aggregation || 'count',
                    valueColumnIds: selectedChart.config?.valueColumnIds || (selectedChart.config?.valueColumnId ? [selectedChart.config.valueColumnId] : undefined),
                    pivotValueMetrics: isPivotChart && Array.isArray(selectedChart.config?.pivotValueMetrics)
                        ? selectedChart.config.pivotValueMetrics
                        : undefined,
                    dateGrouping: selectedChart.chartType !== 'number'
                        ? selectedChart.config?.dateGrouping
                        : undefined,
                    dateDisplayFormat: selectedChart.chartType !== 'number'
                        ? selectedChart.config?.dateDisplayFormat
                        : undefined,
                    pivotRowColumnId: isPivotChart ? selectedChart.config?.pivotRowColumnId : undefined,
                    pivotColumnColumnId: isPivotChart ? selectedChart.config?.pivotColumnColumnId : undefined,
                    pivotFilterColumnIds: isPivotChart ? selectedChart.config?.pivotFilterColumnIds : undefined,
                    pivotFilterValues: isPivotChart && Object.keys(activePivotPageFilterValues).length > 0
                        ? activePivotPageFilterValues
                        : undefined,
                });

                if (data.success) {
                    if (isPivotChart) {
                        setPivotData(data.data || []);
                        setPivotMatrix(data.pivot || null);
                        setPivotFilterOptions(
                            data.filterOptions && typeof data.filterOptions === 'object'
                                ? data.filterOptions as Record<string, string[]>
                                : {}
                        );
                        setPivotColumns(Array.isArray(data.columns) ? data.columns as ColumnInfo[] : []);
                        setChartData([]);
                        setChartAnimationCycle((prev) => prev + 1);
                    } else {
                        const points = (data.data || []).map((item: ChartDataPoint) => ({
                            ...item,
                            valuePattern: item.valuePattern ?? data.valuePattern,
                        }));
                        setChartData(points);
                        setPivotData([]);
                        setPivotMatrix(null);
                        setPivotFilterOptions({});
                        setPivotColumns([]);
                        setChartAnimationCycle((prev) => prev + 1);
                    }
                }
            } catch (err) {
                console.error('Failed to fetch chart data:', err);
            } finally {
                setLoadingData(false);
            }
        };

        fetchData();
    }, [selectedChart, projectId, pivotPageFilterValuesByChart]);

    // ─── Delete ──────────────────────────────────────────────────────
    const handleDeleteChart = async () => {
        if (!chartToDelete || !projectId) return;
        setIsDeleting(true);
        try {
            const res = await fetch(
                `/api/admin/projects/${projectId}/charts/${chartToDelete.id}`,
                { method: 'DELETE', credentials: 'include' }
            );
            const data = await res.json();
            if (data.success) {
                if (selectedChart?.id === chartToDelete.id) {
                    setSelectedChart(null);
                }
                setPivotPageFilterValuesByChart((prev) => {
                    const next = { ...prev };
                    delete next[chartToDelete.id];
                    return next;
                });
                await fetchCharts();
                setShowDeleteConfirm(false);
                setChartToDelete(null);
            } else {
                setError(data.error || 'Failed to delete chart');
            }
        } catch (err) {
            console.error('Failed to delete chart:', err);
            setError('Failed to delete chart');
        } finally {
            setIsDeleting(false);
        }
    };

    // ─── Toggle active/inactive ──────────────────────────────────────
    const [isToggling, setIsToggling] = useState(false);
    const handleToggleActive = async () => {
        if (!selectedChart || !projectId) return;
        setIsToggling(true);
        const newActive = !selectedChart.isActive;
        try {
            const res = await fetch(
                `/api/admin/projects/${projectId}/charts/${selectedChart.id}`,
                {
                    method: 'PUT',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ isActive: newActive }),
                }
            );
            const data = await res.json();
            if (data.success) {
                // Update selectedChart locally
                setSelectedChart({ ...selectedChart, isActive: newActive });
                // Update the charts list
                setCharts(prev =>
                    prev.map(c => c.id === selectedChart.id ? { ...c, isActive: newActive } : c)
                );
            } else {
                setError(data.error || 'Failed to update chart status');
            }
        } catch (err) {
            console.error('Failed to toggle chart status:', err);
            setError('Failed to update chart status');
        } finally {
            setIsToggling(false);
        }
    };

    // ─── Sidebar items ──────────────────────────────────────────────
    // Chart position is based on its saved order, never the most recent edit.
    // Creation time and ID make charts with the same saved order deterministic.
    const sortedCharts = [...charts].sort((left, right) => {
        const leftOrder = left.sortOrder ?? Number.MAX_SAFE_INTEGER;
        const rightOrder = right.sortOrder ?? Number.MAX_SAFE_INTEGER;
        if (leftOrder !== rightOrder) {
            return leftOrder - rightOrder;
        }

        const leftCreatedAt = Date.parse(left.createdAt) || 0;
        const rightCreatedAt = Date.parse(right.createdAt) || 0;
        if (leftCreatedAt !== rightCreatedAt) {
            return leftCreatedAt - rightCreatedAt;
        }

        const nameOrder = left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
        return nameOrder || left.id.localeCompare(right.id);
    });

    const handleChartReorder = async (activeId: string, overId: string) => {
        const oldIndex = sortedCharts.findIndex(chart => chart.id === activeId);
        const newIndex = sortedCharts.findIndex(chart => chart.id === overId);
        if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex || !projectId) return;

        const reorderedCharts = arrayMove(sortedCharts, oldIndex, newIndex).map((chart, index) => ({
            ...chart,
            sortOrder: index,
        }));
        setCharts(reorderedCharts);

        try {
            const responses = await Promise.all(
                reorderedCharts.map(chart =>
                    fetch(`/api/admin/projects/${projectId}/charts/${chart.id}`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include',
                        body: JSON.stringify({ sortOrder: chart.sortOrder }),
                    }).then(async response => ({ response, data: await response.json() }))
                )
            );

            if (responses.some(({ response, data }) => !response.ok || !data.success)) {
                throw new Error('Failed to save chart order');
            }
        } catch (err) {
            console.error('Failed to reorder charts:', err);
            toast.error('Unable to save the chart order. The previous order has been restored.');
            await fetchCharts();
        }
    };

    const sidebarItems: SidebarItem[] = sortedCharts.map((chart, index) => ({
        id: chart.id,
        label: chart.name,
        icon: BarChart3,
        badge: index + 1,
        active: selectedChart?.id === chart.id,
        onClick: () => setSelectedChart(chart),
    }));

    const canCreateChart = can('charts', 'create');
    const canEditChart = can('charts', 'edit');
    const canDeleteChart = can('charts', 'delete');

    const sidebarFooter = canCreateChart ? (
        <Button
            variant="outline"
            size="sm"
            className="w-full justify-start"
            onClick={() => setShowCreateModal(true)}
        >
            <Plus className="h-4 w-4 mr-2" />
            Create Chart
        </Button>
    ) : null;

    const tableActions = selectedChart && (
        <div className="flex w-full flex-nowrap items-center gap-1.5 sm:w-auto sm:gap-2">
            {canEditChart && (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEditingChart(selectedChart)}
                    className="h-8 min-w-0 flex-1 justify-center px-2 text-xs sm:h-9 sm:flex-none sm:px-3 sm:text-sm"
                >
                    <Edit className="mr-1.5 h-4 w-4 sm:mr-2" />
                    Edit
                </Button>
            )}
            {canEditChart && (
                <Button
                    variant="outline"
                    size="sm"
                    disabled={isToggling}
                    onClick={handleToggleActive}
                    className={selectedChart.isActive
                        ? 'h-8 min-w-0 flex-1 justify-center border-amber-200 px-2 text-xs text-status-amber hover:bg-amber-50 hover:text-status-amber sm:h-9 sm:flex-none sm:px-3 sm:text-sm'
                        : 'h-8 min-w-0 flex-1 justify-center border-emerald-200 px-2 text-xs text-status-emerald hover:bg-emerald-50 hover:text-status-emerald sm:h-9 sm:flex-none sm:px-3 sm:text-sm'
                    }
                >
                    {isToggling ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin sm:mr-2" />
                    ) : selectedChart.isActive ? (
                        <ToggleRight className="mr-1.5 h-4 w-4 sm:mr-2" />
                    ) : (
                        <ToggleLeft className="mr-1.5 h-4 w-4 sm:mr-2" />
                    )}
                    {selectedChart.isActive ? 'Deactivate' : 'Activate'}
                </Button>
            )}
            {canDeleteChart && (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                        setChartToDelete(selectedChart);
                        setShowDeleteConfirm(true);
                    }}
                    className="h-8 min-w-0 flex-1 justify-center border-red-200 px-2 text-xs text-status-red hover:bg-red-50 hover:text-status-red sm:h-9 sm:flex-none sm:px-3 sm:text-sm"
                >
                    <Trash2 className="mr-1.5 h-4 w-4 sm:mr-2" />
                    Delete
                </Button>
            )}
            {!canEditChart && !canDeleteChart && (
                <span className="flex items-center gap-1.5 text-xs text-status-amber bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Read-only access
                </span>
            )}
        </div>
    );

    // ─── Loading state ───────────────────────────────────────────────
    if (loading) {
        return (
            <div className="flex items-center justify-center h-full">
                <div className="text-center">
                    <Loader2 className="h-8 w-8 animate-spin text-status-blue mx-auto mb-4" />
                    <p className="text-slate-500">Loading charts...</p>
                </div>
            </div>
        );
    }

    return (
        <>
            {error && (
                <div className="bg-red-50 border border-red-200 text-status-red px-4 py-3 rounded-lg mb-4 mx-4">
                    {error}
                </div>
            )}

            <SidebarWithTable
                sidebarTitle="Charts"
                sidebarItems={sidebarItems}
                sidebarItemsDraggable={canEditChart}
                onSidebarItemsReorder={canEditChart ? handleChartReorder : undefined}
                sidebarFooter={sidebarFooter}
                tableTitle={selectedChart ? selectedChart.name : 'Analytics Dashboard'}
                tableActions={tableActions}
                tableContent={
                    selectedChart ? (
                        <div className="p-0 pb-3 sm:p-2 md:p-0 md:pb-3">
                            {/* Chart info card */}
                            <div className="mb-4 rounded-xl border border-slate-200 bg-gradient-to-br from-slate-50 to-slate-100 p-3 sm:mx-6 sm:mb-6 sm:p-4">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:gap-4 sm:text-sm">
                                    <div>
                                        <span className="text-slate-500">Type: </span>
                                        <span className="font-medium text-slate-900 capitalize">{selectedChart.chartType}</span>
                                    </div>
                                    <div className="hidden h-3 w-px bg-slate-300 sm:block" />
                                    <div>
                                        <span className="text-slate-500">Table: </span>
                                        <span className="font-medium text-slate-900">{selectedChart.tableName || 'Unknown'}</span>
                                    </div>
                                    <div className="hidden h-3 w-px bg-slate-300 sm:block" />
                                    <div>
                                        <span className="text-slate-500">Aggregation: </span>
                                        <span className="font-medium text-slate-900 capitalize">
                                            {selectedChart.config?.aggregation || 'count'}
                                        </span>
                                    </div>
                                    <div className="hidden h-3 w-px bg-slate-300 sm:block" />
                                    <div>
                                        <span className="text-slate-500">Status: </span>
                                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${selectedChart.isActive
                                            ? 'bg-emerald-50 text-status-emerald border border-emerald-200'
                                            : 'bg-slate-100 text-slate-500 border border-slate-200'
                                            }`}>
                                            {selectedChart.isActive ? 'Active' : 'Inactive'}
                                        </span>
                                    </div>
                                    {selectedChart.chartType === 'pivot' && (
                                        <>
                                            <div className="hidden h-3 w-px bg-slate-300 sm:block" />
                                            <div>
                                                <span className="text-slate-500">View: </span>
                                                <span className="font-medium text-slate-900">
                                                    {(() => {
                                                        const { displayType } = derivePivotRenderConfig(selectedChart.config);
                                                        if (displayType === 'heatmap') return 'Heatmap';
                                                        if (displayType === 'bar') return 'Bar Chart';
                                                        if (displayType === 'line') return 'Line Chart';
                                                        if (displayType === 'number') return 'Number Card';
                                                        return 'Pivot Table';
                                                    })()}
                                                </span>
                                            </div>
                                        </>
                                    )}
                                </div>
                            </div>

                            {/* Description */}
                            {selectedChart.config?.description && (
                                <div className="mb-4 rounded-xl border border-slate-200 bg-card p-3 shadow-sm sm:mb-6 sm:p-4">
                                    <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Description</h4>
                                    <p className="text-sm text-slate-600 leading-relaxed">
                                        {selectedChart.config.description}
                                    </p>
                                </div>
                            )}

                            {/* Chart visualization */}
                            {selectedChart.chartType === 'pie' ? (
                                <PieChartPreview
                                    previewData={chartData}
                                    loadingPreview={loadingData}
                                    chartName={selectedChart.name}
                                    animationId={chartAnimationCycle}
                                    innerRadius={selectedChart.config?.innerRadius ?? 40}
                                    showLabels={selectedChart.config?.showLabels ?? false}
                                    showLegend={selectedChart.config?.showLegend ?? true}
                                    className="px-0 mt-4 mb-4 min-h-0"
                                    containerHeight={360}
                                    chartHeight={240}
                                    emptyTitle="No data available"
                                    emptyDescription="No data available for this chart configuration."
                                />
                            ) : selectedChart.chartType === 'bar' ? (
                                <BarChartPreview
                                    previewData={chartData}
                                    loadingPreview={loadingData}
                                    chartName={selectedChart.name}
                                    animationId={chartAnimationCycle}
                                    barOrientation={selectedChart.config?.barOrientation ?? 'vertical'}
                                    showDataLabels={selectedChart.config?.showDataLabels ?? false}
                                    showLegend={selectedChart.config?.showLegend ?? true}
                                    barBorderRadius={selectedChart.config?.barBorderRadius ?? 4}
                                    showGrid={selectedChart.config?.showGrid ?? true}
                                    showXAxis={selectedChart.config?.showXAxis ?? true}
                                    showYAxis={selectedChart.config?.showYAxis ?? true}
                                    xAxisLabel={selectedChart.config?.xAxisLabel}
                                    yAxisLabel={selectedChart.config?.yAxisLabel}
                                    className="px-0 mt-4 mb-4"
                                    containerHeight={360}
                                    emptyTitle="No data available"
                                    emptyDescription="No data available for this chart configuration."
                                />
                            ) : selectedChart.chartType === 'pivot' ? (
                                (() => {
                                    const pivotRender = derivePivotRenderConfig(selectedChart.config);
                                    return (
                                        <PivotDisplayPreview
                                            pivotData={pivotData}
                                            pivotMatrix={pivotMatrix}
                                            loadingPreview={loadingData}
                                            chartName={selectedChart.name}
                                            pivotDisplayType={pivotRender.displayType}
                                            pivotChartType={pivotRender.chartType}
                                            pivotColorScale={selectedChart.config?.pivotColorScale ?? 'sequential'}
                                            pivotColorMin={selectedChart.config?.pivotColorMin ?? '#EFF6FF'}
                                            pivotColorMid={selectedChart.config?.pivotColorMid ?? '#FFFFFF'}
                                            pivotColorMax={selectedChart.config?.pivotColorMax ?? '#0EA5E9'}
                                            pivotShowCellValues={selectedChart.config?.pivotShowCellValues ?? true}
                                            pivotShowLegend={selectedChart.config?.pivotShowLegend ?? true}
                                            pivotLabelRotation={selectedChart.config?.pivotLabelRotation ?? 0}
                                            pivotShowTableWithNumber={selectedChart.config?.pivotShowTableWithNumber ?? true}
                                            pivotColumnTitles={selectedChart.config?.pivotColumnTitles}
                                            pivotFilters={selectedChart.config?.pivotFilters}
                                            pivotFilterColumnIds={selectedChart.config?.pivotFilterColumnIds ?? []}
                                            pivotPageFilterValues={pivotPageFilterValuesByChart[selectedChart.id] ?? getSavedPivotPageFilterValues(selectedChart.config)}
                                            onPageFilterValuesChange={(values) => {
                                                setPivotPageFilterValuesByChart((prev) => {
                                                    return {
                                                        ...prev,
                                                        [selectedChart.id]: values,
                                                    };
                                                });
                                            }}
                                            pivotFilterOptions={pivotFilterOptions}
                                            columns={pivotColumns}
                                            barOrientation={selectedChart.config?.barOrientation ?? 'vertical'}
                                            barLayout={pivotRender.barLayout}
                                            showDataLabels={selectedChart.config?.showDataLabels ?? false}
                                            showLegend={selectedChart.config?.showLegend ?? true}
                                            barBorderRadius={selectedChart.config?.barBorderRadius ?? 4}
                                            showGrid={selectedChart.config?.showGrid ?? true}
                                            showXAxis={selectedChart.config?.showXAxis ?? true}
                                            showYAxis={selectedChart.config?.showYAxis ?? true}
                                            xAxisLabel={selectedChart.config?.xAxisLabel}
                                            yAxisLabel={selectedChart.config?.yAxisLabel}
                                            lineVariant={selectedChart.config?.lineVariant ?? 'line'}
                                            lineCurve={selectedChart.config?.lineCurve ?? 'monotone'}
                                            lineWidth={selectedChart.config?.lineWidth ?? 2}
                                            lineColor={selectedChart.config?.lineColor ?? '#C41E3A'}
                                            lineShowDots={selectedChart.config?.lineShowDots}
                                            lineDotSize={selectedChart.config?.lineDotSize ?? 3}
                                            lineAreaOpacity={selectedChart.config?.lineAreaOpacity ?? 0.3}
                                            numberValueColor={selectedChart.config?.numberValueColor ?? '#0F172A'}
                                            numberLabelPosition={selectedChart.config?.numberLabelPosition ?? 'below'}
                                            numberPrefix={selectedChart.config?.numberPrefix ?? ''}
                                            numberSuffix={selectedChart.config?.numberSuffix ?? ''}
                                            numberFormat={selectedChart.config?.numberFormat ?? 'full'}
                                            numberDecimals={selectedChart.config?.numberDecimals}
                                            numberCardStyle={selectedChart.config?.numberCardStyle ?? 'minimal'}
                                            numberValueSize={selectedChart.config?.numberValueSize ?? 'lg'}
                                            numberMetrics={Array.isArray(selectedChart.config?.numberMetrics)
                                                ? selectedChart.config.numberMetrics as NumberMetric[]
                                                : undefined}
                                            numberLayout={selectedChart.config?.numberLayout ?? 'stacked'}
                                            className="px-0 mt-4 mb-4"
                                        />
                                    );
                                })()
                            ) : selectedChart.chartType === 'line' ? (
                                <LineChartPreview
                                    previewData={chartData}
                                    loadingPreview={loadingData}
                                    chartName={selectedChart.name}
                                    lineVariant={selectedChart.config?.lineVariant ?? 'line'}
                                    lineCurve={selectedChart.config?.lineCurve ?? 'monotone'}
                                    lineWidth={selectedChart.config?.lineWidth ?? 2}
                                    lineColor={selectedChart.config?.lineColor ?? '#C41E3A'}
                                    lineShowDots={selectedChart.config?.lineShowDots}
                                    lineDotSize={selectedChart.config?.lineDotSize ?? 3}
                                    lineAreaOpacity={selectedChart.config?.lineAreaOpacity ?? 0.3}
                                    showLegend={selectedChart.config?.showLegend ?? true}
                                    showGrid={selectedChart.config?.showGrid ?? true}
                                    showDataLabels={selectedChart.config?.showDataLabels ?? false}
                                    showXAxis={selectedChart.config?.showXAxis ?? true}
                                    showYAxis={selectedChart.config?.showYAxis ?? true}
                                    xAxisLabel={selectedChart.config?.xAxisLabel}
                                    yAxisLabel={selectedChart.config?.yAxisLabel}
                                    className="px-0 mt-4 mb-4"
                                    chartHeight={260}
                                    emptyTitle="No data available"
                                    emptyDescription="No data available for this chart configuration."
                                />
                            ) : selectedChart.chartType === 'number' ? (
                                (() => {
                                    const metrics = Array.isArray(selectedChart.config?.numberMetrics)
                                        ? selectedChart.config.numberMetrics as NumberMetric[]
                                        : [];
                                    const resolvedMetrics = buildResolvedMetrics(metrics, chartData, numberColumns);

                                    return (
                                        <NumberCardPreview
                                            previewData={chartData}
                                            resolvedMetrics={resolvedMetrics.length > 0 ? resolvedMetrics : undefined}
                                            loadingPreview={loadingData}
                                            chartName={selectedChart.name}
                                            numberValueColor={selectedChart.config?.numberValueColor ?? '#0F172A'}
                                            numberLabelPosition={selectedChart.config?.numberLabelPosition ?? 'below'}
                                            numberPrefix={selectedChart.config?.numberPrefix ?? ''}
                                            numberSuffix={selectedChart.config?.numberSuffix ?? ''}
                                            numberFormat={selectedChart.config?.numberFormat ?? 'full'}
                                            numberDecimals={selectedChart.config?.numberDecimals}
                                            numberCardStyle={selectedChart.config?.numberCardStyle ?? 'minimal'}
                                            numberValueSize={selectedChart.config?.numberValueSize ?? 'lg'}
                                            numberLayout={selectedChart.config?.numberLayout ?? 'stacked'}
                                            valuePattern={chartData[0]?.valuePattern}
                                            className="px-0 mt-4 mb-4"
                                            emptyTitle="No data available"
                                            emptyDescription="No data available for this chart configuration."
                                        />
                                    );
                                })()
                            ) : null}

                            {/* Data Table */}
                            {chartData.length > 0 && selectedChart.chartType !== 'number' && selectedChart.chartType !== 'pivot' && (
                                <div className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-card shadow-sm sm:mx-6">
                                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
                                        <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                                            Data Breakdown
                                        </h4>
                                    </div>
                                    <table className="w-full text-sm">
                                        <thead>
                                            <tr className="border-b border-slate-100">
                                                <th className="text-left px-4 py-2 text-xs font-medium text-slate-500">Category</th>
                                                <th className="text-right px-4 py-2 text-xs font-medium text-slate-500">Value</th>
                                                <th className="text-right px-4 py-2 text-xs font-medium text-slate-500">%</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {chartData.map((item, i) => {
                                                const total = chartData.reduce((s, d) => s + d.value, 0);
                                                const pct = total > 0 ? ((item.value / total) * 100).toFixed(1) : '0';
                                                return (
                                                    <tr key={i} className="border-b border-slate-50 hover:bg-slate-50/50">
                                                        <td className="px-4 py-2 font-medium text-slate-900">{item.name}</td>
                                                        <td className="px-4 py-2 text-right tabular-nums text-slate-700">
                                                            {item.value.toLocaleString()}
                                                        </td>
                                                        <td className="px-4 py-2 text-right tabular-nums text-slate-500">{pct}%</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="flex items-center justify-center h-full">
                            <div className="text-center">
                                <BarChart3 className="h-16 w-16 text-gray-300 mx-auto mb-4" />
                                <h3 className="text-lg font-medium text-gray-900 mb-2">No chart selected</h3>
                                <p className="text-gray-500">Select a chart from the sidebar or create a new one.</p>
                            </div>
                        </div>
                    )
                }
            />

            {/* Create Chart Modal */}
            <CreateChartModal
                projectId={projectId}
                open={showCreateModal}
                onClose={() => setShowCreateModal(false)}
                onSuccess={async () => {
                    setShowCreateModal(false);
                    await fetchCharts();
                }}
            />

            {/* Edit Chart Modal */}
            <CreateChartModal
                projectId={projectId}
                open={!!editingChart}
                onClose={() => setEditingChart(null)}
                onSuccess={async () => {
                    const chartId = editingChart?.id;
                    setEditingChart(null);
                    const newCharts = await fetchCharts();
                    // Re-select edited chart with fresh data
                    if (chartId && newCharts) {
                        const updated = newCharts.find(c => c.id === chartId);
                        if (updated) {
                            setPivotPageFilterValuesByChart((prev) => ({
                                ...prev,
                                [chartId]: getSavedPivotPageFilterValues(updated.config),
                            }));
                            setSelectedChart(updated);
                        }
                    }
                }}
                editChart={editingChart ? {
                    id: editingChart.id,
                    name: editingChart.name,
                    chartType: editingChart.chartType,
                    tableId: editingChart.tableId,
                    config: editingChart.config,
                } : null}
            />

            {/* Delete Confirmation */}
            <DeleteConfirmationDialog
                isOpen={showDeleteConfirm}
                onClose={() => {
                    setShowDeleteConfirm(false);
                    setChartToDelete(null);
                }}
                onConfirm={handleDeleteChart}
                title="Delete Chart"
                description={chartToDelete ? `Are you sure you want to delete "${chartToDelete.name}"?` : ''}
                itemName="Chart"
                isDeleting={isDeleting}
                error={error}
                warningMessage="This will permanently delete this chart. This action cannot be undone."
            >
                {chartToDelete && (
                    <DeleteDataCard
                        title="Chart Details:"
                        data={{
                            'Name': chartToDelete.name,
                            'Type': chartToDelete.chartType,
                            'Table': chartToDelete.tableName || 'Unknown',
                        }}
                    />
                )}
            </DeleteConfirmationDialog>
        </>
    );
}
