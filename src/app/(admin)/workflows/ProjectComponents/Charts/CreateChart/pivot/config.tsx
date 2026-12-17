'use client';

import { useMemo, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useDialogPortalTarget } from '@/components/ui/Dialog';
import {
  Check,
  ChevronDown,
  Columns3,
  Filter,
  GripVertical,
  Rows3,
  Search,
  Sigma,
  X,
} from 'lucide-react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { ColorPicker } from '@/components/ui/ColorPicker';
import { cn } from '@/lib/utils';
import { isChartDateColumn } from '../column-utils';
import { DATE_DISPLAY_OPTIONS } from '../types';
import type {
  ColumnInfo,
  DateDisplayFormat,
  DateGrouping,
  PivotChartType,
  PivotColorScale,
  PivotLabelRotation,
  PivotValueAggregation,
  PivotValueMetric,
} from '../types';

type ZoneId = 'available' | 'filters' | 'rows' | 'columns' | 'values';

interface PivotChartConfigPanelProps {
  tableId: string;
  loadingColumns: boolean;
  columns: ColumnInfo[];
  pivotRowColumnId: string;
  setPivotRowColumnId: (value: string) => void;
  pivotColumnColumnId: string;
  setPivotColumnColumnId: (value: string) => void;
  pivotFilterColumnIds: string[];
  setPivotFilterColumnIds: (value: string[]) => void;
  pivotValueMetrics: PivotValueMetric[];
  setPivotValueMetrics: (value: PivotValueMetric[]) => void;
  dateGrouping: DateGrouping;
  setDateGrouping: (value: DateGrouping) => void;
  dateDisplayFormat: DateDisplayFormat | undefined;
  setDateDisplayFormat: (value: DateDisplayFormat | undefined) => void;
}

interface PivotChartStyleControlsProps {
  pivotChartType: PivotChartType;
  setPivotChartType: (value: PivotChartType) => void;
  pivotColorScale: PivotColorScale;
  setPivotColorScale: (value: PivotColorScale) => void;
  pivotColorMin: string;
  setPivotColorMin: (value: string) => void;
  pivotColorMid: string;
  setPivotColorMid: (value: string) => void;
  pivotColorMax: string;
  setPivotColorMax: (value: string) => void;
  pivotShowCellValues: boolean;
  setPivotShowCellValues: (value: boolean) => void;
  pivotShowLegend: boolean;
  setPivotShowLegend: (value: boolean) => void;
  pivotLabelRotation: PivotLabelRotation;
  setPivotLabelRotation: (value: PivotLabelRotation) => void;
}

const AGGREGATIONS: { id: PivotValueAggregation; label: string; short: string }[] = [
  { id: 'count', label: 'Count of Records', short: 'COUNT' },
  { id: 'sum', label: 'Sum of Values', short: 'SUM' },
  { id: 'avg', label: 'Average of Values', short: 'AVG' },
];

const ZONES: Record<Exclude<ZoneId, 'available'>, { icon: React.ElementType; label: string }> = {
  filters: { icon: Filter, label: 'Filters' },
  rows: { icon: Rows3, label: 'Rows' },
  columns: { icon: Columns3, label: 'Columns' },
  values: { icon: Sigma, label: 'Values' },
};

let pivotMetricSequence = 0;
function createPivotMetric(partial?: Partial<PivotValueMetric>): PivotValueMetric {
  pivotMetricSequence += 1;
  return {
    id: `pivot_metric_${Date.now()}_${pivotMetricSequence}`,
    aggregation: 'count',
    valueColumnId: '',
    ...partial,
  };
}

function findZone(id: string, zones: Record<ZoneId, string[]>): ZoneId | null {
  if (id in zones) return id as ZoneId;
  for (const [zone, items] of Object.entries(zones) as [ZoneId, string[]][]) {
    if (items.includes(id)) return zone;
  }
  return null;
}

function isNumericValueColumn(column?: Pick<ColumnInfo, 'dataType'> | null): boolean {
  return column?.dataType === 'number';
}

