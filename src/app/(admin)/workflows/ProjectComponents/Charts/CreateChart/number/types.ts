export type NumberMetricAggregation = 'count' | 'countDistinct' | 'sum' | 'avg';

export interface NumberMetric {
    id: string;
    aggregation: NumberMetricAggregation;
    valueColumnId: string;       // empty for 'count'
    label: string;               // custom display label (empty → auto-generated)
    color: string;               // hex color e.g. '#0F172A'
    prefix: string;              // e.g. '$'
    suffix: string;              // e.g. '%'
}

// ──────────────────────────────────────────────
// Shared label & metric resolution utilities
// ──────────────────────────────────────────────

interface ColumnLike {
    id: string;
    name: string;
}

/**
 * Generate a human-readable fallback label for a metric when no custom label is set.
 * Resolves the `valueColumnId` UUID to a column name via the optional `columns` array.
 */
export function autoMetricLabel(
    metric: NumberMetric,
    columns?: ColumnLike[],
): string {
    const col = columns?.find((c) => c.id === metric.valueColumnId);
    // If columns array was provided, resolve UUID → name (or hide if not found).
    // If columns array was NOT provided, use valueColumnId as-is (pivot context uses labels).
    const scope = col?.name
        || (!metric.valueColumnId ? 'All Columns' : undefined)
        || (columns === undefined ? metric.valueColumnId : undefined);

    if (metric.aggregation === 'countDistinct') {
        return scope ? `Unique ${scope}` : 'Unique';
    }
    if (metric.aggregation === 'count') {
        return scope ? `Count of ${scope}` : 'Total Records';
    }
    if (metric.aggregation === 'sum') {
        return scope ? `Sum of ${scope}` : 'Sum';
    }
    // avg
    return scope ? `Average of ${scope}` : 'Average';
}

export interface ResolvedMetricValue {
    id?: string;
    label: string;
    value: number;
    valuePattern?: string;
    color: string;
    prefix: string;
    suffix: string;
}

/**
 * Resolve an array of NumberMetric definitions + fetched data points into
 * display-ready ResolvedMetricValue objects.
 *
 * @param metrics       — metric config array from the chart config
 * @param dataPoints    — fetched data keyed by metric.id as `name`
 * @param columns       — optional column metadata to resolve valueColumnId → name
 * @param fallbackColor — default color when metric has none
 */
export function buildResolvedMetrics(
    metrics: NumberMetric[],
    dataPoints: { name: string; value: number; valuePattern?: string }[],
    columns?: ColumnLike[],
    fallbackColor = '#0F172A',
): ResolvedMetricValue[] {
    const pointById = new Map(dataPoints.map((p) => [String(p.name), p]));

    return metrics.map((metric) => {
        const point = pointById.get(metric.id);
        const isCountMetric = metric.aggregation === 'count' || metric.aggregation === 'countDistinct';

        return {
            id: metric.id,
            label: metric.label || autoMetricLabel(metric, columns),
            value: Number(point?.value) || 0,
            valuePattern: isCountMetric ? undefined : point?.valuePattern,
            color: metric.color || fallbackColor,
            prefix: metric.prefix || '',
            suffix: metric.suffix || '',
        };
    });
}