function selectedAggregationAllowsColumn(
  aggregation: PivotValueAggregation,
  column?: Pick<ColumnInfo, 'dataType'> | null
): boolean {
  if (!column) return false;
  return aggregation === 'count' || isNumericValueColumn(column);
}

function canDrop(
  column: ColumnInfo | undefined,
  zone: ZoneId
): boolean {
  if (!column) return false;
  return zone !== 'values' || true;
}

function metricDisplayLabel(
  aggregation: PivotValueAggregation,
  columnName?: string
): string {
  if (aggregation === 'sum') {
    return columnName ? `Sum of ${columnName}` : 'Sum of Values';
  }
  if (aggregation === 'avg') {
    return columnName ? `Average of ${columnName}` : 'Average of Values';
  }
  return columnName ? `Count of ${columnName}` : 'Count of Records';
}

function SortableField({
  column,
  zone,
  onRemove,
  onAssign,
  sortableId,
  displayName,
}: {
  column: ColumnInfo;
  zone: ZoneId;
  onRemove?: () => void;
  onAssign?: () => void;
  sortableId?: string;
  displayName?: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: sortableId ?? column.id });
  const style = { transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 20 : 'auto' };
  const isAvailable = zone === 'available';
  const name = displayName || column.name;

  return (
    <div ref={setNodeRef} style={style} className={cn(
      'flex min-w-0 items-center gap-1 rounded-md border border-border bg-card px-1.5 py-1 text-xs text-foreground',
      isDragging && 'opacity-40',
    )}>
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Drag ${name}`}
        className="flex size-6 shrink-0 touch-none cursor-grab items-center justify-center rounded-sm text-muted-foreground hover:bg-muted active:cursor-grabbing"
      >
        <GripVertical className="size-4" aria-hidden="true" />
      </button>
      {isAvailable ? (
        <button
          type="button"
          onClick={onAssign}
          className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-sm py-1 text-left hover:text-primary"
          title={`Assign ${name}`}
        >
          <span className="min-w-0 break-words font-medium">{name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{column.dataType}</span>
        </button>
      ) : (
        <span title={name} className="min-w-0 flex-1 break-words font-medium">{name}</span>
      )}
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Remove ${name}`} className="flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function SortableValueMetricField({
  metricId,
  aggregation,
  column,
  onAggregationChange,
  onRemove,
}: {
  metricId: string;
  aggregation: PivotValueAggregation;
  column?: ColumnInfo;
  onAggregationChange: (aggregation: PivotValueAggregation) => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: metricId });
  const style = { transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 20 : 'auto' };
  const supportedAggregations = AGGREGATIONS.filter((aggregationOption) => (
    column
      ? selectedAggregationAllowsColumn(aggregationOption.id, column)
      : aggregationOption.id === 'count'
  ));
  const metricLabel = metricDisplayLabel(aggregation, column?.name);
  const showAggregationDropdown = supportedAggregations.length > 1;

  return (
    <div ref={setNodeRef} style={style} className={cn(isDragging && 'opacity-40')}>
      <div className="flex min-w-0 items-center gap-1 rounded-md border border-border bg-card px-1 py-1">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag ${metricLabel}`}
          className="flex size-6 shrink-0 touch-none cursor-grab items-center justify-center rounded-sm text-muted-foreground hover:text-foreground active:cursor-grabbing"
        >
          <GripVertical className="h-3 w-3" />
        </button>

        {showAggregationDropdown ? (
          <CustomDropdown
            align="start"
            matchWidth={false}
            className="flex-1 min-w-0"
            trigger={(
              <button
                type="button"
                title={metricLabel}
                className="flex min-h-7 w-full items-center justify-between gap-1 rounded-sm px-1 py-0.5 text-left text-xs font-medium text-foreground hover:bg-muted"
              >
                <span className="min-w-0 break-words">{metricLabel}</span>
                <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            )}
          >
            <CustomDropdownContent className="w-[240px] max-w-[280px] p-1">
              {supportedAggregations.map((aggregationOption) => (
                <CustomDropdownItem
                  key={aggregationOption.id}
                  onClick={() => onAggregationChange(aggregationOption.id)}
                  className="flex items-center justify-between"
                >
                  <span className={cn(aggregation === aggregationOption.id ? 'text-primary font-semibold' : 'text-slate-700')}>
                    {metricDisplayLabel(aggregationOption.id, column?.name)}
                  </span>
                  {aggregation === aggregationOption.id && <Check className="w-4 h-4 text-primary" />}
                </CustomDropdownItem>
              ))}
            </CustomDropdownContent>
          </CustomDropdown>
        ) : (
          <span className="min-w-0 flex-1 break-words text-xs font-medium text-foreground">{metricLabel}</span>
        )}

        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${metricLabel}`}
          className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}

function ZoneCard({
  id,
  count,
  hasActive,
  canAccept,
  children,
  className,
}: {
  id: Exclude<ZoneId, 'available'>;
  count: number;
  hasActive: boolean;
  canAccept: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const meta = ZONES[id];
  const Icon = meta.icon;
  return (
    <section
      ref={setNodeRef}
      aria-label={meta.label}
      data-pivot-drop-zone={id}
      className={cn(
        'flex h-full min-w-0 flex-col gap-1.5 rounded-md border bg-background p-2 transition-colors',
        isOver && hasActive && canAccept
          ? 'border-primary bg-primary-soft'
          : count === 0 ? 'border-dashed border-input' : 'border-border',
        className,
      )}
    >
      <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
        <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />
        {meta.label}
      </h4>
      {children}
      {count === 0 && <p className="flex flex-1 items-center justify-center text-xs text-muted-foreground">Drop fields here</p>}
    </section>
  );
}

function AvailableZone({
  hasActive,
  children,
}: {
  hasActive: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: 'available' });
  return (
    <div
      ref={setNodeRef}
      data-pivot-dnd-scroll="true"
      className={cn(
        'min-h-20 max-h-64 overflow-y-auto rounded-md border border-border bg-background p-1.5 transition-colors',
        isOver && hasActive ? 'border-primary bg-primary-soft' : ''
      )}
    >
      {children}
    </div>
  );
}

export function PivotChartConfigPanel({
  tableId,
  loadingColumns,
  columns,
  pivotRowColumnId,
  setPivotRowColumnId,
  pivotColumnColumnId,
  setPivotColumnColumnId,
  pivotFilterColumnIds,
  setPivotFilterColumnIds,
  pivotValueMetrics,
  setPivotValueMetrics,
  dateGrouping,
  setDateGrouping,
  dateDisplayFormat,
  setDateDisplayFormat,
}: PivotChartConfigPanelProps) {
  const dialogPortalTarget = useDialogPortalTarget();
  const [search, setSearch] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const autoScroll = useMemo(
    () => ({
      canScroll: (element: Element) =>
        element instanceof HTMLElement &&
        (element.dataset.pivotDndScroll === 'true' || element.dataset.chartStepViewport === 'true'),
      threshold: { x: 0.01, y: 0.2 },
    }),
    []
  );

  const byId = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns]);
  const selectedRowColumn = byId.get(pivotRowColumnId);
  const selectedColumnColumn = byId.get(pivotColumnColumnId);
  const showDateGrouping = isChartDateColumn(selectedRowColumn) || isChartDateColumn(selectedColumnColumn);
  const dateGroupingHint = isChartDateColumn(selectedRowColumn) && isChartDateColumn(selectedColumnColumn)
    ? 'Applies to date-based row and column labels.'
    : isChartDateColumn(selectedRowColumn)
      ? 'Applies to row labels.'
      : 'Applies to column labels.';
  const cleanFilters = useMemo(() => {
    const seen = new Set<string>();
    return pivotFilterColumnIds.filter((id) => {
      if (!byId.has(id)) return false;
      if (id === pivotRowColumnId || id === pivotColumnColumnId) return false;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [pivotFilterColumnIds, byId, pivotRowColumnId, pivotColumnColumnId]);

  const assigned = useMemo(
    () => new Set([pivotRowColumnId, pivotColumnColumnId, ...cleanFilters].filter(Boolean)),
    [pivotRowColumnId, pivotColumnColumnId, cleanFilters]
  );
  const available = useMemo(() => columns.map((c) => c.id).filter((id) => !assigned.has(id)), [columns, assigned]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return available;
    return available.filter((id) => {
      const col = byId.get(id);
      return Boolean(col && (col.name.toLowerCase().includes(q) || col.dataType.toLowerCase().includes(q)));
    });
  }, [search, available, byId]);

  const zones = useMemo<Record<ZoneId, string[]>>(() => ({
    available,
    filters: cleanFilters,
    rows: pivotRowColumnId ? [pivotRowColumnId] : [],
    columns: pivotColumnColumnId ? [pivotColumnColumnId] : [],
    values: pivotValueMetrics.map((metric) => metric.id),
  }), [available, cleanFilters, pivotRowColumnId, pivotColumnColumnId, pivotValueMetrics]);

  const activeCol = activeId ? byId.get(activeId) : undefined;

  useEffect(() => {
    let changed = false;
    const normalizedMetrics = pivotValueMetrics.map((metric) => {
      let nextAggregation = metric.aggregation === 'sum' || metric.aggregation === 'avg' || metric.aggregation === 'count'
        ? metric.aggregation
        : 'count';

      const nextValueColumnId = metric.valueColumnId || '';
      if (nextAggregation === 'sum' || nextAggregation === 'avg') {
        const matchedColumn = nextValueColumnId ? byId.get(nextValueColumnId) : undefined;
        if (!nextValueColumnId || !matchedColumn || !isNumericValueColumn(matchedColumn)) {
          nextAggregation = 'count';
          changed = true;
        }
      }

      const hasId = typeof metric.id === 'string' && metric.id.length > 0;
      if (!hasId) {
        changed = true;
      }

      if (nextAggregation !== metric.aggregation || nextValueColumnId !== (metric.valueColumnId || '') || !hasId) {
        return {
          ...metric,
          id: hasId ? metric.id : createPivotMetric().id,
          aggregation: nextAggregation,
          valueColumnId: nextValueColumnId,
        };
      }

      return metric;
    });

    if (changed) {
      setPivotValueMetrics(normalizedMetrics);
    }
  }, [pivotValueMetrics, byId, setPivotValueMetrics]);

  const removeMetric = (metricId: string) => {
    setPivotValueMetrics(pivotValueMetrics.filter((metric) => metric.id !== metricId));
  };

  const updateMetricAggregation = (metricId: string, aggregation: PivotValueAggregation) => {
    setPivotValueMetrics(
      pivotValueMetrics.map((metric) => {
        if (metric.id !== metricId) return metric;

        const columnMeta = metric.valueColumnId ? byId.get(metric.valueColumnId) : undefined;
        const nextAggregation = selectedAggregationAllowsColumn(aggregation, columnMeta)
          ? aggregation
          : 'count';

        if (nextAggregation === metric.aggregation) {
          return metric;
        }

        return {
          ...metric,
          aggregation: nextAggregation,
        };
      })
    );
  };

  const resolveDropAggregation = (column: ColumnInfo): PivotValueAggregation | null => {
    const existing = new Set(
      pivotValueMetrics
        .filter((metric) => metric.valueColumnId === column.id)
        .map((metric) => metric.aggregation)
    );

    if (!isNumericValueColumn(column)) {
      return existing.has('count') ? null : 'count';
    }

    const fallbackOrder: PivotValueAggregation[] = ['count', 'avg', 'sum'];
    const nextUnused = fallbackOrder.find((aggregationOption) => !existing.has(aggregationOption));
    return nextUnused ?? null;
  };

  const addMetricForColumn = (columnId: string) => {
    const column = byId.get(columnId);
    if (!column) return;

    const nextAggregation = resolveDropAggregation(column);
    if (!nextAggregation) return;

    setPivotValueMetrics([
      ...pivotValueMetrics,
      createPivotMetric({
        aggregation: nextAggregation,
        valueColumnId: columnId,
      }),
    ]);
  };

  const commit = (next: { filters: string[]; row: string; column: string }) => {
    setPivotFilterColumnIds(next.filters);
    setPivotRowColumnId(next.row);
    setPivotColumnColumnId(next.column);
  };

  const remove = (id: string) => commit({
    filters: cleanFilters.filter((x) => x !== id),
    row: pivotRowColumnId === id ? '' : pivotRowColumnId,
    column: pivotColumnColumnId === id ? '' : pivotColumnColumnId,
  });

  const quickAdd = (id: string) => {
    const columnMeta = byId.get(id);
    if (!columnMeta) return;
    let row = pivotRowColumnId;
    let column = pivotColumnColumnId;
    let filters = cleanFilters.filter((x) => x !== id);
    if (!row) row = id;
    else if (!column) column = id;
    else if (canDrop(columnMeta, 'values')) addMetricForColumn(id);
    else filters.push(id);
    commit({ filters, row, column });
  };

  const onDragStart = (event: DragStartEvent) => setActiveId(String(event.active.id));
  const onDragEnd = (event: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = event;
    if (!over) return;
    const activeField = String(active.id);
    const overId = String(over.id);
    const from = findZone(activeField, zones);
    const to = findZone(overId, zones);
    if (!from || !to) return;

    if (from === 'values') {
      if (to === 'values' && activeField !== overId) {
        const oldIndex = zones.values.indexOf(activeField);
        const newIndex = zones.values.indexOf(overId);
        if (oldIndex !== -1 && newIndex !== -1) {
          setPivotValueMetrics(arrayMove(pivotValueMetrics, oldIndex, newIndex));
        }
      } else if (to === 'available') {
        removeMetric(activeField);
      }
      return;
    }

    const col = byId.get(activeField);
    if (!canDrop(col, to)) return;

    if (from === to) {
      if (to === 'filters' && activeField !== overId) {
        const oldIndex = cleanFilters.indexOf(activeField);
        const newIndex = cleanFilters.indexOf(overId);
        if (oldIndex !== -1 && newIndex !== -1) setPivotFilterColumnIds(arrayMove(cleanFilters, oldIndex, newIndex));
      }
      return;
    }

    let filters = cleanFilters.filter((id) => id !== activeField);
    let row = pivotRowColumnId === activeField ? '' : pivotRowColumnId;
    let column = pivotColumnColumnId === activeField ? '' : pivotColumnColumnId;

    if (to === 'filters') {
      const index = filters.indexOf(overId);
      if (index === -1) filters.push(activeField);
      else filters.splice(index, 0, activeField);
    }
    if (to === 'rows') row = activeField;
    if (to === 'columns') column = activeField;
    if (to === 'values') {
      addMetricForColumn(activeField);
    }
    commit({ filters, row, column });
  };

  return (
    <div className="min-w-0">
      <div className="space-y-3 rounded-lg border border-border bg-card p-3 sm:p-4">
        {tableId && (
          <>
            {loadingColumns ? (
              <div className="flex flex-col items-center justify-center py-6 text-xs text-slate-500 font-medium gap-2 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                <div className="w-5 h-5 border-2 border-slate-300 border-t-primary rounded-full animate-spin" />
                <span>Scanning columns...</span>
              </div>
            ) : columns.length === 0 ? (
              <div className="text-center py-8 text-sm text-muted-foreground bg-slate-50/50 rounded-xl border border-dashed border-slate-200">No columns found</div>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                autoScroll={autoScroll}
                onDragStart={onDragStart}
                onDragCancel={() => setActiveId(null)}
                onDragEnd={onDragEnd}
              >
                <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                  {/* Available Fields - left column */}
                  <div className="min-w-0 space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-foreground">Available fields</h3>
                    </div>
                    <div className="relative">
                      <Search className="h-3 w-3 text-muted-foreground absolute left-2 top-1/2 -translate-y-1/2" />
                      <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search fields" placeholder="Search fields" className="h-8 w-full rounded-md border border-input bg-background pl-7 pr-2 text-sm text-foreground" />
                    </div>
                    <AvailableZone hasActive={Boolean(activeCol)}>
                      <SortableContext items={shown} strategy={verticalListSortingStrategy}>
                        <div className="space-y-1">
                          {shown.map((id) => byId.get(id) ? (
                            <SortableField key={id} column={byId.get(id)!} zone="available" onAssign={() => quickAdd(id)} />
                          ) : null)}
                          {shown.length === 0 && <div className="text-center py-4 text-[10px] text-muted-foreground">{available.length === 0 ? 'All assigned' : 'No matches'}</div>}
                        </div>
                      </SortableContext>
                    </AvailableZone>
                  </div>

                  <div className="min-w-0 space-y-2">
                    <p className="text-xs text-muted-foreground">Drag fields into the boxes, or select a field to assign it.</p>
                    <div className="grid h-60 grid-cols-2 grid-rows-2 gap-2">
                      <ZoneCard id="filters" count={zones.filters.length} hasActive={Boolean(activeCol)} canAccept={canDrop(activeCol, 'filters')}>
                        <div className={cn("flex min-h-0 flex-1 flex-col", zones.filters.length === 0 && "hidden")}>
                          <SortableContext items={zones.filters} strategy={verticalListSortingStrategy}><div className="min-h-0 flex-1 space-y-1 overflow-y-auto">{zones.filters.map((id) => byId.get(id) ? <SortableField key={id} column={byId.get(id)!} zone="filters" onRemove={() => remove(id)} /> : null)}</div></SortableContext>
                        </div>
                      </ZoneCard>

                      <ZoneCard id="columns" count={zones.columns.length} hasActive={Boolean(activeCol)} canAccept={canDrop(activeCol, 'columns')}>
                        <div className={cn("flex min-h-0 flex-1 flex-col", zones.columns.length === 0 && "hidden")}>
                          <SortableContext items={zones.columns} strategy={verticalListSortingStrategy}><div className="min-h-0 flex-1 space-y-1 overflow-y-auto">{zones.columns.map((id) => byId.get(id) ? <SortableField key={id} column={byId.get(id)!} zone="columns" onRemove={() => remove(id)} /> : null)}</div></SortableContext>
                        </div>
                      </ZoneCard>

                      <ZoneCard id="rows" count={zones.rows.length} hasActive={Boolean(activeCol)} canAccept={canDrop(activeCol, 'rows')}>
                        <div className={cn("flex min-h-0 flex-1 flex-col", zones.rows.length === 0 && "hidden")}>
                          <SortableContext items={zones.rows} strategy={verticalListSortingStrategy}><div className="min-h-0 flex-1 space-y-1 overflow-y-auto">{zones.rows.map((id) => byId.get(id) ? <SortableField key={id} column={byId.get(id)!} zone="rows" onRemove={() => remove(id)} /> : null)}</div></SortableContext>
                        </div>
                      </ZoneCard>

                      <ZoneCard id="values" count={zones.values.length} hasActive={Boolean(activeCol)} canAccept={canDrop(activeCol, 'values')}>
                        <div className={cn("flex min-h-0 flex-1 flex-col", zones.values.length === 0 && "hidden")}>
                          <SortableContext items={zones.values} strategy={verticalListSortingStrategy}>
                            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
                              {pivotValueMetrics.map((metric) => {
                                const columnMeta = metric.valueColumnId ? byId.get(metric.valueColumnId) : undefined;
                                return (
                                  <SortableValueMetricField
                                    key={metric.id}
                                    metricId={metric.id}
                                    aggregation={metric.aggregation}
                                    column={columnMeta}
                                    onAggregationChange={(aggregation) => updateMetricAggregation(metric.id, aggregation)}
                                    onRemove={() => removeMetric(metric.id)}
                                  />
                                );
                              })}
                            </div>
                          </SortableContext>
                        </div>
                      </ZoneCard>
                    </div>
                  </div>
                </div>

                {typeof document !== 'undefined' && createPortal(
                  <DragOverlay>
                    {activeCol ? (
                      <div className="inline-flex items-center gap-1.5 h-7 px-2 rounded-lg border border-slate-300 bg-card shadow-md text-[11px] font-semibold text-slate-700">
                        <GripVertical className="h-3 w-3 text-muted-foreground" />
                        <span className="max-w-[140px] truncate">{activeCol.name}</span>
                      </div>
                    ) : null}
                  </DragOverlay>,
                  dialogPortalTarget ?? document.body
                )}
              </DndContext>
            )}

            {showDateGrouping && !loadingColumns && columns.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-3">
                <div className="space-y-1">
                  <span className="text-xs font-medium text-foreground block">Date Grouping</span>
                  <p className="text-[10px] text-slate-500">{dateGroupingHint}</p>
                  <CustomDropdown
                    trigger={
                      <button
                        type="button"
                        className="flex items-center justify-between w-full h-9 px-3 text-sm text-left bg-card border border-slate-200 rounded-xl hover:border-slate-300"
                      >
                        <span className="truncate font-medium text-slate-700">
                          {dateGrouping === 'day'
                            ? 'By Day'
                            : dateGrouping === 'week'
                              ? 'By Week'
                              : dateGrouping === 'month'
                                ? 'By Month'
                                : dateGrouping === 'quarter'
                                  ? 'By Quarter'
                                  : 'By Year'}
                        </span>
                        <ChevronDown className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                      </button>
                    }
                    matchWidth
                    className="w-full"
                  >
                    <CustomDropdownContent className="p-1 w-full">
                      <CustomDropdownItem onClick={() => setDateGrouping('day')} className="flex items-center justify-between">
                        <span className={cn(dateGrouping === 'day' ? 'text-primary font-semibold' : '')}>By Day</span>
                        {dateGrouping === 'day' && <Check className="w-4 h-4 text-primary" />}
                      </CustomDropdownItem>
                      <CustomDropdownItem onClick={() => setDateGrouping('week')} className="flex items-center justify-between">
                        <span className={cn(dateGrouping === 'week' ? 'text-primary font-semibold' : '')}>By Week</span>
                        {dateGrouping === 'week' && <Check className="w-4 h-4 text-primary" />}
                      </CustomDropdownItem>
                      <CustomDropdownItem onClick={() => setDateGrouping('month')} className="flex items-center justify-between">
                        <span className={cn(dateGrouping === 'month' ? 'text-primary font-semibold' : '')}>By Month</span>
                        {dateGrouping === 'month' && <Check className="w-4 h-4 text-primary" />}
                      </CustomDropdownItem>
                      <CustomDropdownItem onClick={() => setDateGrouping('quarter')} className="flex items-center justify-between">
                        <span className={cn(dateGrouping === 'quarter' ? 'text-primary font-semibold' : '')}>By Quarter</span>
                        {dateGrouping === 'quarter' && <Check className="w-4 h-4 text-primary" />}
                      </CustomDropdownItem>
                      <CustomDropdownItem onClick={() => setDateGrouping('year')} className="flex items-center justify-between">
                        <span className={cn(dateGrouping === 'year' ? 'text-primary font-semibold' : '')}>By Year</span>
                        {dateGrouping === 'year' && <Check className="w-4 h-4 text-primary" />}
                      </CustomDropdownItem>
                    </CustomDropdownContent>
                  </CustomDropdown>
                </div>

                <div className="space-y-1">
                  <span className="text-xs font-medium text-foreground block">Display Format</span>
                  <CustomDropdown
                    trigger={
                      <button
                        type="button"
                        className="flex items-center justify-between w-full h-9 px-3 text-sm text-left bg-card border border-slate-200 rounded-xl hover:border-slate-300"
                      >
                        <span className="truncate font-medium text-slate-700">
                          {(() => {
                            const options = DATE_DISPLAY_OPTIONS[dateGrouping];
                            const active = options.find((option) => option.value === dateDisplayFormat) || options[0];
                            return <>{active.label} <span className="text-muted-foreground font-normal ml-1">({active.example})</span></>;
                          })()}
                        </span>
                        <ChevronDown className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                      </button>
                    }
                    matchWidth
                    className="w-full"
                  >
                    <CustomDropdownContent className="p-1 w-full">
                      {DATE_DISPLAY_OPTIONS[dateGrouping].map((option) => {
                        const isActive = dateDisplayFormat === option.value || (!dateDisplayFormat && option === DATE_DISPLAY_OPTIONS[dateGrouping][0]);
                        return (
                          <CustomDropdownItem
                            key={option.value}
                            onClick={() => setDateDisplayFormat(option.value)}
                            className="flex items-center justify-between"
                          >
                            <div className="flex flex-col">
                              <span className={cn(isActive ? 'text-primary font-semibold' : 'font-medium')}>{option.label}</span>
                              <span className="text-[10px] text-muted-foreground">{option.example}</span>
                            </div>
                            {isActive && <Check className="w-4 h-4 text-primary flex-shrink-0" />}
                          </CustomDropdownItem>
                        );
                      })}
                    </CustomDropdownContent>
                  </CustomDropdown>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function PivotChartStyleControls({
  pivotChartType,
  setPivotChartType,
  pivotColorScale,
  setPivotColorScale,
  pivotColorMin,
  setPivotColorMin,
  pivotColorMid,
  setPivotColorMid,
  pivotColorMax,
  setPivotColorMax,
  pivotShowCellValues,
  setPivotShowCellValues,
  pivotShowLegend,
  setPivotShowLegend,
  pivotLabelRotation,
  setPivotLabelRotation,
}: PivotChartStyleControlsProps) {
  const isHeatmap = pivotChartType === 'heatmap';

  if (!isHeatmap) {
    return null;
  }

  return (
    <div className="min-w-0">
      <div className="space-y-3 rounded-lg border border-border bg-card p-3 sm:p-4">
        <div className="space-y-2">
          <span className="text-xs font-medium text-foreground">Color Scale</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setPivotColorScale('sequential')} className={cn('px-3 h-8 rounded-lg text-xs font-semibold border', pivotColorScale === 'sequential' ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-slate-600 border-slate-200 hover:border-slate-300')}>Sequential</button>
            <button type="button" onClick={() => setPivotColorScale('diverging')} className={cn('px-3 h-8 rounded-lg text-xs font-semibold border', pivotColorScale === 'diverging' ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-slate-600 border-slate-200 hover:border-slate-300')}>Diverging</button>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <ColorPicker value={pivotColorMin} onChange={setPivotColorMin} label="Low Color" />
          {pivotColorScale === 'diverging' && <ColorPicker value={pivotColorMid} onChange={setPivotColorMid} label="Mid Color" />}
          <ColorPicker value={pivotColorMax} onChange={setPivotColorMax} label="High Color" />
        </div>
        <div className="space-y-2">
          <span className="text-xs font-medium text-foreground">Column Label Rotation</span>
          <div className="flex items-center gap-2">
            {[0, -45, -90].map((rotation) => (
              <button key={rotation} type="button" onClick={() => setPivotLabelRotation(rotation as PivotLabelRotation)} className={cn('px-3 h-8 rounded-lg text-xs font-semibold border', pivotLabelRotation === rotation ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-slate-600 border-slate-200 hover:border-slate-300')}>
                {rotation === 0 ? '0 deg' : `${rotation} deg`}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
