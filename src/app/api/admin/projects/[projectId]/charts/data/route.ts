import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { isTableHot } from '@/lib/charts/chart-hot-state';
import { getChartResponseCache, setChartResponseCache } from '@/lib/charts/chart-response-cache';
import { tableRows } from '@/lib/drizzle/schema/table-rows';
import { tableColumns } from '@/lib/drizzle/schema/table-columns';
import { sheetCells } from '@/lib/drizzle/schema/sheet-cells';
import { tables } from '@/lib/drizzle/schema/tables';
import { sheetStyles } from '@/lib/drizzle/schema/sheet-styles';
import { charts } from '@/lib/drizzle/schema/charts';
import { getTableDataVersion } from '@/lib/services/table-version-service';
import { asc, and, eq, inArray, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import {
  excelSerialToJSDate,
  formatCellDisplayValue,
  isDateColumnType,
  isDateFormatPattern,
  isExcelDateSerial,
} from '@/lib/utils/cell-value';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { forbiddenResponse, resolveProjectAccessContext } from '@/lib/shared/project-access';
import { hasTeamPermission } from '@/lib/shared/permission-model';

interface ColumnMeta {
  id: string;
  columnName: string;
  displayName: string | null;
  dataType: string;
}

/**
 * Chart-facing projection of one sparse sheet cell. Charts consume the
 * normalized `sheet_cells` projections directly instead of rebuilding the
 * removed `table_rows.data` Univer JSONB payload.
 */
interface ChartCellProjection {
  rawValue?: unknown;
  textValue?: string;
  numberValue?: number;
  dateValue?: string;
  boolValue?: boolean;
  formatPattern?: string;
}

interface AggregateBucket {
  count: number;
  sum: number;
  avgCount: number;
}

// Maps a display label → ISO-style sort key (for date-grouped dimensions)
type LabelSortKeyMap = Map<string, string>;

interface PivotMetricDefinition {
  key: string;
  aggregation: 'count' | 'sum' | 'avg';
  valueColumnIds: string[];
  label: string;
}

interface NumberMetricDefinition {
  id: string;
  aggregation: 'count' | 'countDistinct' | 'sum' | 'avg';
  valueColumnIds: string[];
}

interface PivotFilterColumnRuntime {
  columnId: string;
  columnName: string;
  columnDataType: string;
  uniqueValues: Set<string>;
}

interface PivotFilterConstraintRuntime {
  columnName: string;
  columnId: string;
  columnDataType: string;
  allowedValueSet: Set<string>;
}

interface PivotMetricRuntime {
  metric: PivotMetricDefinition;
  buckets: PivotMetricBuckets;
  valueColumns: ColumnMeta[];
}

type DateGroupingUnit = 'day' | 'week' | 'month' | 'quarter' | 'year';

interface GroupedChartDataResult {
  data: Array<{ name: string; value: number }>;
  valuePattern?: string;
}

interface PivotMatrixPayload {
  rows: string[];
  columns: string[];
  values: number[][];
  valuePattern?: string;
}

interface PivotPayload {
  data: Array<{ rowLabel: string; columnLabel: string; value: number }>;
  pivot: PivotMatrixPayload;
  filterOptions?: Record<string, string[]>;
}

interface PivotTelemetryCounts {
  rows_scanned: number;
  rows_after_filter: number;
  unique_row_labels: number;
  unique_col_labels: number;
  cells_emitted: number;
}

interface DateBucketCacheEntry {
  sortKey: string;
  displayLabel: string;
}

type DateBucketCache = Map<string, DateBucketCacheEntry | null>;
type PivotMetricBuckets = Map<string, Map<string, AggregateBucket>>;
type DateAggregationMode = 'in_memory' | 'sql';

const EMPTY_LABEL = '(Empty/Invalid)';
const PIVOT_DEFAULT_COLUMN = 'Value';
const MAX_PIVOT_MATRIX_CELLS = 100_000;
const DASHBOARD_CACHE_CONTROL = 'private, max-age=30, stale-while-revalidate=60';
const SAFE_NUMERIC_REGEX = String.raw`^[+-]?([0-9]+(\.[0-9]+)?|\.[0-9]+)$`;
const SAFE_ISO_DATE_REGEX = String.raw`^[0-9]{4}-[0-9]{2}-[0-9]{2}$`;
const SAFE_ISO_TIMESTAMP_WITH_TZ_REGEX = String.raw`^[0-9]{4}-[0-9]{2}-[0-9]{2}[T\s](0[0-9]|1[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?(Z|[+-](0[0-9]|1[0-4])(:?[0-5][0-9])?)$`;
const SAFE_ISO_TIMESTAMP_NO_TZ_REGEX = String.raw`^[0-9]{4}-[0-9]{2}-[0-9]{2}[T\s](0[0-9]|1[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?$`;
const SAFE_TEXTUAL_DAY_MONTH_YEAR_REGEX = String.raw`^([0-9]{1,2})-([A-Za-z]{3,9})-?([0-9]{4})$`;
const SAFE_DATE_FORMAT_PATTERN_REGEX = String.raw`(^|[^A-Z])(D{1,4}|H{1,2}|M{1,4}|S{1,2}|Y{1,4}|AM/PM)($|[^A-Z])`;
const DATE_GROUPING_MODE_FLAG = 'CHARTS_DATE_AGGREGATION_MODE';
const SQL_DATE_GROUPING_SHADOW_COMPARE_FLAG = 'CHARTS_SQL_DATE_GROUPING_SHADOW_COMPARE';
const EXPLICIT_CELL_STYLE_ALIAS = 'chart_explicit_cell_styles';
const ROW_DEFAULT_STYLE_ALIAS = 'chart_row_default_styles';
const COLUMN_DEFAULT_STYLE_ALIAS = 'chart_column_default_styles';
const TABLE_DEFAULT_STYLE_ALIAS = 'chart_table_default_styles';

function aliasedColumn(aliasName: string, columnName: string): SQL {
  return sql`${sql.identifier(aliasName)}.${sql.identifier(columnName)}`;
}
const ENABLE_IN_MEMORY_DATE_FALLBACK_FLAG = 'CHARTS_ENABLE_IN_MEMORY_DATE_FALLBACK';
const PIVOT_DATE_GROUPING_MODE_FLAG = 'CHARTS_PIVOT_DATE_AGGREGATION_MODE';
const SQL_PIVOT_DATE_GROUPING_SHADOW_COMPARE_FLAG = 'CHARTS_SQL_PIVOT_DATE_SHADOW_COMPARE';
const ENABLE_IN_MEMORY_PIVOT_DATE_FALLBACK_FLAG = 'CHARTS_ENABLE_IN_MEMORY_PIVOT_DATE_FALLBACK';

let sqlDateGroupingFallbackCount = 0;
let sqlDateGroupingMismatchCount = 0;
let sqlPivotDateGroupingFallbackCount = 0;
let sqlPivotDateGroupingMismatchCount = 0;
const SERVER_TIME_ZONE = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
})();

function jsonWithOptionalCache(
  body: unknown,
  shouldCache: boolean,
  init?: ResponseInit
): NextResponse {
  const response = NextResponse.json(body, init);
  if (shouldCache) {
    response.headers.set('Cache-Control', DASHBOARD_CACHE_CONTROL);
  }
  return response;
}

function normalizeOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeStringArray(values: unknown, sortValues = false): string[] {
  if (!Array.isArray(values)) return [];

  const normalizedValues = values
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);

  return sortValues ? Array.from(new Set(normalizedValues)).sort() : normalizedValues;
}

function normalizeStringArrayMap(values: unknown): Record<string, string[]> {
  if (!values || typeof values !== 'object') return {};

  const normalizedEntries = Object.entries(values as Record<string, unknown>)
    .map(([key, selectedValues]) => {
      const normalizedKey = normalizeOptionalString(key);
      if (!normalizedKey) return null;

      const normalizedSelectedValues = normalizeStringArray(selectedValues, true);
      if (normalizedSelectedValues.length === 0) return null;

      return [normalizedKey, normalizedSelectedValues] as const;
    })
    .filter((entry): entry is readonly [string, string[]] => entry !== null)
    .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey));

  return Object.fromEntries(normalizedEntries);
}

function stableCacheCopy(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stableCacheCopy(item));
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (!value || typeof value !== 'object') {
    return value;
  }

  const record = value as Record<string, unknown>;
  const normalized: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    const currentValue = record[key];

    if ((key === 'valueColumnIds' || key === 'pivotFilterColumnIds') && Array.isArray(currentValue)) {
      normalized[key] = normalizeStringArray(currentValue, true);
      continue;
    }

    if (key === 'pivotFilterValues') {
      normalized[key] = normalizeStringArrayMap(currentValue);
      continue;
    }

    normalized[key] = stableCacheCopy(currentValue);
  }

  return normalized;
}

function buildChartMemoizationHash(payload: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(stableCacheCopy(payload)))
    .digest('hex');
}

function sqlOnlyUnavailableResponse(error: string): NextResponse {
  return NextResponse.json(
    { success: false, error },
    { status: 503 }
  );
}

function isEnvFlagEnabled(name: string): boolean {
  const value = process.env[name];
  if (typeof value !== 'string') return false;

  const normalized = value.trim().toLowerCase();
  return normalized === '1'
    || normalized === 'true'
    || normalized === 'yes'
    || normalized === 'on';
}

function getDateAggregationMode(name: string): DateAggregationMode {
  const value = process.env[name];
  if (typeof value !== 'string') return 'in_memory';

  const normalized = value.trim().toLowerCase();
  if (normalized === 'sql') return 'sql';
  if (normalized === 'inmemory' || normalized === 'in_memory' || normalized === 'in-memory') {
    return 'in_memory';
  }

  return 'in_memory';
}

function summarizeErrorForLog(error: unknown): string {
  if (error && typeof error === 'object' && 'cause' in error) {
    const cause = (error as { cause?: unknown }).cause;
    if (cause instanceof Error && cause.message) {
      return cause.message;
    }
    if (cause && typeof cause === 'object' && 'message' in cause && typeof (cause as { message?: unknown }).message === 'string') {
      return String((cause as { message: string }).message);
    }
  }

  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

function telemetryCounts({
  rowsScanned,
  rowsAfterFilter,
  uniqueRowLabels,
  uniqueColLabels,
  cellsEmitted,
}: {
  rowsScanned: number;
  rowsAfterFilter: number;
  uniqueRowLabels: number;
  uniqueColLabels: number;
  cellsEmitted: number;
}): PivotTelemetryCounts {
  return {
    rows_scanned: rowsScanned,
    rows_after_filter: rowsAfterFilter,
    unique_row_labels: uniqueRowLabels,
    unique_col_labels: uniqueColLabels,
    cells_emitted: cellsEmitted,
  };
}

/**
 * Chart Data Aggregation API
 * POST body:
 * - Standard charts: { tableId, groupByColumnId, aggregation, valueColumnIds?, valueColumnId?, dateGrouping? }
 * - Number cards: { tableId, aggregation, valueColumnIds?, valueColumnId? }
 * - Number cards (multi metric): { tableId, chartType: 'number', numberMetrics: [{ id, aggregation, valueColumnId? }] }
 * - Pivot charts: { tableId, chartType: 'pivot', pivotRowColumnId, pivotColumnColumnId?, aggregation, valueColumnIds?, valueColumnId?, pivotValueMetrics? }
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const { projectId } = await params;
    const user = await getCurrentUser(req);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const access = await resolveProjectAccessContext(projectId, user);
    if (!access) {
      return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
    }
    if (!access.canAccess) {
      return forbiddenResponse('Access denied');
    }

    const body = await req.json();
    const chartId = typeof body.chartId === 'string' ? body.chartId.trim() : '';
    const canReadCharts = access.isOwner
      || access.isSuperAdmin
      || hasTeamPermission(access.permissions, 'charts', 'read');

    const db = getDrizzleDB();
    let assignedChart:
      | { id: string; tableId: string | null; chartType: string; config: unknown; isActive: boolean | null }
      | null = null;

    if (!canReadCharts) {
      if (!chartId) {
        return forbiddenResponse('Missing permission: charts.read');
      }

      const [chart] = await db
        .select({
          id: charts.id,
          tableId: charts.tableId,
          chartType: charts.chartType,
          config: charts.config,
          isActive: charts.isActive,
        })
        .from(charts)
        .where(and(eq(charts.id, chartId), eq(charts.projectId, projectId)))
        .limit(1);

      if (!chart || !chart.isActive) {
        return forbiddenResponse('Chart not found');
      }

      const config = chart.config as Record<string, unknown> | null;
      const assignments = (config?.assignments ?? {}) as { teamIds?: unknown; memberIds?: unknown };
      const assignedTeamIds = Array.isArray(assignments.teamIds)
        ? assignments.teamIds.filter((id): id is string => typeof id === 'string')
        : [];
      const assignedMemberIds = Array.isArray(assignments.memberIds)
        ? assignments.memberIds.filter((id): id is string => typeof id === 'string')
        : [];

      const isAssignedToMember = assignedMemberIds.includes(user.id);
      const isAssignedToTeam = access.teamIds.some((teamId) => assignedTeamIds.includes(teamId));

      if (!isAssignedToMember && !isAssignedToTeam) {
        return forbiddenResponse('Chart not assigned to you');
      }

      assignedChart = chart;
    }

    const resolvedBody = assignedChart
      ? {
        ...body,
        tableId: assignedChart.tableId,
        chartType: assignedChart.chartType,
        groupByColumnId: (assignedChart.config as Record<string, unknown> | null)?.groupByColumnId,
        aggregation: (assignedChart.config as Record<string, unknown> | null)?.aggregation ?? 'count',
        valueColumnIds: (assignedChart.config as Record<string, unknown> | null)?.valueColumnIds,
        valueColumnId: (assignedChart.config as Record<string, unknown> | null)?.valueColumnId,
        dateGrouping: (assignedChart.config as Record<string, unknown> | null)?.dateGrouping,
        dateDisplayFormat: (assignedChart.config as Record<string, unknown> | null)?.dateDisplayFormat,
        pivotRowColumnId: (assignedChart.config as Record<string, unknown> | null)?.pivotRowColumnId,
        pivotColumnColumnId: (assignedChart.config as Record<string, unknown> | null)?.pivotColumnColumnId,
        pivotFilterColumnIds: (assignedChart.config as Record<string, unknown> | null)?.pivotFilterColumnIds,
        pivotValueMetrics: (assignedChart.config as Record<string, unknown> | null)?.pivotValueMetrics,
        numberMetrics: (assignedChart.config as Record<string, unknown> | null)?.numberMetrics,
      }
      : body;
    const {
      tableId,
      chartType,
      groupByColumnId,
      aggregation = 'count',
      valueColumnIds,
      valueColumnId,
      dateGrouping,
      dateDisplayFormat,
      pivotRowColumnId,
      pivotColumnColumnId,
      pivotFilterColumnIds,
      pivotFilterValues,
      pivotValueMetrics,
      numberMetrics,
      preview,
      previewRowLimit,
      columnsOnly,
    } = resolvedBody;

    const isPreviewRequest = preview === true;
    const isColumnsOnlyRequest = columnsOnly === true;
    const normalizedChartType = typeof chartType === 'string' ? chartType.toLowerCase() : '';
    const isCacheEligibleChartType = normalizedChartType === 'bar'
      || normalizedChartType === 'pie'
      || normalizedChartType === 'line'
      || normalizedChartType === 'number';
    const parsedPreviewRowLimit = typeof previewRowLimit === 'number'
      ? previewRowLimit
      : Number.parseInt(String(previewRowLimit ?? ''), 10);
    const effectivePreviewRowLimit = Number.isFinite(parsedPreviewRowLimit)
      ? Math.max(100, Math.min(10000, parsedPreviewRowLimit))
      : 2000;

    if (!tableId) {
      return NextResponse.json(
        { success: false, error: 'tableId is required' },
        { status: 400 }
      );
    }

    const hotTable = isTableHot(tableId);
    const shouldCacheDashboardResponse = isCacheEligibleChartType && !isPreviewRequest && !hotTable;
    const resolvedValueColumnIds = resolveValueColumnIds(valueColumnIds, valueColumnId);
    const normalizedAggregation = typeof aggregation === 'string'
      ? aggregation.trim().toLowerCase()
      : 'count';
    const normalizedRequestDateGrouping = normalizeDateGrouping(dateGrouping);
    const normalizedPivotFilterColumnIds = normalizeStringArray(pivotFilterColumnIds, true);
    const normalizedPivotFilterValues = normalizeStringArrayMap(pivotFilterValues);
    const shouldUseServerMemoization = !isPreviewRequest && !isColumnsOnlyRequest && !hotTable;
    const normalizedRequestForMemoization = shouldUseServerMemoization
      ? {
        tableId,
        chartType: normalizedChartType || null,
        groupByColumnId: normalizeOptionalString(groupByColumnId),
        aggregation: normalizedAggregation,
        valueColumnIds: Array.from(new Set(resolvedValueColumnIds)).sort(),
        dateGrouping: normalizedRequestDateGrouping,
        dateDisplayFormat: normalizeOptionalString(dateDisplayFormat),
        pivotRowColumnId: normalizeOptionalString(pivotRowColumnId),
        pivotColumnColumnId: normalizeOptionalString(pivotColumnColumnId),
        pivotFilterColumnIds: normalizedPivotFilterColumnIds,
        pivotFilterValues: normalizedPivotFilterValues,
        pivotValueMetrics: Array.isArray(pivotValueMetrics) ? pivotValueMetrics : [],
        numberMetrics: Array.isArray(numberMetrics) ? numberMetrics : [],
      }
      : null;
    const tableDataVersion = shouldUseServerMemoization
      ? await getTableDataVersion(tableId, db)
      : null;
    const resolvedMemoizationKey = tableDataVersion === null || !normalizedRequestForMemoization
      ? null
      : `chart:${projectId}:${tableId}:${tableDataVersion}:${buildChartMemoizationHash(normalizedRequestForMemoization)}`;
    const respondWithMemoizedSuccess = (payload: Record<string, unknown>): NextResponse => {
      if (resolvedMemoizationKey) {
        setChartResponseCache(resolvedMemoizationKey, payload);
      }

      return jsonWithOptionalCache(payload, shouldCacheDashboardResponse);
    };

    if (resolvedMemoizationKey) {
      const cachedPayload = getChartResponseCache(resolvedMemoizationKey);
      if (cachedPayload && typeof cachedPayload === 'object') {
        return jsonWithOptionalCache(cachedPayload, shouldCacheDashboardResponse);
      }
    }

    const columns = await db
      .select({
        id: tableColumns.id,
        columnName: tableColumns.columnName,
        displayName: tableColumns.displayName,
        dataType: tableColumns.dataType,
      })
      .from(tableColumns)
      .where(eq(tableColumns.tableId, tableId))
      .orderBy(asc(tableColumns.order), asc(tableColumns.createdAt));

    const columnMap = new Map<string, ColumnMeta>(columns.map((column) => [column.id, column]));

    const responseColumns = columns.map((column) => ({
      id: column.id,
      name: column.displayName || column.columnName,
      dataType: column.dataType,
    }));

    if (isColumnsOnlyRequest) {
      return NextResponse.json({
        success: true,
        columns: responseColumns,
      });
    }

    const sourceColumnIds = Array.from(new Set([
      ...resolvedValueColumnIds,
      ...collectRequestedMetricColumnIds(numberMetrics),
      ...collectRequestedMetricColumnIds(pivotValueMetrics),
      ...normalizeStringArray([
        groupByColumnId,
        pivotRowColumnId,
        pivotColumnColumnId,
      ]),
      ...normalizedPivotFilterColumnIds,
    ]));

    const sourceRowsSql = buildSourceRowsSql({
      tableId,
      isPreviewRequest,
      previewLimit: effectivePreviewRowLimit,
      neededColumnIds: sourceColumnIds,
    });

    const isPivotRequest = normalizedChartType === 'pivot' || Boolean(pivotRowColumnId) || Boolean(pivotColumnColumnId);
    if (isPivotRequest) {
      const pivotRowColumn = pivotRowColumnId ? (columnMap.get(pivotRowColumnId) ?? null) : null;
      if (pivotRowColumnId && !pivotRowColumn) {
        return NextResponse.json(
          { success: false, error: 'Pivot row column not found' },
          { status: 400 }
        );
      }

      const pivotColumnColumn = pivotColumnColumnId ? (columnMap.get(pivotColumnColumnId) ?? null) : null;
      if (pivotColumnColumnId && !pivotColumnColumn) {
        return NextResponse.json(
          { success: false, error: 'Pivot column dimension not found' },
          { status: 400 }
        );
      }

      // --- Build filter constraints & compute filterOptions ---
      const resolvedFilterColumnIds = normalizedPivotFilterColumnIds;
      const filterColumnsMap = new Map<string, ColumnMeta>();
      for (const fid of resolvedFilterColumnIds) {
        const fc = columnMap.get(fid);
        if (fc) filterColumnsMap.set(fid, fc);
      }

      const filterColumns: PivotFilterColumnRuntime[] = Array.from(filterColumnsMap.entries()).map(([columnId, column]) => ({
        columnId,
        columnName: column.columnName,
        columnDataType: column.dataType,
        uniqueValues: new Set<string>(),
      }));

      // Build selected-value constraints from pivotFilterValues
      const filterConstraints: PivotFilterConstraintRuntime[] = [];
      if (Object.keys(normalizedPivotFilterValues).length > 0) {
        for (const [fid, selected] of Object.entries(normalizedPivotFilterValues)) {
          const fc = filterColumnsMap.get(fid);
          if (fc && Array.isArray(selected) && selected.length > 0) {
            const allowedValueSet = new Set(selected.filter((value): value is string => typeof value === 'string'));
            if (allowedValueSet.size === 0) continue;
            filterConstraints.push({
              columnName: fc.columnName,
              columnId: fid,
              columnDataType: fc.dataType,
              allowedValueSet,
            });
          }
        }
      }

      const pivotMetrics = resolvePivotMetrics({
        pivotValueMetrics,
        fallbackAggregation: aggregation,
        fallbackValueColumnIds: resolvedValueColumnIds,
        columnMap,
      });
      const normalizedPivotDateGrouping = normalizeDateGrouping(dateGrouping);
      const pivotDateAggregationMode = getDateAggregationMode(PIVOT_DATE_GROUPING_MODE_FLAG);
      const enableInMemoryPivotDateFallback = pivotDateAggregationMode === 'sql'
        && isEnvFlagEnabled(ENABLE_IN_MEMORY_PIVOT_DATE_FALLBACK_FLAG);
      const sqlPivotDateGroupingShadowCompare = isEnvFlagEnabled(SQL_PIVOT_DATE_GROUPING_SHADOW_COMPARE_FLAG)
        && pivotDateAggregationMode === 'sql';
      const hasDatePivotDimension = Boolean(
        (pivotRowColumn && isDateType(pivotRowColumn.dataType))
        || (pivotColumnColumn && isDateType(pivotColumnColumn.dataType))
      );
      const dateDimensionsAreTyped = (!pivotRowColumn || isDateType(pivotRowColumn.dataType))
        && (!pivotColumnColumn || isDateType(pivotColumnColumn.dataType));
      const hasOnlySupportedAggregations = pivotMetrics.every(
        (metric) => metric.aggregation === 'count' || metric.aggregation === 'sum' || metric.aggregation === 'avg'
      );
      const hasFilterColumns = filterColumns.length > 0 || filterConstraints.length > 0;
      const canUseSqlPivotDateGrouping = Boolean(normalizedPivotDateGrouping)
        && pivotDateAggregationMode === 'sql'
        && hasDatePivotDimension
        && dateDimensionsAreTyped
        && hasOnlySupportedAggregations
        && !hasFilterColumns;
      let sqlPivotPayload: PivotPayload | null = null;

      if (pivotDateAggregationMode === 'sql' && normalizedPivotDateGrouping && !canUseSqlPivotDateGrouping && !enableInMemoryPivotDateFallback) {
        console.warn('[charts:data] Pivot request rejected because SQL pivot date grouping is unavailable and in-memory fallback is disabled', {
          tableId,
          rowColumnId: pivotRowColumn?.id ?? null,
          columnColumnId: pivotColumnColumn?.id ?? null,
          dateGrouping: normalizedPivotDateGrouping,
          preview: isPreviewRequest,
          pivotDateAggregationMode,
          enableInMemoryPivotDateFallback,
          hasDatePivotDimension,
          dateDimensionsAreTyped,
          hasOnlySupportedAggregations,
          hasFilterColumns,
        });

        return sqlOnlyUnavailableResponse(
          'SQL pivot date grouping is unavailable for this request and in-memory fallback is disabled'
        );
      }

      if (canUseSqlPivotDateGrouping && normalizedPivotDateGrouping) {
        try {
          const sqlPivotResult = await runPivotDateAggregationInSql({
            db,
            sourceRowsSql,
            pivotRowColumn,
            pivotColumnColumn,
            pivotMetrics,
            columnMap,
            dateGrouping: normalizedPivotDateGrouping,
            dateDisplayFormat,
          });
          sqlPivotPayload = sqlPivotResult.payload;

          console.info('[charts:data] Pivot SQL date aggregation summary', {
            tableId,
            chartType: 'pivot',
            preview: isPreviewRequest,
            rowColumnId: pivotRowColumn?.id ?? null,
            columnColumnId: pivotColumnColumn?.id ?? null,
            dateGrouping: normalizedPivotDateGrouping,
            shadowCompare: sqlPivotDateGroupingShadowCompare,
            counts: sqlPivotResult.counts,
          });

          if (!sqlPivotDateGroupingShadowCompare) {
            return respondWithMemoizedSuccess({
              success: true,
              ...sqlPivotPayload,
              columns: responseColumns,
            });
          }
        } catch (error) {
          if (!enableInMemoryPivotDateFallback && normalizedPivotDateGrouping) {
            console.warn('[charts:data] Pivot SQL date grouping failed and in-memory fallback is disabled', {
              tableId,
              rowColumnId: pivotRowColumn?.id ?? null,
              columnColumnId: pivotColumnColumn?.id ?? null,
              dateGrouping: normalizedPivotDateGrouping,
              preview: isPreviewRequest,
              reason: summarizeErrorForLog(error),
            });

            return sqlOnlyUnavailableResponse(
              'Pivot SQL date grouping failed while in-memory fallback is disabled'
            );
          }

          sqlPivotDateGroupingFallbackCount += 1;
          console.warn('[charts:data] Pivot SQL date grouping failed, using in-memory fallback', {
            tableId,
            rowColumnId: pivotRowColumn?.id ?? null,
            columnColumnId: pivotColumnColumn?.id ?? null,
            dateGrouping: normalizedPivotDateGrouping,
            preview: isPreviewRequest,
            fallbackCount: sqlPivotDateGroupingFallbackCount,
            reason: summarizeErrorForLog(error),
          });
        }
      }

      const hasMultiplePivotMetrics = pivotMetrics.length > 1;
      const pivotCellsByMetric = new Map<string, PivotMetricBuckets>();
      for (const metric of pivotMetrics) {
        pivotCellsByMetric.set(metric.key, new Map<string, Map<string, AggregateBucket>>());
      }
      const pivotValueColumnResolution = resolvePivotMetricValueColumns(pivotMetrics, columnMap);
      const pivotMetricRuntimes: PivotMetricRuntime[] = pivotMetrics.map((metric, metricIndex) => ({
        metric,
        buckets: pivotCellsByMetric.get(metric.key)!,
        valueColumns: pivotValueColumnResolution.metricValueColumns[metricIndex],
      }));
      const rowLabels = new Set<string>();
      const columnLabels = new Set<string>();
      const rowLabelSortKeys: LabelSortKeyMap = new Map();
      const columnLabelSortKeys: LabelSortKeyMap = new Map();
      const dateBucketCache: DateBucketCache = new Map();
      let detectedValuePattern: string | null = null;
      let rowsScanned = 0;
      let rowsAfterFilter = 0;

      const SUMMARY_ROW_LABEL = hasMultiplePivotMetrics
        ? 'Pivot Summary'
        : metricSummaryRowLabel(pivotMetrics[0]);

      const neededKeys = new Set<string>();
      const addNeededKeysForColumn = (column: ColumnMeta | null | undefined) => {
        if (!column) return;
        neededKeys.add(column.id);
      };

      addNeededKeysForColumn(pivotRowColumn);
      addNeededKeysForColumn(pivotColumnColumn);
      for (const filterColumn of filterColumns) {
        neededKeys.add(filterColumn.columnId);
      }
      for (const metricRuntime of pivotMetricRuntimes) {
        for (const valueColumn of metricRuntime.valueColumns) {
          addNeededKeysForColumn(valueColumn);
        }
      }

      await processRowsInBatches({
        db,
        tableId,
        neededColumnIds: Array.from(neededKeys),
        isPreviewRequest,
        previewLimit: effectivePreviewRowLimit,
        onRow: (row) => {
          rowsScanned += 1;
          const rowData = row.cells as Record<string, unknown>;
          const rowHasMeaningfulData = hasMeaningfulRowData(rowData);

          for (const filterColumn of filterColumns) {
            const raw = rowData[filterColumn.columnId];
            const extracted = extractCellValue(raw, filterColumn.columnDataType);
            const values = Array.isArray(extracted) ? extracted : [extracted];
            for (const value of values) {
              if (value && value !== EMPTY_LABEL) {
                filterColumn.uniqueValues.add(value);
              }
            }
          }

          // Apply page-level filters
          let passesFilters = true;
          for (const constraint of filterConstraints) {
            const raw = rowData[constraint.columnId];
            const extracted = extractCellValue(raw, constraint.columnDataType);
            const vals = Array.isArray(extracted) ? extracted : [extracted];
            const matches = vals.some((value) => constraint.allowedValueSet.has(value));
            if (!matches) {
              passesFilters = false;
              break;
            }
          }
          if (!passesFilters) return;
          rowsAfterFilter += 1;

          const rowKeys = pivotRowColumn
            ? extractDimensionKeys({
              rowData,
              column: pivotRowColumn,
              columnId: pivotRowColumnId!,
              dateGrouping,
              dateDisplayFormat,
              rowHasMeaningfulData,
              sortKeyMap: rowLabelSortKeys,
              dateBucketCache,
            })
            : [SUMMARY_ROW_LABEL];

          const columnKeys = pivotColumnColumn
            ? extractDimensionKeys({
              rowData,
              column: pivotColumnColumn,
              columnId: pivotColumnColumn.id,
              dateGrouping,
              dateDisplayFormat,
              rowHasMeaningfulData,
              sortKeyMap: columnLabelSortKeys,
              dateBucketCache,
            })
            : [PIVOT_DEFAULT_COLUMN];

          if (rowKeys.length === 0 || columnKeys.length === 0) return;

          const metricCountIncrements = new Array<number>(pivotMetricRuntimes.length).fill(0);
          const metricSumIncrements = new Array<number>(pivotMetricRuntimes.length).fill(0);
          const metricAvgCountIncrements = new Array<number>(pivotMetricRuntimes.length).fill(0);
          const rawValueCache = new Array<unknown>(pivotValueColumnResolution.uniqueValueColumns.length);
          const rawValueLoaded = new Array<boolean>(pivotValueColumnResolution.uniqueValueColumns.length).fill(false);
          const meaningfulValueCache = new Array<boolean>(pivotValueColumnResolution.uniqueValueColumns.length);
          const meaningfulValueLoaded = new Array<boolean>(pivotValueColumnResolution.uniqueValueColumns.length).fill(false);
          const numericValueCache = new Array<number | null>(pivotValueColumnResolution.uniqueValueColumns.length);
          const numericValueLoaded = new Array<boolean>(pivotValueColumnResolution.uniqueValueColumns.length).fill(false);
          const patternValueCache = new Array<string | null>(pivotValueColumnResolution.uniqueValueColumns.length);
          const patternValueLoaded = new Array<boolean>(pivotValueColumnResolution.uniqueValueColumns.length).fill(false);
          const readRawValue = (columnIndex: number): unknown => {
            if (!rawValueLoaded[columnIndex]) {
              const valueColumn = pivotValueColumnResolution.uniqueValueColumns[columnIndex];
              rawValueCache[columnIndex] = rowData[valueColumn.id];
              rawValueLoaded[columnIndex] = true;
            }
            return rawValueCache[columnIndex];
          };
          const readMeaningfulValue = (columnIndex: number): boolean => {
            if (!meaningfulValueLoaded[columnIndex]) {
              meaningfulValueCache[columnIndex] = hasMeaningfulCellData(readRawValue(columnIndex));
              meaningfulValueLoaded[columnIndex] = true;
            }
            return meaningfulValueCache[columnIndex];
          };
          const readNumericValue = (columnIndex: number): number | null => {
            if (!numericValueLoaded[columnIndex]) {
              numericValueCache[columnIndex] = extractNumericValue(readRawValue(columnIndex));
              numericValueLoaded[columnIndex] = true;
            }
            return numericValueCache[columnIndex];
          };
          const readPatternValue = (columnIndex: number): string | null => {
            if (!patternValueLoaded[columnIndex]) {
              patternValueCache[columnIndex] = extractNumberFormatPattern(readRawValue(columnIndex));
              patternValueLoaded[columnIndex] = true;
            }
            return patternValueCache[columnIndex];
          };

          for (let metricIndex = 0; metricIndex < pivotMetricRuntimes.length; metricIndex += 1) {
            const { metric } = pivotMetricRuntimes[metricIndex];
            const valueColumnIndexes = pivotValueColumnResolution.metricValueColumnIndexes[metricIndex];
            if (metric.aggregation === 'count') {
              if (valueColumnIndexes.length === 0) {
                metricCountIncrements[metricIndex] = 1;
              } else {
                let increment = 0;
                for (const valueColumnIndex of valueColumnIndexes) {
                  if (readMeaningfulValue(valueColumnIndex)) {
                    increment += 1;
                  }
                }
                metricCountIncrements[metricIndex] = increment;
              }
              continue;
            }

            let sumIncrement = 0;
            let avgCountIncrement = 0;
            for (const valueColumnIndex of valueColumnIndexes) {
              if (!detectedValuePattern) {
                detectedValuePattern = readPatternValue(valueColumnIndex);
              }
              const numericValue = readNumericValue(valueColumnIndex);
              if (numericValue !== null) {
                sumIncrement += numericValue;
                avgCountIncrement += 1;
              }
            }

            metricSumIncrements[metricIndex] = sumIncrement;
            if (metric.aggregation === 'avg') {
              metricAvgCountIncrements[metricIndex] = avgCountIncrement;
            }
          }

          for (const rowLabel of rowKeys) {
            rowLabels.add(rowLabel);

            for (const columnLabel of columnKeys) {
              columnLabels.add(columnLabel);

              for (let metricIndex = 0; metricIndex < pivotMetricRuntimes.length; metricIndex += 1) {
                const { metric, buckets } = pivotMetricRuntimes[metricIndex];
                const bucket = getOrCreatePivotBucket(buckets, rowLabel, columnLabel);
                const countIncrement = metric.aggregation === 'count'
                  ? metricCountIncrements[metricIndex]
                  : 1;
                bucket.count += countIncrement;

                if ((metric.aggregation === 'sum' || metric.aggregation === 'avg')) {
                  bucket.sum += metricSumIncrements[metricIndex];
                  if (metric.aggregation === 'avg') {
                    bucket.avgCount += metricAvgCountIncrements[metricIndex];
                  }
                }
              }
            }
          }
        },
      });

      const filterOptions: Record<string, string[]> = {};
      for (const filterColumn of filterColumns) {
        filterOptions[filterColumn.columnId] = Array.from(filterColumn.uniqueValues).sort();
      }

      const sortedRows = Array.from(rowLabels);
      const sortedBaseColumns = Array.from(columnLabels.size > 0 ? columnLabels : new Set([PIVOT_DEFAULT_COLUMN]));

      const rowValueTotals = new Map<string, number>();
      for (const metricRuntime of pivotMetricRuntimes) {
        forEachPivotBucket(metricRuntime.buckets, ({ rowLabel, bucket }) => {
          rowValueTotals.set(
            rowLabel,
            (rowValueTotals.get(rowLabel) || 0) + bucketValue(bucket, metricRuntime.metric.aggregation)
          );
        });
      }

      if (pivotRowColumn && isDateType(pivotRowColumn.dataType) && dateGrouping) {
        // Sort by chronological sort key, then by label for ties
        sortedRows.sort((a, b) => {
          const ka = rowLabelSortKeys.get(a) ?? a;
          const kb = rowLabelSortKeys.get(b) ?? b;
          return ka < kb ? -1 : ka > kb ? 1 : a.localeCompare(b);
        });
      } else if (pivotRowColumn && isDateType(pivotRowColumn.dataType)) {
        sortedRows.sort((a, b) => a.localeCompare(b));
      } else if (pivotRowColumn) {
        sortedRows.sort((a, b) => {
          const delta = (rowValueTotals.get(b) || 0) - (rowValueTotals.get(a) || 0);
          if (delta !== 0) return delta;
          return a.localeCompare(b);
        });
      }

      if (pivotColumnColumn && isDateType(pivotColumnColumn.dataType) && dateGrouping) {
        sortedBaseColumns.sort((a, b) => {
          const ka = columnLabelSortKeys.get(a) ?? a;
          const kb = columnLabelSortKeys.get(b) ?? b;
          return ka < kb ? -1 : ka > kb ? 1 : a.localeCompare(b);
        });
      } else if (pivotColumnColumn && isDateType(pivotColumnColumn.dataType)) {
        sortedBaseColumns.sort((a, b) => a.localeCompare(b));
      } else if (pivotColumnColumn) {
        sortedBaseColumns.sort((a, b) => a.localeCompare(b));
      }

      const pivotColumnDefinitions = buildPivotColumnDefinitions({
        baseColumns: sortedBaseColumns,
        metrics: pivotMetrics,
        hasColumnDimension: Boolean(pivotColumnColumn),
      });
      assertPivotMatrixCellLimit(sortedRows.length, pivotColumnDefinitions.length);

      const matrixValues: number[][] = [];
      const pivotFlatData: Array<{ rowLabel: string; columnLabel: string; value: number }> = [];

      for (const rowLabel of sortedRows) {
        const rowValues: number[] = [];

        for (const columnDefinition of pivotColumnDefinitions) {
          const metricBuckets = pivotCellsByMetric.get(columnDefinition.metric.key)!;
          const bucket = getPivotBucket(metricBuckets, rowLabel, columnDefinition.baseColumnLabel);
          const value = roundToTwo(bucketValue(bucket, columnDefinition.metric.aggregation));
          rowValues.push(value);
          pivotFlatData.push({ rowLabel, columnLabel: columnDefinition.outputColumnLabel, value });
        }

        matrixValues.push(rowValues);
      }

      const includesNumericMetric = pivotMetrics.some((metric) => metric.aggregation === 'sum' || metric.aggregation === 'avg');
      const inMemoryPivotPayload: PivotPayload = {
        data: pivotFlatData,
        pivot: {
          rows: sortedRows,
          columns: pivotColumnDefinitions.map((definition) => definition.outputColumnLabel),
          values: matrixValues,
          valuePattern: includesNumericMetric
            ? (detectedValuePattern || undefined)
            : undefined,
        },
        filterOptions: Object.keys(filterOptions).length > 0 ? filterOptions : undefined,
      };

      const inMemoryTelemetryCounts = telemetryCounts({
        rowsScanned,
        rowsAfterFilter,
        uniqueRowLabels: rowLabels.size,
        uniqueColLabels: columnLabels.size,
        cellsEmitted: pivotFlatData.length,
      });

      console.info('[charts:data] Pivot in-memory aggregation summary', {
        tableId,
        chartType: 'pivot',
        preview: isPreviewRequest,
        rowColumnId: pivotRowColumn?.id ?? null,
        columnColumnId: pivotColumnColumn?.id ?? null,
        dateGrouping: dateGrouping ?? null,
        sqlCandidateReady: Boolean(sqlPivotPayload),
        counts: inMemoryTelemetryCounts,
      });

      if (sqlPivotPayload && sqlPivotDateGroupingShadowCompare) {
        const parityCheck = comparePivotPayloadParity(inMemoryPivotPayload, sqlPivotPayload);
        if (parityCheck.mismatchCount > 0) {
          sqlPivotDateGroupingMismatchCount += parityCheck.mismatchCount;
          if (enableInMemoryPivotDateFallback) {
            sqlPivotDateGroupingFallbackCount += 1;
          }
          console.warn(`[charts:data] Pivot SQL date grouping parity mismatch, ${enableInMemoryPivotDateFallback ? 'using in-memory fallback' : 'returning SQL result'}`, {
            tableId,
            rowColumnId: pivotRowColumn?.id ?? null,
            columnColumnId: pivotColumnColumn?.id ?? null,
            dateGrouping: normalizedPivotDateGrouping,
            mismatchCount: parityCheck.mismatchCount,
            mismatchCountTotal: sqlPivotDateGroupingMismatchCount,
            fallbackEnabled: enableInMemoryPivotDateFallback,
            fallbackCount: sqlPivotDateGroupingFallbackCount,
            details: parityCheck.details,
          });

          if (enableInMemoryPivotDateFallback) {
            return respondWithMemoizedSuccess({
              success: true,
              ...inMemoryPivotPayload,
              columns: responseColumns,
            });
          }

          return respondWithMemoizedSuccess({
            success: true,
            ...sqlPivotPayload,
            columns: responseColumns,
          });
        }

        console.info('[charts:data] Pivot SQL date grouping parity match', {
          tableId,
          rowColumnId: pivotRowColumn?.id ?? null,
          columnColumnId: pivotColumnColumn?.id ?? null,
          dateGrouping: normalizedPivotDateGrouping,
          mismatchCountTotal: sqlPivotDateGroupingMismatchCount,
        });

        return respondWithMemoizedSuccess({
          success: true,
          ...sqlPivotPayload,
          columns: responseColumns,
        });
      }

      return respondWithMemoizedSuccess({
        success: true,
        ...inMemoryPivotPayload,
        columns: responseColumns,
      });
    }

    if (!groupByColumnId) {
      const parsedNumberMetrics = resolveNumberMetrics(numberMetrics);
      if (normalizedChartType === 'number' && parsedNumberMetrics.length > 0) {
        const metricData = await runNumberMetricsAggregationInSql({
          db,
          sourceRowsSql,
          metrics: parsedNumberMetrics,
          columnMap,
        });

        return respondWithMemoizedSuccess({
          success: true,
          data: metricData,
          columns: responseColumns,
        });
      }

      const aggregateResult = await runSingleAggregationInSql({
        db,
        sourceRowsSql,
        aggregation,
        valueColumnIds: resolvedValueColumnIds,
        columnMap,
      });

      return respondWithMemoizedSuccess({
        success: true,
        data: [{ name: 'Total', value: roundToTwo(aggregateResult.value) }],
        valuePattern: aggregateResult.valuePattern,
        columns: responseColumns,
      });
    }

    const groupByColumn = columnMap.get(groupByColumnId);
    if (!groupByColumn) {
      return NextResponse.json(
        { success: false, error: 'Group by column not found' },
        { status: 400 }
      );
    }

    if (dateGrouping) {
      const normalizedDateGrouping = normalizeDateGrouping(dateGrouping);
      const dateAggregationMode = getDateAggregationMode(DATE_GROUPING_MODE_FLAG);
      const enableInMemoryDateFallback = dateAggregationMode === 'sql'
        && isEnvFlagEnabled(ENABLE_IN_MEMORY_DATE_FALLBACK_FLAG);
      const sqlDateGroupingShadowCompare = isEnvFlagEnabled(SQL_DATE_GROUPING_SHADOW_COMPARE_FLAG)
        && dateAggregationMode === 'sql';
      const canUseSqlDateGrouping = Boolean(normalizedDateGrouping)
        && isDateType(groupByColumn.dataType)
        && dateAggregationMode === 'sql';

      if (dateAggregationMode === 'sql' && !canUseSqlDateGrouping && !enableInMemoryDateFallback) {
        console.warn('[charts:data] Date-grouped chart request rejected because SQL date grouping is unavailable and in-memory fallback is disabled', {
          tableId,
          groupByColumnId,
          dateGrouping: normalizedDateGrouping ?? dateGrouping,
          preview: isPreviewRequest,
          dateAggregationMode,
          enableInMemoryDateFallback,
          groupByColumnDataType: groupByColumn.dataType,
        });

        return sqlOnlyUnavailableResponse(
          'SQL date grouping is unavailable for this request and in-memory fallback is disabled'
        );
      }

      if (canUseSqlDateGrouping && normalizedDateGrouping) {
        let sqlDateResult: GroupedChartDataResult | null = null;

        try {
          sqlDateResult = await runDateGroupedAggregationInSql({
            db,
            sourceRowsSql,
            groupByColumn,
            aggregation,
            valueColumnIds: resolvedValueColumnIds,
            columnMap,
            dateGrouping: normalizedDateGrouping,
            dateDisplayFormat,
          });
        } catch (error) {
          if (!enableInMemoryDateFallback) {
            console.warn('[charts:data] SQL date grouping failed and in-memory fallback is disabled', {
              tableId,
              groupByColumnId,
              dateGrouping: normalizedDateGrouping,
              isPreviewRequest,
              reason: summarizeErrorForLog(error),
            });

            return sqlOnlyUnavailableResponse(
              'SQL date grouping failed while in-memory fallback is disabled'
            );
          }

          sqlDateGroupingFallbackCount += 1;
          console.warn('[charts:data] SQL date grouping failed, using in-memory fallback', {
            tableId,
            groupByColumnId,
            dateGrouping: normalizedDateGrouping,
            isPreviewRequest,
            fallbackCount: sqlDateGroupingFallbackCount,
            reason: summarizeErrorForLog(error),
          });
        }

        if (sqlDateResult) {
          if (sqlDateGroupingShadowCompare) {
            const inMemoryDateResult = await runDateGroupedAggregationInMemory({
              db,
              tableId,
              groupByColumn,
              groupByColumnId,
              aggregation,
              resolvedValueColumnIds,
              dateGrouping,
              dateDisplayFormat,
              isPreviewRequest,
              previewLimit: effectivePreviewRowLimit,
            });

            const parityCheck = compareGroupedSeriesParity(
              inMemoryDateResult.data,
              sqlDateResult.data
            );

            if (parityCheck.mismatchCount > 0) {
              sqlDateGroupingMismatchCount += parityCheck.mismatchCount;
              if (enableInMemoryDateFallback) {
                sqlDateGroupingFallbackCount += 1;
              }

              console.warn(`[charts:data] SQL date grouping parity mismatch, ${enableInMemoryDateFallback ? 'using in-memory fallback' : 'returning SQL result'}`, {
                tableId,
                groupByColumnId,
                dateGrouping: normalizedDateGrouping,
                mismatchCount: parityCheck.mismatchCount,
                mismatchCountTotal: sqlDateGroupingMismatchCount,
                fallbackEnabled: enableInMemoryDateFallback,
                fallbackCount: sqlDateGroupingFallbackCount,
                details: parityCheck.details,
              });

              if (enableInMemoryDateFallback) {
                return respondWithMemoizedSuccess({
                  success: true,
                  data: inMemoryDateResult.data,
                  valuePattern: inMemoryDateResult.valuePattern,
                  columns: responseColumns,
                });
              }
            }
          }

          return respondWithMemoizedSuccess({
            success: true,
            data: sqlDateResult.data,
            valuePattern: sqlDateResult.valuePattern,
            columns: responseColumns,
          });
        }
      }

      const inMemoryDateResult = await runDateGroupedAggregationInMemory({
        db,
        tableId,
        groupByColumn,
        groupByColumnId,
        aggregation,
        resolvedValueColumnIds,
        dateGrouping,
        dateDisplayFormat,
        isPreviewRequest,
        previewLimit: effectivePreviewRowLimit,
      });

      return respondWithMemoizedSuccess({
        success: true,
        data: inMemoryDateResult.data,
        valuePattern: inMemoryDateResult.valuePattern,
        columns: responseColumns,
      });
    }

    const groupedResult = await runGroupedAggregationInSql({
      db,
      sourceRowsSql,
      groupByColumn,
      aggregation,
      valueColumnIds: resolvedValueColumnIds,
      columnMap,
    });

    return respondWithMemoizedSuccess({
      success: true,
      data: groupedResult.data,
      valuePattern: groupedResult.valuePattern,
      columns: responseColumns,
    });
  } catch (error) {
    console.error('Failed to aggregate chart data:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to aggregate chart data' },
      { status: 500 }
    );
  }
}

function buildSourceRowsSql({
  tableId,
  isPreviewRequest,
  previewLimit,
  neededColumnIds,
}: {
  tableId: string;
  isPreviewRequest: boolean;
  previewLimit: number;
  neededColumnIds: string[];
}): SQL {
  const selectedRowsSql = isPreviewRequest
    ? sql`
      SELECT
        ${tableRows.id} AS id,
        ${tableRows.createdAt} AS created_at,
        ${tableRows.defaultStyleId} AS default_style_id,
        ${tableRows.hasMeaningfulData} AS has_meaningful_data
      FROM ${tableRows}
      WHERE ${tableRows.tableId} = ${tableId}
      ORDER BY ${tableRows.createdAt} DESC, ${tableRows.id} DESC
      LIMIT ${previewLimit}
    `
    : sql`
      SELECT
        ${tableRows.id} AS id,
        ${tableRows.createdAt} AS created_at,
        ${tableRows.defaultStyleId} AS default_style_id,
        ${tableRows.hasMeaningfulData} AS has_meaningful_data
      FROM ${tableRows}
      WHERE ${tableRows.tableId} = ${tableId}
    `;

  return buildSparseSourceRowsSql({
    tableId,
    selectedRowsSql,
    neededColumnIds,
    orderBy: isPreviewRequest ? 'desc' : null,
  });
}

function toDbRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) {
    return result as T[];
  }
  if (result && typeof result === 'object' && 'rows' in result) {
    const rows = (result as { rows?: unknown }).rows;
    if (Array.isArray(rows)) {
      return rows as T[];
    }
  }
  return [];
}

function normalizeUniqueColumnIds(columnIds: string[]): string[] {
  return Array.from(new Set(
    columnIds.filter((columnId): columnId is string => typeof columnId === 'string' && columnId.length > 0)
  ));
}

function buildChartCellProjectionSql(resolvedPatternExpr: SQL): SQL {
  return sql`
    jsonb_strip_nulls(jsonb_build_object(
      'textValue', ${sheetCells.textValue},
      'numberValue', ${sheetCells.numberValue},
      'dateValue', ${sheetCells.dateValue},
      'boolValue', ${sheetCells.boolValue},
      'formatPattern', NULLIF(${resolvedPatternExpr}, '')
    ))
  `;
}

function buildSparseSourceRowsSql({
  tableId,
  selectedRowsSql,
  neededColumnIds,
  orderBy,
}: {
  tableId: string;
  selectedRowsSql: SQL;
  neededColumnIds: string[];
  orderBy: 'asc' | 'desc' | null;
}): SQL {
  const resolvedNeededColumnIds = normalizeUniqueColumnIds(neededColumnIds);
  const cteClauses: SQL[] = [sql`source_row_shells AS (${selectedRowsSql})`];

  if (resolvedNeededColumnIds.length > 0) {
    const filteredCellPredicate = and(
      eq(sheetCells.tableId, tableId),
      inArray(sheetCells.columnId, resolvedNeededColumnIds),
    );
    const resolvedPatternExpr = sql`
      COALESCE(
        NULLIF(${sheetCells.formatPattern}, ''),
        NULLIF(${aliasedColumn(EXPLICIT_CELL_STYLE_ALIAS, 'num_fmt_pattern')}, ''),
        NULLIF(${aliasedColumn(ROW_DEFAULT_STYLE_ALIAS, 'num_fmt_pattern')}, ''),
        NULLIF(${aliasedColumn(COLUMN_DEFAULT_STYLE_ALIAS, 'num_fmt_pattern')}, ''),
        NULLIF(${aliasedColumn(TABLE_DEFAULT_STYLE_ALIAS, 'num_fmt_pattern')}, '')
      )
    `;

    cteClauses.push(sql`
      extracted_cells AS (
        SELECT
          ${sheetCells.rowId} AS row_id,
          ${sheetCells.columnId}::text AS column_id,
          ${buildChartCellProjectionSql(resolvedPatternExpr)} AS cell
        FROM ${sheetCells}
        INNER JOIN ${tableColumns} ON ${sheetCells.columnId} = ${tableColumns.id}
        INNER JOIN source_row_shells ON source_row_shells.id = ${sheetCells.rowId}
        INNER JOIN ${tables} ON ${sheetCells.tableId} = ${tables.id}
        LEFT JOIN ${sheetStyles} AS ${sql.identifier(EXPLICIT_CELL_STYLE_ALIAS)}
          ON ${sheetCells.styleId} = ${aliasedColumn(EXPLICIT_CELL_STYLE_ALIAS, 'id')}
        LEFT JOIN ${sheetStyles} AS ${sql.identifier(ROW_DEFAULT_STYLE_ALIAS)}
          ON source_row_shells.default_style_id = ${aliasedColumn(ROW_DEFAULT_STYLE_ALIAS, 'id')}
        LEFT JOIN ${sheetStyles} AS ${sql.identifier(COLUMN_DEFAULT_STYLE_ALIAS)}
          ON ${tableColumns.defaultStyleId} = ${aliasedColumn(COLUMN_DEFAULT_STYLE_ALIAS, 'id')}
        LEFT JOIN ${sheetStyles} AS ${sql.identifier(TABLE_DEFAULT_STYLE_ALIAS)}
          ON ${tables.defaultStyleId} = ${aliasedColumn(TABLE_DEFAULT_STYLE_ALIAS, 'id')}
        WHERE ${filteredCellPredicate}
      )
    `);
    cteClauses.push(sql`
      row_cells AS (
        SELECT extracted_cells.row_id, jsonb_object_agg(extracted_cells.column_id, extracted_cells.cell) AS cells
        FROM extracted_cells
        GROUP BY extracted_cells.row_id
      )
    `);
  }

  const orderClause = orderBy === 'desc'
    ? sql`ORDER BY source_row_shells.created_at DESC, source_row_shells.id DESC`
    : orderBy === 'asc'
      ? sql`ORDER BY source_row_shells.created_at ASC, source_row_shells.id ASC`
      : sql``;

  return sql`
    WITH ${sql.join(cteClauses, sql`, `)}
    SELECT
      source_row_shells.id AS id,
      ${resolvedNeededColumnIds.length > 0
        ? sql`COALESCE(row_cells.cells, '{}'::jsonb)`
        : sql`'{}'::jsonb`} AS cells,
      source_row_shells.created_at,
      COALESCE(source_row_shells.has_meaningful_data, FALSE) AS has_meaningful_data
    FROM source_row_shells
    ${resolvedNeededColumnIds.length > 0
      ? sql`LEFT JOIN row_cells ON row_cells.row_id = source_row_shells.id`
      : sql``}
    ${orderClause}
  `;
}

/**
 * Fetches rows from table_rows in batches, calling onRow for each one.
 * Only the requested normalized sparse-cell projections are shipped, which
 * greatly reduces the DB→Node payload for wide tables.
 *
 * Preview mode fetches a single limited batch (same behaviour as before).
 * Normal mode pages through all rows with stable keyset pagination.
 */
async function processRowsInBatches({
  db,
  tableId,
  neededColumnIds,
  isPreviewRequest,
  previewLimit,
  onRow,
  batchSize = 2000,
}: {
  db: ReturnType<typeof getDrizzleDB>;
  tableId: string;
  neededColumnIds: string[];
  isPreviewRequest: boolean;
  previewLimit: number;
  onRow: (row: { cells: Record<string, ChartCellProjection> }) => void | Promise<void>;
  batchSize?: number;
}): Promise<void> {
  type BatchedRow = {
    id?: string;
    cells?: Record<string, ChartCellProjection>;
    created_at?: Date | string;
    has_meaningful_data?: boolean;
  };
  const resolvedNeededColumnIds = normalizeUniqueColumnIds(neededColumnIds);
  const resolvedBatchSize = Math.max(1, Math.floor(batchSize));

  const unwrapBatch = async (
    rawRows: BatchedRow[]
  ) => {
    for (const row of rawRows) {
      const result = onRow({
        cells: (row.cells ?? {}) as Record<string, ChartCellProjection>,
      });
      if (result && typeof result === 'object' && 'then' in result && typeof result.then === 'function') {
        await result;
      }
    }
  };

  // ── Preview: single capped fetch, newest rows first (matches original behaviour)
  if (isPreviewRequest) {
    const previewRowsSql = sql`
      SELECT
        ${tableRows.id} AS id,
        ${tableRows.createdAt} AS created_at,
        ${tableRows.defaultStyleId} AS default_style_id,
        ${tableRows.hasMeaningfulData} AS has_meaningful_data
      FROM ${tableRows}
      WHERE ${tableRows.tableId} = ${tableId}
      ORDER BY ${tableRows.createdAt} DESC, ${tableRows.id} DESC
      LIMIT ${previewLimit}
    `;
    const batch: BatchedRow[] = toDbRows<BatchedRow>(
      await db.execute(buildSparseSourceRowsSql({
        tableId,
        selectedRowsSql: previewRowsSql,
        neededColumnIds: resolvedNeededColumnIds,
        orderBy: 'desc',
      }))
    );
    await unwrapBatch(batch);
    return;
  }

  // ── Normal: paginate through all rows with stable keyset pagination
  let cursorCreatedAt: Date | string | null = null;
  let cursorId: string | null = null;
  for (;;) {
    const selectedRowsSql = cursorCreatedAt === null || cursorId === null
      ? sql`
        SELECT
          ${tableRows.id} AS id,
          ${tableRows.createdAt} AS created_at,
          ${tableRows.defaultStyleId} AS default_style_id,
          ${tableRows.hasMeaningfulData} AS has_meaningful_data
        FROM ${tableRows}
        WHERE ${tableRows.tableId} = ${tableId}
        ORDER BY ${tableRows.createdAt} ASC, ${tableRows.id} ASC
        LIMIT ${resolvedBatchSize}
      `
      : sql`
        SELECT
          ${tableRows.id} AS id,
          ${tableRows.createdAt} AS created_at,
          ${tableRows.defaultStyleId} AS default_style_id,
          ${tableRows.hasMeaningfulData} AS has_meaningful_data
        FROM ${tableRows}
        WHERE ${tableRows.tableId} = ${tableId}
          AND (
            ${tableRows.createdAt} > ${cursorCreatedAt}
            OR (${tableRows.createdAt} = ${cursorCreatedAt} AND ${tableRows.id} > ${cursorId})
          )
        ORDER BY ${tableRows.createdAt} ASC, ${tableRows.id} ASC
        LIMIT ${resolvedBatchSize}
      `;
    const batch: BatchedRow[] = cursorCreatedAt === null || cursorId === null
      ? toDbRows<BatchedRow>(
        await db.execute(buildSparseSourceRowsSql({
          tableId,
          selectedRowsSql,
          neededColumnIds: resolvedNeededColumnIds,
          orderBy: 'asc',
        }))
      )
      : toDbRows<BatchedRow>(
        await db.execute(buildSparseSourceRowsSql({
          tableId,
          selectedRowsSql,
          neededColumnIds: resolvedNeededColumnIds,
          orderBy: 'asc',
        }))
      );

    if (batch.length === 0) break;
    await unwrapBatch(batch);
    if (batch.length < resolvedBatchSize) break;

    const lastRow: BatchedRow | undefined = batch[batch.length - 1];
    cursorCreatedAt = lastRow?.created_at ?? null;
    cursorId = lastRow?.id ?? null;
    if (cursorCreatedAt === null || cursorId === null) break;
  }
}

function resolveValueColumns(
  valueColumnIds: string[],
  columnMap: Map<string, ColumnMeta>
): ColumnMeta[] {
  return valueColumnIds
    .map((id) => columnMap.get(id))
    .filter((column): column is ColumnMeta => Boolean(column));
}

function resolvePivotMetricValueColumns(
  pivotMetrics: PivotMetricDefinition[],
  columnMap: Map<string, ColumnMeta>
): {
  metricValueColumns: ColumnMeta[][];
  metricValueColumnIndexes: number[][];
  uniqueValueColumns: ColumnMeta[];
} {
  const metricValueColumns = pivotMetrics.map((metric) => resolveValueColumns(metric.valueColumnIds, columnMap));
  const uniqueValueColumnsById = new Map<string, ColumnMeta>();

  for (const valueColumns of metricValueColumns) {
    for (const valueColumn of valueColumns) {
      if (!uniqueValueColumnsById.has(valueColumn.id)) {
        uniqueValueColumnsById.set(valueColumn.id, valueColumn);
      }
    }
  }

  const uniqueValueColumns = Array.from(uniqueValueColumnsById.values());
  const valueColumnIndexById = new Map(uniqueValueColumns.map((column, index) => [column.id, index]));
  const metricValueColumnIndexes = metricValueColumns.map((valueColumns) => (
    valueColumns
      .map((column) => valueColumnIndexById.get(column.id))
      .filter((index): index is number => index !== undefined)
  ));

  return {
    metricValueColumns,
    metricValueColumnIndexes,
    uniqueValueColumns,
  };
}

interface PivotPreparedValueColumnInfo {
  textAlias: string;
  numericAlias: string;
  patternAlias: string;
}

function buildPivotPreparedValueColumns(
  uniqueValueColumns: ColumnMeta[]
): {
  extractedSelectTerms: SQL[];
  preparedSelectTerms: SQL[];
  valueInfoByColumnId: Map<string, PivotPreparedValueColumnInfo>;
} {
  const extractedSelectTerms: SQL[] = [];
  const preparedSelectTerms: SQL[] = [];
  const valueInfoByColumnId = new Map<string, PivotPreparedValueColumnInfo>();

  uniqueValueColumns.forEach((column, index) => {
    const textAlias = `pivot_value_text_${index}`;
    const numericAlias = `pivot_value_num_${index}`;
    const patternAlias = `pivot_value_pattern_${index}`;

    extractedSelectTerms.push(sql`${sourceCellTextExpr(column)} AS ${sql.identifier(textAlias)}`);
    extractedSelectTerms.push(sql`${sourceCellPatternExpr(column)} AS ${sql.identifier(patternAlias)}`);
    preparedSelectTerms.push(sql`${sql.identifier(textAlias)} AS ${sql.identifier(textAlias)}`);
    preparedSelectTerms.push(sql`${safeNumericExpr(sql.identifier(textAlias))} AS ${sql.identifier(numericAlias)}`);
    preparedSelectTerms.push(sql`${sql.identifier(patternAlias)} AS ${sql.identifier(patternAlias)}`);

    valueInfoByColumnId.set(column.id, {
      textAlias,
      numericAlias,
      patternAlias,
    });
  });

  return {
    extractedSelectTerms,
    preparedSelectTerms,
    valueInfoByColumnId,
  };
}

function sourceCellTextExpr(column: ColumnMeta): SQL {
  return sql`
    COALESCE(
      NULLIF(jsonb_extract_path_text(source_rows.cells, ${column.id}, 'textValue'), ''),
      NULLIF(jsonb_extract_path_text(source_rows.cells, ${column.id}, 'numberValue'), ''),
      NULLIF(jsonb_extract_path_text(source_rows.cells, ${column.id}, 'dateValue'), ''),
      NULLIF(jsonb_extract_path_text(source_rows.cells, ${column.id}, 'boolValue'), ''),
      CASE
        WHEN jsonb_typeof(source_rows.cells -> ${column.id} -> 'rawValue') IN ('string', 'number', 'boolean')
          THEN NULLIF(source_rows.cells -> ${column.id} ->> 'rawValue', '')
        ELSE NULL
      END
    )
  `;
}

function sourceCellPatternExpr(column: ColumnMeta): SQL {
  return sql`NULLIF(jsonb_extract_path_text(source_rows.cells, ${column.id}, 'formatPattern'), '')`;
}

function coalesceSqlTerms(terms: SQL[]): SQL {
  if (terms.length === 0) return sql`NULL`;
  if (terms.length === 1) return terms[0];
  return sql`COALESCE(${sql.join(terms, sql`, `)})`;
}

function normalizeNumericPatternCandidate(pattern: unknown): string | undefined {
  if (typeof pattern !== 'string') return undefined;
  const trimmed = pattern.trim();
  if (!trimmed) return undefined;
  if (isDateFormatPattern(trimmed)) return undefined;
  if (!/[#0]/.test(trimmed)) return undefined;
  return trimmed;
}

function sourceRowHasMeaningfulDataExpr(): SQL {
  return sql`COALESCE(source_rows.has_meaningful_data, FALSE)`;
}

function safeNumericExpr(valueExpr: SQL | SQLWrapper): SQL {
  return sql`
    CASE
      WHEN ${valueExpr} ~ ${SAFE_NUMERIC_REGEX}
        THEN (${valueExpr})::numeric
      ELSE NULL
    END
  `;
}

function sourceCellHasDatePatternExpr(patternExpr: SQL | SQLWrapper): SQL {
  return sql`
    ${patternExpr} IS NOT NULL
    AND REPLACE(UPPER(${patternExpr}), 'AM/PM', '') !~ '[\\$%#]'
    AND UPPER(${patternExpr}) ~ ${SAFE_DATE_FORMAT_PATTERN_REGEX}
  `;
}

function sumSqlTerms(terms: SQL[]): SQL {
  if (terms.length === 0) return sql`0`;
  if (terms.length === 1) return terms[0];
  return sql.join(terms, sql` + `);
}

function buildNumericProjection(numericExprs: SQL[]): {
  numericSelectExpr: SQL;
  rowSumExpr: SQL;
  rowCountExpr: SQL;
} {
  const aliased = numericExprs.map((expr, index) => ({
    expr,
    alias: `num_${index}`,
  }));

  return {
    numericSelectExpr: sql.join(
      aliased.map(({ expr, alias }) => sql`${expr} AS ${sql.identifier(alias)}`),
      sql`, `
    ),
    rowSumExpr: sumSqlTerms(
      aliased.map(({ alias }) => sql`COALESCE(${sql.identifier(alias)}, 0)`)
    ),
    rowCountExpr: sumSqlTerms(
      aliased.map(({ alias }) => sql`CASE WHEN ${sql.identifier(alias)} IS NULL THEN 0 ELSE 1 END`)
    ),
  };
}

async function runSingleAggregationInSql({
  db,
  sourceRowsSql,
  aggregation,
  valueColumnIds,
  columnMap,
}: {
  db: ReturnType<typeof getDrizzleDB>;
  sourceRowsSql: SQL;
  aggregation: unknown;
  valueColumnIds: string[];
  columnMap: Map<string, ColumnMeta>;
}): Promise<{ value: number; valuePattern?: string }> {
  const valueColumns = resolveValueColumns(valueColumnIds, columnMap);
  const valueExprs = valueColumns.map((column) => sourceCellTextExpr(column));
  const resolvedAggregation = aggregation === 'sum'
    || aggregation === 'avg'
    || aggregation === 'countDistinct'
    || aggregation === 'count'
    ? aggregation
    : 'count';
  const shouldIncludeValuePattern = resolvedAggregation === 'sum' || resolvedAggregation === 'avg';

  let query: SQL;

  if (resolvedAggregation === 'count') {
    if (valueExprs.length > 0) {
      const perRowCountExpr = sumSqlTerms(valueExprs.map((expr) => sql`CASE WHEN ${expr} IS NOT NULL THEN 1 ELSE 0 END`));
      query = sql`
        WITH source_rows AS (${sourceRowsSql})
        SELECT COALESCE(SUM(${perRowCountExpr}), 0)::numeric AS value
        FROM source_rows
      `;
    } else {
      const rowHasDataExpr = sourceRowHasMeaningfulDataExpr();
      query = sql`
        WITH source_rows AS (${sourceRowsSql})
        SELECT COALESCE(SUM(CASE WHEN ${rowHasDataExpr} THEN 1 ELSE 0 END), 0)::numeric AS value
        FROM source_rows
      `;
    }
  } else if (resolvedAggregation === 'countDistinct') {
    if (valueExprs.length === 0) {
      return { value: 0 };
    }
    const valueSelects = valueExprs.map((expr) => sql`
      SELECT LOWER(TRIM(${expr})) AS value
      FROM source_rows
    `);
    const unionedValues = sql.join(valueSelects, sql` UNION ALL `);
    query = sql`
      WITH source_rows AS (${sourceRowsSql}),
      metric_values AS (${unionedValues})
      SELECT COALESCE(COUNT(DISTINCT value), 0)::numeric AS value
      FROM metric_values
      WHERE value IS NOT NULL
        AND value <> ''
        AND value <> ${EMPTY_LABEL.toLowerCase()}
    `;
  } else {
    const numericExprs = valueExprs.map((expr) => safeNumericExpr(expr));
    if (numericExprs.length === 0) {
      return { value: 0 };
    }
    const patternExpr = shouldIncludeValuePattern
      ? coalesceSqlTerms(valueColumns.map((column) => sourceCellPatternExpr(column)))
      : sql`NULL`;
    const projection = buildNumericProjection(numericExprs);
    const rowSumExpr = projection.rowSumExpr;
    const rowCountExpr = projection.rowCountExpr;

    if (resolvedAggregation === 'avg') {
      query = sql`
        WITH source_rows AS (${sourceRowsSql}),
        prepared_numeric AS (
          SELECT ${projection.numericSelectExpr}, ${patternExpr} AS value_pattern
          FROM source_rows
        )
        SELECT CASE
          WHEN SUM(${rowCountExpr}) > 0
            THEN (SUM(${rowSumExpr}) / SUM(${rowCountExpr}))
          ELSE 0
        END::numeric AS value,
        MIN(value_pattern) AS value_pattern
        FROM prepared_numeric
      `;
    } else {
      query = sql`
        WITH source_rows AS (${sourceRowsSql}),
        prepared_numeric AS (
          SELECT ${projection.numericSelectExpr}, ${patternExpr} AS value_pattern
          FROM source_rows
        )
        SELECT COALESCE(SUM(${rowSumExpr}), 0)::numeric AS value,
        MIN(value_pattern) AS value_pattern
        FROM prepared_numeric
      `;
    }
  }

  const rows = toDbRows<{ value?: number | string | null; value_pattern?: string | null }>(await db.execute(query));
  const value = Number(rows[0]?.value ?? 0);
  const valuePattern = normalizeNumericPatternCandidate(rows[0]?.value_pattern);

  return {
    value,
    ...(valuePattern ? { valuePattern } : {}),
  };
}

async function runNumberMetricsAggregationInSql({
  db,
  sourceRowsSql,
  metrics,
  columnMap,
}: {
  db: ReturnType<typeof getDrizzleDB>;
  sourceRowsSql: SQL;
  metrics: NumberMetricDefinition[];
  columnMap: Map<string, ColumnMeta>;
}): Promise<Array<{ name: string; value: number; valuePattern?: string }>> {
  if (metrics.length === 0) {
    return [];
  }

  const cteClauses: SQL[] = [sql`source_rows AS (${sourceRowsSql})`];
  const summaryColumns: SQL[] = [];
  const resultSelects: SQL[] = [];

  metrics.forEach((metric, metricIndex) => {
    const valueAlias = `metric_${metricIndex}_value`;
    const patternAlias = `metric_${metricIndex}_pattern`;
    const valueColumns = resolveValueColumns(metric.valueColumnIds, columnMap);
    const valueExprs = valueColumns.map((column) => sourceCellTextExpr(column));

    if (metric.aggregation === 'count') {
      if (valueExprs.length > 0) {
        const perRowCountExpr = sumSqlTerms(valueExprs.map((expr) => sql`CASE WHEN ${expr} IS NOT NULL THEN 1 ELSE 0 END`));
        summaryColumns.push(sql`COALESCE(SUM(${perRowCountExpr}), 0)::numeric AS ${sql.identifier(valueAlias)}`);
      } else {
        const rowHasDataExpr = sourceRowHasMeaningfulDataExpr();
        summaryColumns.push(sql`COALESCE(SUM(CASE WHEN ${rowHasDataExpr} THEN 1 ELSE 0 END), 0)::numeric AS ${sql.identifier(valueAlias)}`);
      }
      summaryColumns.push(sql`NULL::text AS ${sql.identifier(patternAlias)}`);
      resultSelects.push(sql`
        SELECT
          ${metric.id}::text AS metric_id,
          ${sql.identifier(valueAlias)} AS value,
          ${sql.identifier(patternAlias)} AS value_pattern
        FROM summary
      `);
      return;
    }

    if (metric.aggregation === 'countDistinct') {
      const distinctCteAlias = `metric_${metricIndex}_distinct`;
      if (valueExprs.length === 0) {
        cteClauses.push(sql`
          ${sql.identifier(distinctCteAlias)} AS (
            SELECT
              0::numeric AS ${sql.identifier(valueAlias)},
              NULL::text AS ${sql.identifier(patternAlias)}
          )
        `);
      } else {
        const valueSelects = valueExprs.map((expr) => sql`
          SELECT LOWER(TRIM(${expr})) AS value
          FROM source_rows
        `);
        const unionedValues = sql.join(valueSelects, sql` UNION ALL `);

        cteClauses.push(sql`
          ${sql.identifier(distinctCteAlias)} AS (
            SELECT
              COALESCE(COUNT(DISTINCT metric_values.value), 0)::numeric AS ${sql.identifier(valueAlias)},
              NULL::text AS ${sql.identifier(patternAlias)}
            FROM (${unionedValues}) AS metric_values(value)
            WHERE metric_values.value IS NOT NULL
              AND metric_values.value <> ''
              AND metric_values.value <> ${EMPTY_LABEL.toLowerCase()}
          )
        `);
      }
      resultSelects.push(sql`
        SELECT
          ${metric.id}::text AS metric_id,
          ${sql.identifier(valueAlias)} AS value,
          ${sql.identifier(patternAlias)} AS value_pattern
        FROM ${sql.identifier(distinctCteAlias)}
      `);
      return;
    }

    const numericExprs = valueExprs.map((expr) => safeNumericExpr(expr));
    if (numericExprs.length === 0) {
      summaryColumns.push(sql`0::numeric AS ${sql.identifier(valueAlias)}`);
      summaryColumns.push(sql`NULL::text AS ${sql.identifier(patternAlias)}`);
      resultSelects.push(sql`
        SELECT
          ${metric.id}::text AS metric_id,
          ${sql.identifier(valueAlias)} AS value,
          ${sql.identifier(patternAlias)} AS value_pattern
        FROM summary
      `);
      return;
    }

    const rowSumExpr = sumSqlTerms(numericExprs.map((expr) => sql`COALESCE(${expr}, 0)`));
    const rowCountExpr = sumSqlTerms(numericExprs.map((expr) => sql`CASE WHEN ${expr} IS NULL THEN 0 ELSE 1 END`));
    const patternExpr = coalesceSqlTerms(valueColumns.map((column) => sourceCellPatternExpr(column)));

    if (metric.aggregation === 'avg') {
      summaryColumns.push(sql`
        CASE
          WHEN SUM(${rowCountExpr}) > 0 THEN SUM(${rowSumExpr}) / SUM(${rowCountExpr})
          ELSE 0
        END::numeric AS ${sql.identifier(valueAlias)}
      `);
      summaryColumns.push(sql`MIN(${patternExpr}) AS ${sql.identifier(patternAlias)}`);
      resultSelects.push(sql`
        SELECT
          ${metric.id}::text AS metric_id,
          ${sql.identifier(valueAlias)} AS value,
          ${sql.identifier(patternAlias)} AS value_pattern
        FROM summary
      `);
      return;
    }

    summaryColumns.push(sql`COALESCE(SUM(${rowSumExpr}), 0)::numeric AS ${sql.identifier(valueAlias)}`);
    summaryColumns.push(sql`MIN(${patternExpr}) AS ${sql.identifier(patternAlias)}`);
    resultSelects.push(sql`
      SELECT
        ${metric.id}::text AS metric_id,
        ${sql.identifier(valueAlias)} AS value,
        ${sql.identifier(patternAlias)} AS value_pattern
      FROM summary
    `);
  });

  if (summaryColumns.length > 0) {
    cteClauses.push(sql`
      summary AS (
        SELECT
          ${sql.join(summaryColumns, sql`, `)}
        FROM source_rows
      )
    `);
  }

  const rows = toDbRows<{ metric_id?: string | null; value?: number | string | null; value_pattern?: string | null }>(
    await db.execute(sql`
      WITH ${sql.join(cteClauses, sql`, `)}
      ${sql.join(resultSelects, sql` UNION ALL `)}
    `)
  );

  const resultByMetricId = new Map<string, { value: number | string | null | undefined; value_pattern: string | null | undefined }>();
  for (const row of rows) {
    if (!row.metric_id) continue;
    resultByMetricId.set(row.metric_id, {
      value: row.value,
      value_pattern: row.value_pattern,
    });
  }

  return metrics.map((metric) => {
    const metricResult = resultByMetricId.get(metric.id);
    const valuePattern = normalizeNumericPatternCandidate(metricResult?.value_pattern);
    return {
      name: metric.id,
      value: roundToTwo(Number(metricResult?.value ?? 0)),
      ...(valuePattern ? { valuePattern } : {}),
    };
  });
}

function normalizeDateGrouping(value: unknown): DateGroupingUnit | null {
  if (value === 'day' || value === 'week' || value === 'month' || value === 'quarter' || value === 'year') {
    return value;
  }
  return null;
}

function sourceRowHasMeaningfulCellValuesExpr(columnIds: string[]): SQL {
  const uniqueColumnIds = Array.from(new Set(
    columnIds.filter((columnId): columnId is string => typeof columnId === 'string' && columnId.length > 0)
  ));
  if (uniqueColumnIds.length === 0) {
    return sql`FALSE`;
  }

  const terms: SQL[] = [];
  for (const columnId of uniqueColumnIds) {
    terms.push(
      sql`NULLIF(jsonb_extract_path_text(source_rows.cells, ${columnId}, 'textValue'), '') IS NOT NULL`,
      sql`jsonb_extract_path(source_rows.cells, ${columnId}, 'numberValue') IS NOT NULL`,
      sql`jsonb_extract_path(source_rows.cells, ${columnId}, 'dateValue') IS NOT NULL`,
      sql`jsonb_extract_path(source_rows.cells, ${columnId}, 'boolValue') IS NOT NULL`,
      sql`(
        jsonb_typeof(source_rows.cells -> ${columnId} -> 'rawValue') IN ('string', 'number', 'boolean')
        AND NULLIF(source_rows.cells -> ${columnId} ->> 'rawValue', '') IS NOT NULL
      )`,
      sql`(
        jsonb_typeof(source_rows.cells -> ${columnId} -> 'rawValue') = 'array'
        AND jsonb_array_length(source_rows.cells -> ${columnId} -> 'rawValue') > 0
      )`
    );
  }

  return sql`(${sql.join(terms, sql` OR `)})`;
}

function sourceCellDateExpr({
  trimmedTextExpr,
  numericCandidateExpr,
  allowNumericSerialExpr,
  timeZone,
}: {
  trimmedTextExpr: SQL;
  numericCandidateExpr: SQL;
  allowNumericSerialExpr: SQL;
  timeZone: string;
}): SQL {
  const datePartExpr = sql`LEFT(${trimmedTextExpr}, 10)`;
  const validDatePartExpr = sql`
    ${datePartExpr} ~ ${SAFE_ISO_DATE_REGEX}
    AND TO_CHAR(TO_DATE(${datePartExpr}, 'YYYY-MM-DD'), 'YYYY-MM-DD') = ${datePartExpr}
  `;
  const textualDateMatchExpr = sql`regexp_match(${trimmedTextExpr}, ${SAFE_TEXTUAL_DAY_MONTH_YEAR_REGEX}, 'i')`;
  const textualDayExpr = sql`NULLIF(((${textualDateMatchExpr})[1]), '')::integer`;
  const textualMonthTokenExpr = sql`UPPER(LEFT(NULLIF(((${textualDateMatchExpr})[2]), ''), 3))`;
  const textualYearExpr = sql`NULLIF(((${textualDateMatchExpr})[3]), '')::integer`;
  const textualMonthExpr = sql`
    CASE ${textualMonthTokenExpr}
      WHEN 'JAN' THEN 1
      WHEN 'FEB' THEN 2
      WHEN 'MAR' THEN 3
      WHEN 'APR' THEN 4
      WHEN 'MAY' THEN 5
      WHEN 'JUN' THEN 6
      WHEN 'JUL' THEN 7
      WHEN 'AUG' THEN 8
      WHEN 'SEP' THEN 9
      WHEN 'OCT' THEN 10
      WHEN 'NOV' THEN 11
      WHEN 'DEC' THEN 12
      ELSE NULL
    END
  `;
  const textualDateExpr = sql`
    CASE
      WHEN ${trimmedTextExpr} ~* ${SAFE_TEXTUAL_DAY_MONTH_YEAR_REGEX}
        AND ${textualMonthExpr} IS NOT NULL
        THEN (
          (
            make_timestamptz(${textualYearExpr}, ${textualMonthExpr}, 1, 0, 0, 0, ${timeZone})
            + ((${textualDayExpr} - 1) * INTERVAL '1 day')
          ) AT TIME ZONE 'UTC'
        )::date
      ELSE NULL::date
    END
  `;

  return sql`
    CASE
      WHEN ${trimmedTextExpr} IS NULL THEN NULL::date
      WHEN ${allowNumericSerialExpr} AND ${numericCandidateExpr} IS NOT NULL THEN
        CASE
          WHEN ${numericCandidateExpr} >= 1 AND ${numericCandidateExpr} <= 2958465
            THEN (TIMESTAMP '1899-12-30 00:00:00' + (${numericCandidateExpr} * INTERVAL '1 day'))::date
          ELSE NULL::date
        END
      WHEN ${trimmedTextExpr} ~ ${SAFE_ISO_DATE_REGEX}
        AND ${validDatePartExpr}
        THEN TO_DATE(${trimmedTextExpr}, 'YYYY-MM-DD')
      WHEN ${trimmedTextExpr} ~* ${SAFE_ISO_TIMESTAMP_WITH_TZ_REGEX}
        AND ${validDatePartExpr}
        THEN (((${trimmedTextExpr})::timestamptz AT TIME ZONE 'UTC')::date)
      WHEN ${trimmedTextExpr} ~* ${SAFE_ISO_TIMESTAMP_NO_TZ_REGEX}
        AND ${validDatePartExpr}
        THEN ((${trimmedTextExpr})::timestamp)::date
      WHEN ${trimmedTextExpr} ~* ${SAFE_TEXTUAL_DAY_MONTH_YEAR_REGEX}
        THEN ${textualDateExpr}
      ELSE NULL::date
    END
  `;
}

function dateBucketDateExpr(parsedDateExpr: SQL, grouping: DateGroupingUnit): SQL {
  if (grouping === 'week') {
    return sql`date_trunc('week', (${parsedDateExpr})::timestamp)::date`;
  }
  if (grouping === 'month') {
    return sql`date_trunc('month', (${parsedDateExpr})::timestamp)::date`;
  }
  if (grouping === 'quarter') {
    return sql`date_trunc('quarter', (${parsedDateExpr})::timestamp)::date`;
  }
  if (grouping === 'year') {
    return sql`date_trunc('year', (${parsedDateExpr})::timestamp)::date`;
  }
  return sql`${parsedDateExpr}`;
}

async function runDateGroupedAggregationInMemory({
  db,
  tableId,
  groupByColumn,
  groupByColumnId,
  aggregation,
  resolvedValueColumnIds,
  dateGrouping,
  dateDisplayFormat,
  isPreviewRequest,
  previewLimit,
}: {
  db: ReturnType<typeof getDrizzleDB>;
  tableId: string;
  groupByColumn: ColumnMeta;
  groupByColumnId: string;
  aggregation: unknown;
  resolvedValueColumnIds: string[];
  dateGrouping: string;
  dateDisplayFormat?: string;
  isPreviewRequest: boolean;
  previewLimit: number;
}): Promise<GroupedChartDataResult> {
  const normalizedAggregation = aggregation === 'sum' || aggregation === 'avg' ? aggregation : 'count';
  const groups = new Map<string, AggregateBucket>();
  const groupSortKeys: LabelSortKeyMap = new Map();
  let detectedValuePattern: string | null = null;
  const neededKeys = new Set<string>();
  neededKeys.add(groupByColumn.id);
  for (let index = 0; index < resolvedValueColumnIds.length; index += 1) {
    if (resolvedValueColumnIds[index]) {
      neededKeys.add(resolvedValueColumnIds[index]);
    }
  }

  await processRowsInBatches({
    db,
    tableId,
    neededColumnIds: Array.from(neededKeys),
    isPreviewRequest,
    previewLimit,
    onRow: (row) => {
      const rowData = row.cells as Record<string, unknown>;
      const rowHasMeaningfulData = hasMeaningfulRowData(rowData);
      const groupKeys = extractDimensionKeys({
        rowData,
        column: groupByColumn,
        columnId: groupByColumnId,
        dateGrouping,
        dateDisplayFormat,
        rowHasMeaningfulData,
        sortKeyMap: groupSortKeys,
      });

      if (groupKeys.length === 0) return;

      let numericValueSum = 0;
      let numericValueCount = 0;
      for (let index = 0; index < resolvedValueColumnIds.length; index += 1) {
        const matchingId = resolvedValueColumnIds[index];
        const rawValue = rowData[matchingId];
        if (!detectedValuePattern) {
          detectedValuePattern = extractNumberFormatPattern(rawValue);
        }
        const numericValue = extractNumericValue(rawValue);
        if (numericValue !== null) {
          numericValueSum += numericValue;
          numericValueCount += 1;
        }
      }

      for (const groupKey of groupKeys) {
        if (!groups.has(groupKey)) {
          groups.set(groupKey, { count: 0, sum: 0, avgCount: 0 });
        }

        const group = groups.get(groupKey)!;
        group.count += 1;

        if ((normalizedAggregation === 'sum' || normalizedAggregation === 'avg') && numericValueCount > 0) {
          group.sum += numericValueSum;
          if (normalizedAggregation === 'avg') {
            group.avgCount += numericValueCount;
          }
        }
      }
    },
  });

  const result = Array.from(groups.entries()).map(([name, bucket]) => ({
    name,
    value: roundToTwo(bucketValue(bucket, normalizedAggregation)),
  }));

  result.sort((a, b) => {
    const ka = groupSortKeys.get(a.name) ?? a.name;
    const kb = groupSortKeys.get(b.name) ?? b.name;
    return ka < kb ? -1 : ka > kb ? 1 : a.name.localeCompare(b.name);
  });

  return {
    data: result,
    valuePattern: (normalizedAggregation === 'sum' || normalizedAggregation === 'avg')
      ? (detectedValuePattern || undefined)
      : undefined,
  };
}

async function runDateGroupedAggregationInSql({
  db,
  sourceRowsSql,
  groupByColumn,
  aggregation,
  valueColumnIds,
  columnMap,
  dateGrouping,
  dateDisplayFormat,
}: {
  db: ReturnType<typeof getDrizzleDB>;
  sourceRowsSql: SQL;
  groupByColumn: ColumnMeta;
  aggregation: unknown;
  valueColumnIds: string[];
  columnMap: Map<string, ColumnMeta>;
  dateGrouping: DateGroupingUnit;
  dateDisplayFormat?: string;
}): Promise<GroupedChartDataResult> {
  const normalizedAggregation = aggregation === 'sum' || aggregation === 'avg' ? aggregation : 'count';
  const shouldComputeNumeric = normalizedAggregation === 'sum' || normalizedAggregation === 'avg';
  const groupRawValueExpr = sourceCellTextExpr(groupByColumn);
  const groupPatternExpr = sourceCellPatternExpr(groupByColumn);
  const groupTextExpr = sql`group_value.group_text`;
  const groupNumericCandidateExpr = sql`group_numeric.group_num_candidate`;
  const groupHasDatePatternExpr = sourceCellHasDatePatternExpr(groupPatternExpr);
  const parsedDateExpr = sourceCellDateExpr({
    trimmedTextExpr: groupTextExpr,
    numericCandidateExpr: groupNumericCandidateExpr,
    allowNumericSerialExpr: groupHasDatePatternExpr,
    timeZone: SERVER_TIME_ZONE,
  });
  const meaningfulColumnIds = new Set<string>([groupByColumn.id]);
  valueColumnIds.forEach((columnId) => {
    meaningfulColumnIds.add(columnId);
  });
  const bucketDateExpr = dateBucketDateExpr(parsedDateExpr, dateGrouping);
  const bucketSortKeyExpr = sql`
    CASE
      WHEN ${bucketDateExpr} IS NOT NULL THEN TO_CHAR(${bucketDateExpr}, 'YYYY-MM-DD')
      ELSE NULL
    END
  `;
  const groupKeyExpr = sql`
    CASE
      WHEN ${bucketSortKeyExpr} IS NOT NULL THEN ${bucketSortKeyExpr}
      WHEN ${groupTextExpr} IS NOT NULL THEN ${groupTextExpr}
      WHEN ${sourceRowHasMeaningfulCellValuesExpr(Array.from(meaningfulColumnIds))} THEN ${EMPTY_LABEL}
      ELSE NULL
    END
  `;

  const valueColumns = shouldComputeNumeric
    ? resolveValueColumns(valueColumnIds, columnMap)
    : [];
  const patternExpr = shouldComputeNumeric
    ? coalesceSqlTerms(valueColumns.map((column) => sourceCellPatternExpr(column)))
    : sql`NULL`;
  const numericExprs = shouldComputeNumeric
    ? valueColumns.map((column) => safeNumericExpr(sourceCellTextExpr(column)))
    : [];
  const projection = shouldComputeNumeric && numericExprs.length > 0
    ? buildNumericProjection(numericExprs)
    : null;
  const preparedSelectTerms: SQL[] = [sql`${groupKeyExpr} AS bucket_sort_key`];
  if (projection) {
    preparedSelectTerms.push(projection.numericSelectExpr);
  }
  if (shouldComputeNumeric) {
    preparedSelectTerms.push(sql`${patternExpr} AS value_pattern`);
  }
  const rowSumExpr = projection ? projection.rowSumExpr : sql`0`;
  const rowCountExpr = projection ? projection.rowCountExpr : sql`0`;

  const rows = toDbRows<{
    bucket_sort_key?: string | null;
    value_count?: number | string | null;
    value_sum?: number | string | null;
    value_avg_count?: number | string | null;
    value_pattern?: string | null;
  }>(await db.execute(sql`
    WITH source_rows AS (${sourceRowsSql}),
    prepared AS (
      SELECT
        ${sql.join(preparedSelectTerms, sql`, `)}
      FROM source_rows
      CROSS JOIN LATERAL (
        SELECT ${groupRawValueExpr} AS raw_group_value
      ) group_raw
      CROSS JOIN LATERAL (
        SELECT NULLIF(BTRIM(group_raw.raw_group_value), '') AS group_text
      ) group_value
      CROSS JOIN LATERAL (
        SELECT CASE
          WHEN group_value.group_text ~ ${SAFE_NUMERIC_REGEX}
            THEN (group_value.group_text)::numeric
          ELSE NULL
        END AS group_num_candidate
      ) group_numeric
    )
    SELECT
      prepared.bucket_sort_key,
      COUNT(*)::numeric AS value_count,
      ${shouldComputeNumeric
        ? sql`COALESCE(SUM(${rowSumExpr}), 0)::numeric`
        : sql`0::numeric`} AS value_sum,
      ${shouldComputeNumeric
        ? sql`COALESCE(SUM(${rowCountExpr}), 0)::numeric`
        : sql`0::numeric`} AS value_avg_count,
      ${shouldComputeNumeric
        ? sql`MIN(prepared.value_pattern)`
        : sql`NULL::text`} AS value_pattern
    FROM prepared
    WHERE prepared.bucket_sort_key IS NOT NULL
    GROUP BY prepared.bucket_sort_key
    ORDER BY prepared.bucket_sort_key ASC
  `));

  const groups = new Map<string, AggregateBucket>();
  const groupSortKeys: LabelSortKeyMap = new Map();
  let detectedValuePattern: string | undefined;

  for (const row of rows) {
    if (typeof row.bucket_sort_key !== 'string' || row.bucket_sort_key.length === 0) {
      throw new Error('Unexpected SQL date grouping shape: missing bucket_sort_key');
    }

    const count = Number(row.value_count ?? 0);
    const sum = Number(row.value_sum ?? 0);
    const avgCount = Number(row.value_avg_count ?? 0);

    if (!Number.isFinite(count) || !Number.isFinite(sum) || !Number.isFinite(avgCount)) {
      throw new Error('Unexpected SQL date grouping shape: non-numeric aggregate values');
    }

    const bucketIsDate = isDateBucketSortKey(row.bucket_sort_key);
    const groupName = row.bucket_sort_key === EMPTY_LABEL
      ? EMPTY_LABEL
      : (bucketIsDate
        ? formatDateGroup(row.bucket_sort_key, dateGrouping, dateDisplayFormat)
        : row.bucket_sort_key);

    if (!groups.has(groupName)) {
      groups.set(groupName, { count: 0, sum: 0, avgCount: 0 });
    }

    const bucket = groups.get(groupName)!;
    bucket.count += count;
    bucket.sum += sum;
    bucket.avgCount += avgCount;

    if (bucketIsDate) {
      const existingSortKey = groupSortKeys.get(groupName);
      if (!existingSortKey || row.bucket_sort_key < existingSortKey) {
        groupSortKeys.set(groupName, row.bucket_sort_key);
      }
    }

    if (!detectedValuePattern) {
      detectedValuePattern = normalizeNumericPatternCandidate(row.value_pattern);
    }
  }

  const data = Array.from(groups.entries()).map(([name, bucket]) => ({
    name,
    value: roundToTwo(bucketValue(bucket, normalizedAggregation)),
  }));

  data.sort((a, b) => {
    const ka = groupSortKeys.get(a.name) ?? a.name;
    const kb = groupSortKeys.get(b.name) ?? b.name;
    return ka < kb ? -1 : ka > kb ? 1 : a.name.localeCompare(b.name);
  });

  return {
    data,
    valuePattern: (normalizedAggregation === 'sum' || normalizedAggregation === 'avg')
      ? detectedValuePattern
      : undefined,
  };
}

function compareGroupedSeriesParity(
  baseline: Array<{ name: string; value: number }>,
  candidate: Array<{ name: string; value: number }>
): { mismatchCount: number; details: string[] } {
  let mismatchCount = 0;
  const details: string[] = [];
  const maxDetails = 8;

  if (baseline.length !== candidate.length) {
    mismatchCount += 1;
    details.push(`Length mismatch: baseline=${baseline.length}, candidate=${candidate.length}`);
  }

  const maxLength = Math.max(baseline.length, candidate.length);
  for (let index = 0; index < maxLength; index += 1) {
    const baselinePoint = baseline[index];
    const candidatePoint = candidate[index];

    if (!baselinePoint || !candidatePoint) {
      mismatchCount += 1;
      if (details.length < maxDetails) {
        details.push(`Missing point at index ${index}`);
      }
      continue;
    }

    if (baselinePoint.name !== candidatePoint.name) {
      mismatchCount += 1;
      if (details.length < maxDetails) {
        details.push(`Name mismatch at index ${index}: "${baselinePoint.name}" vs "${candidatePoint.name}"`);
      }
    }

    if (baselinePoint.value !== candidatePoint.value) {
      mismatchCount += 1;
      if (details.length < maxDetails) {
        details.push(`Value mismatch at index ${index}: ${baselinePoint.value} vs ${candidatePoint.value}`);
      }
    }
  }

  const baselineEmptyIndex = baseline.findIndex((point) => point.name === EMPTY_LABEL);
  const candidateEmptyIndex = candidate.findIndex((point) => point.name === EMPTY_LABEL);
  if (baselineEmptyIndex !== candidateEmptyIndex) {
    mismatchCount += 1;
    if (details.length < maxDetails) {
      details.push(`${EMPTY_LABEL} bucket index mismatch: baseline=${baselineEmptyIndex}, candidate=${candidateEmptyIndex}`);
    }
  }

  return {
    mismatchCount,
    details,
  };
}

function comparePivotPayloadParity(
  baseline: PivotPayload,
  candidate: PivotPayload
): { mismatchCount: number; details: string[] } {
  let mismatchCount = 0;
  const details: string[] = [];
  const maxDetails = 12;
  const pushDetail = (message: string) => {
    if (details.length < maxDetails) details.push(message);
  };

  if (baseline.pivot.rows.length !== candidate.pivot.rows.length) {
    mismatchCount += 1;
    pushDetail(`Row length mismatch: baseline=${baseline.pivot.rows.length}, candidate=${candidate.pivot.rows.length}`);
  }

  if (baseline.pivot.columns.length !== candidate.pivot.columns.length) {
    mismatchCount += 1;
    pushDetail(`Column length mismatch: baseline=${baseline.pivot.columns.length}, candidate=${candidate.pivot.columns.length}`);
  }

  const maxRows = Math.max(baseline.pivot.rows.length, candidate.pivot.rows.length);
  for (let rowIndex = 0; rowIndex < maxRows; rowIndex += 1) {
    const baselineRow = baseline.pivot.rows[rowIndex];
    const candidateRow = candidate.pivot.rows[rowIndex];
    if (baselineRow !== candidateRow) {
      mismatchCount += 1;
      pushDetail(`Row label mismatch at index ${rowIndex}: "${baselineRow ?? '<missing>'}" vs "${candidateRow ?? '<missing>'}"`);
    }
  }

  const maxCols = Math.max(baseline.pivot.columns.length, candidate.pivot.columns.length);
  for (let colIndex = 0; colIndex < maxCols; colIndex += 1) {
    const baselineCol = baseline.pivot.columns[colIndex];
    const candidateCol = candidate.pivot.columns[colIndex];
    if (baselineCol !== candidateCol) {
      mismatchCount += 1;
      pushDetail(`Column label mismatch at index ${colIndex}: "${baselineCol ?? '<missing>'}" vs "${candidateCol ?? '<missing>'}"`);
    }
  }

  const baselineValues = baseline.pivot.values;
  const candidateValues = candidate.pivot.values;
  const maxMatrixRows = Math.max(baselineValues.length, candidateValues.length);
  for (let rowIndex = 0; rowIndex < maxMatrixRows; rowIndex += 1) {
    const baselineRowValues = baselineValues[rowIndex];
    const candidateRowValues = candidateValues[rowIndex];
    if (!baselineRowValues || !candidateRowValues) {
      mismatchCount += 1;
      pushDetail(`Missing matrix row at index ${rowIndex}`);
      continue;
    }

    const maxRowValues = Math.max(baselineRowValues.length, candidateRowValues.length);
    for (let colIndex = 0; colIndex < maxRowValues; colIndex += 1) {
      const baselineValue = baselineRowValues[colIndex];
      const candidateValue = candidateRowValues[colIndex];
      if (baselineValue !== candidateValue) {
        mismatchCount += 1;
        pushDetail(`Cell mismatch at [${rowIndex}, ${colIndex}]: ${baselineValue ?? '<missing>'} vs ${candidateValue ?? '<missing>'}`);
      }
    }
  }

  const baselineRowEmptyIndex = baseline.pivot.rows.indexOf(EMPTY_LABEL);
  const candidateRowEmptyIndex = candidate.pivot.rows.indexOf(EMPTY_LABEL);
  if (baselineRowEmptyIndex !== candidateRowEmptyIndex) {
    mismatchCount += 1;
    pushDetail(`${EMPTY_LABEL} row index mismatch: baseline=${baselineRowEmptyIndex}, candidate=${candidateRowEmptyIndex}`);
  }

  const baselineColumnEmptyIndex = baseline.pivot.columns.indexOf(EMPTY_LABEL);
  const candidateColumnEmptyIndex = candidate.pivot.columns.indexOf(EMPTY_LABEL);
  if (baselineColumnEmptyIndex !== candidateColumnEmptyIndex) {
    mismatchCount += 1;
    pushDetail(`${EMPTY_LABEL} column index mismatch: baseline=${baselineColumnEmptyIndex}, candidate=${candidateColumnEmptyIndex}`);
  }

  return {
    mismatchCount,
    details,
  };
}

async function runPivotDateAggregationInSql({
  db,
  sourceRowsSql,
  pivotRowColumn,
  pivotColumnColumn,
  pivotMetrics,
  columnMap,
  dateGrouping,
  dateDisplayFormat,
}: {
  db: ReturnType<typeof getDrizzleDB>;
  sourceRowsSql: SQL;
  pivotRowColumn: ColumnMeta | null;
  pivotColumnColumn: ColumnMeta | null;
  pivotMetrics: PivotMetricDefinition[];
  columnMap: Map<string, ColumnMeta>;
  dateGrouping: DateGroupingUnit;
  dateDisplayFormat?: string;
}): Promise<{ payload: PivotPayload; counts: PivotTelemetryCounts }> {
  const hasMultiplePivotMetrics = pivotMetrics.length > 1;
  const summaryRowLabel = hasMultiplePivotMetrics
    ? 'Pivot Summary'
    : metricSummaryRowLabel(pivotMetrics[0]);

  const meaningfulColumnIds = new Set<string>();
  const addMeaningfulColumnId = (column: ColumnMeta | null) => {
    if (!column) return;
    meaningfulColumnIds.add(column.id);
  };

  addMeaningfulColumnId(pivotRowColumn);
  addMeaningfulColumnId(pivotColumnColumn);

  for (const metric of pivotMetrics) {
    for (const valueColumn of resolveValueColumns(metric.valueColumnIds, columnMap)) {
      meaningfulColumnIds.add(valueColumn.id);
    }
  }
  const pivotValueColumnResolution = resolvePivotMetricValueColumns(pivotMetrics, columnMap);
  const pivotPreparedValueColumns = buildPivotPreparedValueColumns(pivotValueColumnResolution.uniqueValueColumns);
  const metricPreparedValueInfo = pivotValueColumnResolution.metricValueColumns.map((valueColumns) => (
    valueColumns
      .map((valueColumn) => pivotPreparedValueColumns.valueInfoByColumnId.get(valueColumn.id))
      .filter((valueInfo): valueInfo is PivotPreparedValueColumnInfo => Boolean(valueInfo))
  ));

  const buildDateBucketExpr = (column: ColumnMeta): SQL => {
    const rawExpr = sourceCellTextExpr(column);
    const patternExpr = sourceCellPatternExpr(column);
    const trimmedExpr = sql`NULLIF(BTRIM(${rawExpr}), '')`;
    const numericCandidateExpr = sql`
      CASE
        WHEN ${trimmedExpr} ~ ${SAFE_NUMERIC_REGEX}
          THEN (${trimmedExpr})::numeric
        ELSE NULL
      END
    `;
    const hasDatePatternExpr = sourceCellHasDatePatternExpr(patternExpr);
    const parsedDateExpr = sourceCellDateExpr({
      trimmedTextExpr: trimmedExpr,
      numericCandidateExpr,
      allowNumericSerialExpr: hasDatePatternExpr,
      timeZone: SERVER_TIME_ZONE,
    });
    const bucketDateExpr = dateBucketDateExpr(parsedDateExpr, dateGrouping);
    const bucketSortKeyExpr = sql`
      CASE
        WHEN ${bucketDateExpr} IS NOT NULL THEN TO_CHAR(${bucketDateExpr}, 'YYYY-MM-DD')
        ELSE NULL
      END
    `;
    return sql`
      CASE
        WHEN ${bucketSortKeyExpr} IS NOT NULL THEN ${bucketSortKeyExpr}
        WHEN ${trimmedExpr} IS NOT NULL THEN ${trimmedExpr}
        WHEN ${sourceRowHasMeaningfulCellValuesExpr(Array.from(meaningfulColumnIds))} THEN ${EMPTY_LABEL}
        ELSE NULL
      END
    `;
  };

  const rowBucketExpr = pivotRowColumn
    ? buildDateBucketExpr(pivotRowColumn)
    : sql`${summaryRowLabel}`;
  const columnBucketExpr = pivotColumnColumn
    ? buildDateBucketExpr(pivotColumnColumn)
    : sql`${PIVOT_DEFAULT_COLUMN}`;
  const extractedSelectTerms: SQL[] = [
    sql`${rowBucketExpr} AS row_bucket_sort_key`,
    sql`${columnBucketExpr} AS col_bucket_sort_key`,
    sql`COUNT(*) OVER()::numeric AS total_rows_scanned`,
    ...pivotPreparedValueColumns.extractedSelectTerms,
  ];
  const preparedSelectTerms: SQL[] = [
    sql`extracted.row_bucket_sort_key`,
    sql`extracted.col_bucket_sort_key`,
    sql`extracted.total_rows_scanned`,
    ...pivotPreparedValueColumns.preparedSelectTerms,
  ];
  const metricUnionSelects: SQL[] = [];
  const rowOnlyAggregateTerms: SQL[] = [];
  for (let metricIndex = 0; metricIndex < pivotMetrics.length; metricIndex += 1) {
    const metric = pivotMetrics[metricIndex];
    const preparedValueInfo = metricPreparedValueInfo[metricIndex];
    const countIncrementExpr = metric.aggregation === 'count'
      ? (preparedValueInfo.length === 0
        ? sql`1`
        : sumSqlTerms(preparedValueInfo.map((valueInfo) => sql`CASE WHEN ${sql.identifier(valueInfo.textAlias)} IS NULL THEN 0 ELSE 1 END`)))
      : sql`1`;
    const sumIncrementExpr = (metric.aggregation === 'sum' || metric.aggregation === 'avg')
      ? sumSqlTerms(preparedValueInfo.map((valueInfo) => sql`COALESCE(${sql.identifier(valueInfo.numericAlias)}, 0)`))
      : sql`0`;
    const avgIncrementExpr = metric.aggregation === 'avg'
      ? sumSqlTerms(preparedValueInfo.map((valueInfo) => sql`CASE WHEN ${sql.identifier(valueInfo.numericAlias)} IS NULL THEN 0 ELSE 1 END`))
      : sql`0`;
    const patternExpr = (metric.aggregation === 'sum' || metric.aggregation === 'avg')
      ? coalesceSqlTerms(preparedValueInfo.map((valueInfo) => sql`${sql.identifier(valueInfo.patternAlias)}`))
      : sql`NULL`;

    metricUnionSelects.push(sql`
      SELECT
        prepared.row_bucket_sort_key,
        prepared.col_bucket_sort_key,
        ${metric.key}::text AS metric_key,
        MAX(prepared.total_rows_scanned)::numeric AS rows_scanned,
        COALESCE(SUM(${countIncrementExpr}), 0)::numeric AS value_count,
        COALESCE(SUM(${sumIncrementExpr}), 0)::numeric AS value_sum,
        COALESCE(SUM(${avgIncrementExpr}), 0)::numeric AS value_avg_count,
        MIN(${patternExpr}) AS value_pattern
      FROM prepared
      WHERE prepared.row_bucket_sort_key IS NOT NULL
        AND prepared.col_bucket_sort_key IS NOT NULL
      GROUP BY prepared.row_bucket_sort_key, prepared.col_bucket_sort_key
    `);

    rowOnlyAggregateTerms.push(sql`COALESCE(SUM(${countIncrementExpr}), 0)::numeric AS ${sql.identifier(`metric_${metricIndex}_value_count`)}`);
    rowOnlyAggregateTerms.push(sql`COALESCE(SUM(${sumIncrementExpr}), 0)::numeric AS ${sql.identifier(`metric_${metricIndex}_value_sum`)}`);
    rowOnlyAggregateTerms.push(sql`COALESCE(SUM(${avgIncrementExpr}), 0)::numeric AS ${sql.identifier(`metric_${metricIndex}_value_avg_count`)}`);
    rowOnlyAggregateTerms.push(sql`MIN(${patternExpr}) AS ${sql.identifier(`metric_${metricIndex}_value_pattern`)}`);
  }

  const commonCteClauses: SQL[] = [
    sql`source_rows AS (${sourceRowsSql})`,
    sql`
      extracted AS (
        SELECT
          ${sql.join(extractedSelectTerms, sql`, `)}
        FROM source_rows
      )
    `,
    sql`
      prepared AS (
        SELECT
          ${sql.join(preparedSelectTerms, sql`, `)}
        FROM extracted
      )
    `,
  ];
  let rowsScanned = 0;
  let hasAggregatedRows = false;

  const rowOnlyMetricRows = !pivotColumnColumn
    ? toDbRows<Record<string, unknown>>(await db.execute(sql`
      WITH ${sql.join(commonCteClauses, sql`, `)}
      SELECT
        prepared.row_bucket_sort_key,
        MAX(prepared.total_rows_scanned)::numeric AS rows_scanned,
        ${sql.join(rowOnlyAggregateTerms, sql`, `)}
      FROM prepared
      WHERE prepared.row_bucket_sort_key IS NOT NULL
      GROUP BY prepared.row_bucket_sort_key
      ORDER BY prepared.row_bucket_sort_key ASC
    `))
    : [];
  const metricRows = pivotColumnColumn
    ? toDbRows<{
      row_bucket_sort_key?: string | null;
      col_bucket_sort_key?: string | null;
      metric_key?: string | null;
      rows_scanned?: number | string | null;
      value_count?: number | string | null;
      value_sum?: number | string | null;
      value_avg_count?: number | string | null;
      value_pattern?: string | null;
    }>(await db.execute(sql`
      WITH ${sql.join(commonCteClauses, sql`, `)},
      aggregated AS (
        ${sql.join(metricUnionSelects, sql` UNION ALL `)}
      )
      SELECT
        aggregated.row_bucket_sort_key,
        aggregated.col_bucket_sort_key,
        aggregated.metric_key,
        aggregated.rows_scanned,
        aggregated.value_count,
        aggregated.value_sum,
        aggregated.value_avg_count,
        aggregated.value_pattern
      FROM aggregated
      ORDER BY aggregated.row_bucket_sort_key ASC, aggregated.col_bucket_sort_key ASC, aggregated.metric_key ASC
    `))
    : [];
  const pivotCellsByMetric = new Map<string, PivotMetricBuckets>();
  for (const metric of pivotMetrics) {
    pivotCellsByMetric.set(metric.key, new Map<string, Map<string, AggregateBucket>>());
  }
  const pivotMetricByKey = new Map(pivotMetrics.map((metric) => [metric.key, metric]));
  const rowLabels = new Set<string>();
  const columnLabels = new Set<string>();
  const rowLabelSortKeys: LabelSortKeyMap = new Map();
  const columnLabelSortKeys: LabelSortKeyMap = new Map();
  let detectedValuePattern: string | undefined;

  const registerSqlPivotBucket = ({
    rowBucketSortKey,
    colBucketSortKey,
    pivotMetric,
    countValue,
    sumValue,
    avgCountValue,
    valuePattern,
  }: {
    rowBucketSortKey: string;
    colBucketSortKey: string;
    pivotMetric: PivotMetricDefinition;
    countValue: number;
    sumValue: number;
    avgCountValue: number;
    valuePattern?: unknown;
  }) => {
    const rowBucketIsDate = isDateBucketSortKey(rowBucketSortKey);
    const colBucketIsDate = isDateBucketSortKey(colBucketSortKey);
    const rowLabel = rowBucketSortKey === EMPTY_LABEL
      ? EMPTY_LABEL
      : (rowBucketIsDate
        ? formatDateGroup(rowBucketSortKey, dateGrouping, dateDisplayFormat)
        : rowBucketSortKey);
    const columnLabel = colBucketSortKey === EMPTY_LABEL
      ? EMPTY_LABEL
      : (colBucketIsDate
        ? formatDateGroup(colBucketSortKey, dateGrouping, dateDisplayFormat)
        : colBucketSortKey);

    rowLabels.add(rowLabel);
    columnLabels.add(columnLabel);

    if (rowBucketIsDate) {
      const existingSortKey = rowLabelSortKeys.get(rowLabel);
      if (!existingSortKey || rowBucketSortKey < existingSortKey) {
        rowLabelSortKeys.set(rowLabel, rowBucketSortKey);
      }
    }
    if (colBucketIsDate) {
      const existingSortKey = columnLabelSortKeys.get(columnLabel);
      if (!existingSortKey || colBucketSortKey < existingSortKey) {
        columnLabelSortKeys.set(columnLabel, colBucketSortKey);
      }
    }

    if (!Number.isFinite(countValue) || !Number.isFinite(sumValue) || !Number.isFinite(avgCountValue)) {
      throw new Error('Unexpected SQL pivot shape: non-numeric aggregate values');
    }

    const metricBuckets = pivotCellsByMetric.get(pivotMetric.key)!;
    const bucket = getOrCreatePivotBucket(metricBuckets, rowLabel, columnLabel);
    // Multiple SQL buckets can collapse into one display label (for example, `MMM` across years).
    bucket.count += countValue;
    bucket.sum += sumValue;
    bucket.avgCount += avgCountValue;

    if (!detectedValuePattern) {
      detectedValuePattern = normalizeNumericPatternCandidate(valuePattern);
    }
  };

  if (!pivotColumnColumn) {
    for (const row of rowOnlyMetricRows) {
      hasAggregatedRows = true;
      if (typeof row.row_bucket_sort_key !== 'string' || row.row_bucket_sort_key.length === 0) {
        throw new Error('Unexpected SQL pivot shape: missing row_bucket_sort_key');
      }

      rowsScanned = Number(row.rows_scanned ?? rowsScanned);

      for (let metricIndex = 0; metricIndex < pivotMetrics.length; metricIndex += 1) {
        const pivotMetric = pivotMetrics[metricIndex];
        registerSqlPivotBucket({
          rowBucketSortKey: row.row_bucket_sort_key,
          colBucketSortKey: PIVOT_DEFAULT_COLUMN,
          pivotMetric,
          countValue: Number(row[`metric_${metricIndex}_value_count`] ?? 0),
          sumValue: Number(row[`metric_${metricIndex}_value_sum`] ?? 0),
          avgCountValue: Number(row[`metric_${metricIndex}_value_avg_count`] ?? 0),
          valuePattern: row[`metric_${metricIndex}_value_pattern`],
        });
      }
    }
  } else {
    for (const row of metricRows) {
      hasAggregatedRows = true;
      if (typeof row.row_bucket_sort_key !== 'string' || row.row_bucket_sort_key.length === 0) {
        throw new Error('Unexpected SQL pivot shape: missing row_bucket_sort_key');
      }
      if (typeof row.col_bucket_sort_key !== 'string' || row.col_bucket_sort_key.length === 0) {
        throw new Error('Unexpected SQL pivot shape: missing col_bucket_sort_key');
      }
      if (typeof row.metric_key !== 'string' || row.metric_key.length === 0) {
        throw new Error('Unexpected SQL pivot shape: missing metric_key');
      }

      const pivotMetric = pivotMetricByKey.get(row.metric_key);
      if (!pivotMetric) {
        throw new Error(`Unexpected SQL pivot shape: unknown metric key "${row.metric_key}"`);
      }

      rowsScanned = Number(row.rows_scanned ?? rowsScanned);
      registerSqlPivotBucket({
        rowBucketSortKey: row.row_bucket_sort_key,
        colBucketSortKey: row.col_bucket_sort_key,
        pivotMetric,
        countValue: Number(row.value_count ?? 0),
        sumValue: Number(row.value_sum ?? 0),
        avgCountValue: Number(row.value_avg_count ?? 0),
        valuePattern: row.value_pattern,
      });
    }
  }

  if (!hasAggregatedRows) {
    const rowsScannedFallbackRows = toDbRows<{ rows_scanned?: number | string | null }>(await db.execute(sql`
      WITH ${sql.join(commonCteClauses, sql`, `)}
      SELECT COALESCE(MAX(prepared.total_rows_scanned), 0)::numeric AS rows_scanned
      FROM prepared
    `));
    rowsScanned = Number(rowsScannedFallbackRows[0]?.rows_scanned ?? 0);
  }

  const sortedRows = Array.from(rowLabels);
  const sortedBaseColumns = Array.from(columnLabels.size > 0 ? columnLabels : new Set([PIVOT_DEFAULT_COLUMN]));
  const rowValueTotals = new Map<string, number>();
  for (const metric of pivotMetrics) {
    const metricBuckets = pivotCellsByMetric.get(metric.key)!;
    forEachPivotBucket(metricBuckets, ({ rowLabel, bucket }) => {
      rowValueTotals.set(
        rowLabel,
        (rowValueTotals.get(rowLabel) || 0) + bucketValue(bucket, metric.aggregation)
      );
    });
  }

  if (pivotRowColumn && isDateType(pivotRowColumn.dataType)) {
    sortedRows.sort((a, b) => {
      const ka = rowLabelSortKeys.get(a) ?? a;
      const kb = rowLabelSortKeys.get(b) ?? b;
      return ka < kb ? -1 : ka > kb ? 1 : a.localeCompare(b);
    });
  } else if (pivotRowColumn) {
    sortedRows.sort((a, b) => {
      const delta = (rowValueTotals.get(b) || 0) - (rowValueTotals.get(a) || 0);
      if (delta !== 0) return delta;
      return a.localeCompare(b);
    });
  }

  if (pivotColumnColumn && isDateType(pivotColumnColumn.dataType)) {
    sortedBaseColumns.sort((a, b) => {
      const ka = columnLabelSortKeys.get(a) ?? a;
      const kb = columnLabelSortKeys.get(b) ?? b;
      return ka < kb ? -1 : ka > kb ? 1 : a.localeCompare(b);
    });
  } else if (pivotColumnColumn) {
    sortedBaseColumns.sort((a, b) => a.localeCompare(b));
  }

  const pivotColumnDefinitions = buildPivotColumnDefinitions({
    baseColumns: sortedBaseColumns,
    metrics: pivotMetrics,
    hasColumnDimension: Boolean(pivotColumnColumn),
  });
  assertPivotMatrixCellLimit(sortedRows.length, pivotColumnDefinitions.length);

  const matrixValues: number[][] = [];
  const pivotFlatData: Array<{ rowLabel: string; columnLabel: string; value: number }> = [];
  for (const rowLabel of sortedRows) {
    const rowValues: number[] = [];
    for (const columnDefinition of pivotColumnDefinitions) {
      const metricBuckets = pivotCellsByMetric.get(columnDefinition.metric.key)!;
      const bucket = getPivotBucket(metricBuckets, rowLabel, columnDefinition.baseColumnLabel);
      const value = roundToTwo(bucketValue(bucket, columnDefinition.metric.aggregation));
      rowValues.push(value);
      pivotFlatData.push({
        rowLabel,
        columnLabel: columnDefinition.outputColumnLabel,
        value,
      });
    }
    matrixValues.push(rowValues);
  }

  const includesNumericMetric = pivotMetrics.some(
    (metric) => metric.aggregation === 'sum' || metric.aggregation === 'avg'
  );
  const payload: PivotPayload = {
    data: pivotFlatData,
    pivot: {
      rows: sortedRows,
      columns: pivotColumnDefinitions.map((definition) => definition.outputColumnLabel),
      values: matrixValues,
      valuePattern: includesNumericMetric ? detectedValuePattern : undefined,
    },
  };

  return {
    payload,
    counts: telemetryCounts({
      rowsScanned,
      rowsAfterFilter: rowsScanned,
      uniqueRowLabels: rowLabels.size,
      uniqueColLabels: columnLabels.size,
      cellsEmitted: pivotFlatData.length,
    }),
  };
}

async function runGroupedAggregationInSql({
  db,
  sourceRowsSql,
  groupByColumn,
  aggregation,
  valueColumnIds,
  columnMap,
}: {
  db: ReturnType<typeof getDrizzleDB>;
  sourceRowsSql: SQL;
  groupByColumn: ColumnMeta;
  aggregation: unknown;
  valueColumnIds: string[];
  columnMap: Map<string, ColumnMeta>;
}): Promise<{ data: Array<{ name: string; value: number }>; valuePattern?: string }> {
  const normalizedAggregation = aggregation === 'sum' || aggregation === 'avg' ? aggregation : 'count';
  const groupTextExpr = sql`NULLIF(BTRIM(${sourceCellTextExpr(groupByColumn)}), '')`;

  let query: SQL;

  if (normalizedAggregation === 'count') {
    query = sql`
      WITH source_rows AS (${sourceRowsSql})
      SELECT grouped.group_key AS name, COUNT(*)::numeric AS value
      FROM source_rows
      CROSS JOIN LATERAL (
        SELECT ${groupTextExpr} AS group_key
      ) grouped
      WHERE grouped.group_key IS NOT NULL
      GROUP BY grouped.group_key
      ORDER BY value DESC, name ASC
    `;
  } else {
    const valueColumns = resolveValueColumns(valueColumnIds, columnMap);
    const patternExpr = coalesceSqlTerms(valueColumns.map((column) => sourceCellPatternExpr(column)));
    const numericExprs = valueColumns.map((column) => safeNumericExpr(sourceCellTextExpr(column)));
    const projection = numericExprs.length > 0 ? buildNumericProjection(numericExprs) : null;
    const rowSumExpr = projection ? projection.rowSumExpr : sql`0`;
    const rowCountExpr = projection ? projection.rowCountExpr : sql`0`;
    const preparedSelectTerms: SQL[] = [sql`${groupTextExpr} AS group_key`];
    if (projection) {
      preparedSelectTerms.push(projection.numericSelectExpr);
    }
    preparedSelectTerms.push(sql`${patternExpr} AS value_pattern`);
    const aggregateExpr = normalizedAggregation === 'avg'
      ? sql`CASE WHEN SUM(${rowCountExpr}) > 0 THEN SUM(${rowSumExpr}) / SUM(${rowCountExpr}) ELSE 0 END`
      : sql`SUM(${rowSumExpr})`;

    query = sql`
      WITH source_rows AS (${sourceRowsSql}),
      prepared AS (
        SELECT
          ${sql.join(preparedSelectTerms, sql`, `)}
        FROM source_rows
      ),
      grouped AS (
        SELECT
          group_key AS name,
          (${aggregateExpr})::numeric AS value,
          MIN(value_pattern) AS group_value_pattern
        FROM prepared
        WHERE group_key IS NOT NULL
        GROUP BY group_key
      ),
      grouped_pattern AS (
        SELECT MIN(group_value_pattern) AS value_pattern
        FROM grouped
      )
      SELECT
        grouped.name,
        grouped.value,
        grouped_pattern.value_pattern
      FROM grouped
      CROSS JOIN grouped_pattern
      ORDER BY grouped.value DESC, grouped.name ASC
    `;
  }

  const rows = toDbRows<{ name?: string | null; value?: number | string | null; value_pattern?: string | null }>(await db.execute(query));
  const data = rows.map((row) => ({
    name: row.name ?? EMPTY_LABEL,
    value: roundToTwo(Number(row.value ?? 0)),
  }));
  const valuePattern = normalizeNumericPatternCandidate(rows[0]?.value_pattern);

  return {
    data,
    ...(valuePattern ? { valuePattern } : {}),
  };
}

function normalizePivotMetricAggregation(value: unknown): 'count' | 'sum' | 'avg' {
  if (value === 'sum' || value === 'avg' || value === 'count') {
    return value;
  }
  return 'count';
}

function normalizePivotMetricAggregationForColumns(
  aggregation: 'count' | 'sum' | 'avg',
  valueColumnIds: string[],
  columnMap: Map<string, ColumnMeta>
): 'count' | 'sum' | 'avg' {
  if (aggregation === 'count') {
    return aggregation;
  }

  if (valueColumnIds.length === 0) {
    return 'count';
  }

  const supportsNumericAggregation = valueColumnIds.every((columnId) => columnMap.get(columnId)?.dataType === 'number');
  return supportsNumericAggregation ? aggregation : 'count';
}

function normalizeNumberMetricAggregation(value: unknown): 'count' | 'countDistinct' | 'sum' | 'avg' {
  if (value === 'sum' || value === 'avg' || value === 'count' || value === 'countDistinct') {
    return value;
  }
  return 'count';
}

function resolveNumberMetrics(input: unknown): NumberMetricDefinition[] {
  if (!Array.isArray(input)) return [];

  return input
    .map((entry, index) => {
      if (!entry || typeof entry !== 'object') return null;
      const source = entry as Record<string, unknown>;
      const id = typeof source.id === 'string' && source.id.length > 0
        ? source.id
        : `metric_${index}`;
      const aggregation = normalizeNumberMetricAggregation(source.aggregation);
      const valueColumnIds = resolveValueColumnIds(source.valueColumnIds, source.valueColumnId);

      return {
        id,
        aggregation,
        valueColumnIds,
      } satisfies NumberMetricDefinition;
    })
    .filter((metric): metric is NumberMetricDefinition => Boolean(metric));
}

function metricSummaryRowLabel(metric: PivotMetricDefinition): string {
  if (metric.aggregation === 'sum') return 'Sum of Values';
  if (metric.aggregation === 'avg') return 'Average of Values';
  return metric.label || 'Count of Records';
}

function metricLabel({
  aggregation,
  valueColumnIds,
  columnMap,
}: {
  aggregation: 'count' | 'sum' | 'avg';
  valueColumnIds: string[];
  columnMap: Map<string, ColumnMeta>;
}): string {
  const firstColumnId = valueColumnIds[0];
  const firstColumn = firstColumnId ? columnMap.get(firstColumnId) : undefined;
  const columnName = firstColumn?.displayName || firstColumn?.columnName;

  if (aggregation === 'sum') {
    return columnName ? `Sum of ${columnName}` : 'Sum of Values';
  }
  if (aggregation === 'avg') {
    return columnName ? `Average of ${columnName}` : 'Average of Values';
  }
  return columnName ? `Count of ${columnName}` : 'Count of Records';
}

function resolvePivotMetrics({
  pivotValueMetrics,
  fallbackAggregation,
  fallbackValueColumnIds,
  columnMap,
}: {
  pivotValueMetrics: unknown;
  fallbackAggregation: unknown;
  fallbackValueColumnIds: string[];
  columnMap: Map<string, ColumnMeta>;
}): PivotMetricDefinition[] {
  if (Array.isArray(pivotValueMetrics)) {
    const parsed = pivotValueMetrics
      .map((entry, index) => {
        if (!entry || typeof entry !== 'object') return null;
        const source = entry as Record<string, unknown>;
        const valueColumnId = typeof source.valueColumnId === 'string' ? source.valueColumnId : '';
        const valueColumnIds = valueColumnId ? [valueColumnId] : [];
        const aggregation = normalizePivotMetricAggregationForColumns(
          normalizePivotMetricAggregation(source.aggregation),
          valueColumnIds,
          columnMap
        );

        return {
          key: typeof source.id === 'string' && source.id.length > 0 ? source.id : `pivot_metric_${index}`,
          aggregation,
          valueColumnIds,
          label: metricLabel({ aggregation, valueColumnIds, columnMap }),
        } satisfies PivotMetricDefinition;
      })
      .filter((metric): metric is PivotMetricDefinition => Boolean(metric));

    if (parsed.length > 0) {
      return parsed;
    }
  }

  const aggregation = normalizePivotMetricAggregationForColumns(
    normalizePivotMetricAggregation(fallbackAggregation),
    fallbackValueColumnIds,
    columnMap
  );
  const valueColumnIds = fallbackValueColumnIds;
  return [{
    key: 'pivot_metric_legacy',
    aggregation,
    valueColumnIds,
    label: metricLabel({ aggregation, valueColumnIds, columnMap }),
  }];
}

function buildPivotColumnDefinitions({
  baseColumns,
  metrics,
  hasColumnDimension,
}: {
  baseColumns: string[];
  metrics: PivotMetricDefinition[];
  hasColumnDimension: boolean;
}): Array<{ baseColumnLabel: string; outputColumnLabel: string; metric: PivotMetricDefinition }> {
  if (metrics.length <= 1) {
    const metric = metrics[0];
    return baseColumns.map((columnLabel) => ({
      baseColumnLabel: columnLabel,
      outputColumnLabel: columnLabel,
      metric,
    }));
  }

  if (hasColumnDimension) {
    return baseColumns.flatMap((columnLabel) => (
      metrics.map((metric) => ({
        baseColumnLabel: columnLabel,
        outputColumnLabel: `${columnLabel} | ${metric.label}`,
        metric,
      }))
    ));
  }

  const defaultColumn = baseColumns[0] || PIVOT_DEFAULT_COLUMN;
  return metrics.map((metric) => ({
    baseColumnLabel: defaultColumn,
    outputColumnLabel: metric.label,
    metric,
  }));
}

function assertPivotMatrixCellLimit(rowCount: number, columnCount: number): void {
  if (rowCount * columnCount > MAX_PIVOT_MATRIX_CELLS) {
    throw new Error(
      `Pivot output is too large to materialize safely (${rowCount} x ${columnCount} > ${MAX_PIVOT_MATRIX_CELLS} cells)`
    );
  }
}

function resolveValueColumnIds(valueColumnIds: unknown, valueColumnId: unknown): string[] {
  if (Array.isArray(valueColumnIds)) {
    return valueColumnIds.filter((value): value is string => typeof value === 'string' && value.length > 0);
  }
  if (typeof valueColumnIds === 'string' && valueColumnIds.length > 0) {
    return [valueColumnIds];
  }
  if (typeof valueColumnId === 'string' && valueColumnId.length > 0) {
    return [valueColumnId];
  }
  return [];
}

function collectRequestedMetricColumnIds(metrics: unknown): string[] {
  if (!Array.isArray(metrics)) {
    return [];
  }

  return metrics.flatMap((metric) => {
    if (!metric || typeof metric !== 'object') {
      return [];
    }

    const entry = metric as Record<string, unknown>;
    return resolveValueColumnIds(entry.valueColumnIds, entry.valueColumnId);
  });
}

function asChartCellProjection(value: unknown): ChartCellProjection | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  return (
    'rawValue' in candidate
    || 'textValue' in candidate
    || 'numberValue' in candidate
    || 'dateValue' in candidate
    || 'boolValue' in candidate
    || 'formatPattern' in candidate
  ) ? candidate as ChartCellProjection : null;
}

function chartCellRawValue(cellValue: unknown, dataType?: string): unknown {
  const cell = asChartCellProjection(cellValue);
  if (!cell) return cellValue;

  if (dataType && isDateType(dataType) && typeof cell.dateValue === 'string') {
    return cell.dateValue;
  }
  if (typeof cell.numberValue === 'number') return cell.numberValue;
  if (typeof cell.boolValue === 'boolean') return cell.boolValue;
  if (typeof cell.dateValue === 'string') return cell.dateValue;
  if (cell.rawValue !== undefined && cell.rawValue !== null) return cell.rawValue;
  return cell.textValue ?? null;
}

function chartCellDisplayValue(cellValue: unknown, dataType?: string): unknown {
  const cell = asChartCellProjection(cellValue);
  const rawValue = chartCellRawValue(cellValue, dataType);
  if (!cell?.formatPattern || rawValue === null || rawValue === undefined || Array.isArray(rawValue)) {
    return rawValue;
  }
  return { v: rawValue, s: { n: { pattern: cell.formatPattern } } };
}

function extractCellValue(cellValue: unknown, dataType?: string): string | string[] {
  const projection = asChartCellProjection(cellValue);
  const displayValue = chartCellDisplayValue(cellValue, dataType);

  const formatValue = (value: unknown): string => {
    const formatted = formatCellDisplayValue(value, dataType);
    if (formatted !== '') return formatted;
    return '';
  };

  if (Array.isArray(displayValue)) {
    return displayValue
      .map((item) => formatValue(item))
      .filter((value) => value !== '' && value !== 'undefined' && value !== 'null');
  }

  return formatValue(displayValue) || projection?.textValue || '';
}

function extractNumericValue(cellValue: unknown): number | null {
  if (cellValue === null || cellValue === undefined) return null;

  const projection = asChartCellProjection(cellValue);
  if (projection && typeof projection.numberValue === 'number') {
    return Number.isFinite(projection.numberValue) ? projection.numberValue : null;
  }

  let raw: unknown = chartCellRawValue(cellValue);
  if (typeof raw === 'object' && raw !== null) {
    const rawObject = raw as Record<string, unknown>;
    const nested = rawObject.a as Record<string, unknown> | undefined;

    if (nested && typeof nested === 'object' && 'v' in nested) {
      raw = nested.v;
    } else if ('v' in rawObject) {
      raw = rawObject.v;
    } else {
      // Style-only cell (e.g. { s: { ht: 1 } }) with no value â€” skip
      return null;
    }
  }

  if (raw === null || raw === undefined) return null;
  const parsed = parseFloat(String(raw));
  return Number.isNaN(parsed) ? null : parsed;
}

function extractNumberFormatPattern(cellValue: unknown): string | null {
  const projection = asChartCellProjection(cellValue);
  const pattern = typeof projection?.formatPattern === 'string'
    ? projection.formatPattern
    : null;

  if (!pattern) return null;
  if (isDateFormatPattern(pattern)) return null;
  if (!/[#0]/.test(pattern)) return null;
  return pattern;
}

function hasMeaningfulCellData(cellValue: unknown): boolean {
  const extracted = extractCellValue(cellValue);
  if (Array.isArray(extracted)) {
    return extracted.length > 0;
  }
  return extracted !== '' && extracted !== 'undefined' && extracted !== 'null';
}

function hasMeaningfulRowData(rowData: Record<string, unknown>): boolean {
  return Object.values(rowData).some((value) => hasMeaningfulCellData(value));
}

function dateBucketCacheKey(
  rawDateValue: unknown,
  grouping: string,
  displayFormat?: string
): string {
  if (rawDateValue instanceof Date) {
    return `date:${rawDateValue.toISOString()}|${grouping}|${displayFormat ?? ''}`;
  }
  if (typeof rawDateValue === 'number') {
    return `num:${rawDateValue}|${grouping}|${displayFormat ?? ''}`;
  }
  if (typeof rawDateValue === 'string') {
    return `str:${rawDateValue}|${grouping}|${displayFormat ?? ''}`;
  }
  return `other:${String(rawDateValue ?? '')}|${grouping}|${displayFormat ?? ''}`;
}

function parseKnownDateStringForGrouping(value: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (new RegExp(SAFE_ISO_DATE_REGEX).test(trimmed)) {
    const [year, month, day] = trimmed.split('-').map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (
      parsed.getUTCFullYear() !== year
      || parsed.getUTCMonth() !== month - 1
      || parsed.getUTCDate() !== day
    ) {
      return null;
    }
    return parsed;
  }

  if (
    new RegExp(SAFE_ISO_TIMESTAMP_WITH_TZ_REGEX, 'i').test(trimmed)
    || new RegExp(SAFE_ISO_TIMESTAMP_NO_TZ_REGEX, 'i').test(trimmed)
  ) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const textualMatch = trimmed.match(new RegExp(SAFE_TEXTUAL_DAY_MONTH_YEAR_REGEX, 'i'));
  if (textualMatch) {
    const day = Number(textualMatch[1]);
    const monthToken = textualMatch[2].slice(0, 3).toUpperCase();
    const year = Number(textualMatch[3]);
    const monthIndex = MONTH_NAMES_SHORT.findIndex((month) => month.toUpperCase() === monthToken);
    if (monthIndex === -1) return null;
    const parsed = new Date(Date.UTC(year, monthIndex, day));
    if (
      parsed.getUTCFullYear() !== year
      || parsed.getUTCMonth() !== monthIndex
      || parsed.getUTCDate() !== day
    ) {
      return null;
    }
    return parsed;
  }

  return null;
}

function shouldTreatValueAsDateForGrouping(rawValue: unknown, hasDatePattern: boolean): boolean {
  if (rawValue instanceof Date) {
    return !Number.isNaN(rawValue.getTime());
  }

  if (typeof rawValue === 'number') {
    return hasDatePattern && isExcelDateSerial(rawValue);
  }

  if (typeof rawValue === 'string') {
    return parseKnownDateStringForGrouping(rawValue) !== null;
  }

  return false;
}

function isDateBucketSortKey(value: string): boolean {
  return new RegExp(SAFE_ISO_DATE_REGEX).test(value);
}

function resolveDateBucket(
  rawDateValue: unknown,
  grouping: string,
  displayFormat: string | undefined,
  dateBucketCache?: DateBucketCache
): DateBucketCacheEntry | null {
  const cacheKey = dateBucketCacheKey(rawDateValue, grouping, displayFormat);
  if (dateBucketCache && dateBucketCache.has(cacheKey)) {
    return dateBucketCache.get(cacheKey) ?? null;
  }

  const sortKey = formatDateGroupSortKey(rawDateValue, grouping);
  if (!sortKey) {
    if (dateBucketCache) dateBucketCache.set(cacheKey, null);
    return null;
  }

  const entry: DateBucketCacheEntry = {
    sortKey,
    displayLabel: formatDateGroup(rawDateValue, grouping, displayFormat),
  };
  if (dateBucketCache) dateBucketCache.set(cacheKey, entry);
  return entry;
}

function extractDimensionKeys({
  rowData,
  column,
  columnId,
  dateGrouping,
  dateDisplayFormat,
  rowHasMeaningfulData,
  sortKeyMap,
  dateBucketCache,
}: {
  rowData: Record<string, unknown>;
  column: ColumnMeta;
  columnId: string;
  dateGrouping?: string;
  dateDisplayFormat?: string;
  rowHasMeaningfulData?: boolean;
  sortKeyMap?: LabelSortKeyMap;
  dateBucketCache?: DateBucketCache;
}): string[] {
  const sourceValue = rowData[columnId];
  const cellProjection = asChartCellProjection(sourceValue);
  const cellPattern = cellProjection?.formatPattern;
  let rawValue = chartCellRawValue(sourceValue, column.dataType);

  const hasDatePattern = typeof cellPattern === 'string' && isDateFormatPattern(cellPattern);
  const hasFormatPattern = typeof cellPattern === 'string' && cellPattern.trim().length > 0;
  const isDateLike = isDateType(column.dataType) || hasDatePattern;

  // Unwrap Univer cell format before date grouping
  if (rawValue && typeof rawValue === 'object' && !Array.isArray(rawValue)) {
    const obj = rawValue as Record<string, unknown>;
    if ('v' in obj) {
      rawValue = (obj.v !== null && obj.v !== undefined) ? obj.v : null;
    } else if ('a' in obj && obj.a && typeof obj.a === 'object' && 'v' in (obj.a as Record<string, unknown>)) {
      const av = (obj.a as Record<string, unknown>).v;
      rawValue = (av !== null && av !== undefined) ? av : null;
    } else {
      // Style-only cell (e.g. { s: { ht: 1 } }) â€” no value
      rawValue = null;
    }
  }

  if (dateGrouping && isDateLike) {
    if (hasMeaningfulCellData(rawValue) && shouldTreatValueAsDateForGrouping(rawValue, hasDatePattern)) {
      const bucket = resolveDateBucket(rawValue, dateGrouping, dateDisplayFormat, dateBucketCache);
      if (bucket) {
        const { sortKey, displayLabel } = bucket;
        if (sortKeyMap) {
          const existingSortKey = sortKeyMap.get(displayLabel);
          if (!existingSortKey || sortKey < existingSortKey) {
            sortKeyMap.set(displayLabel, sortKey);
          }
        }
        rawValue = displayLabel;
      } else if (hasFormatPattern && !hasDatePattern) {
        const formatted = formatCellDisplayValue(chartCellDisplayValue(sourceValue, column.dataType), column.dataType);
        if (formatted) {
          rawValue = formatted;
        }
      }
    } else if (hasFormatPattern && !hasDatePattern) {
      const formatted = formatCellDisplayValue(chartCellDisplayValue(sourceValue, column.dataType), column.dataType);
      if (formatted) {
        rawValue = formatted;
      }
    }
  } else if (hasFormatPattern) {
    // Preserve Excel display format (date/number/currency/time) for chart labels.
    const formatted = formatCellDisplayValue(chartCellDisplayValue(sourceValue, column.dataType), column.dataType);
    if (formatted) {
      rawValue = formatted;
    }
  } else if (typeof rawValue === 'number' && isDateType(column.dataType) && isExcelDateSerial(rawValue)) {
    // Date columns without an explicit Excel pattern still need a readable label.
    const d = excelSerialToJSDate(rawValue);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    rawValue = `${yyyy}-${mm}-${dd}`;
  }

  const extracted = extractCellValue(rawValue);
  const rawKeys = Array.isArray(extracted) ? extracted : [extracted];

  const normalizedKeys = new Set<string>();
  for (let key of rawKeys) {
    if (!key || key === EMPTY_LABEL) {
      if (!(rowHasMeaningfulData ?? hasMeaningfulRowData(rowData))) continue;
      key = EMPTY_LABEL;
    }
    normalizedKeys.add(String(key));
  }

  return Array.from(normalizedKeys);
}

function isDateType(dataType: string): boolean {
  return isDateColumnType(dataType);
}

function bucketValue(bucket: AggregateBucket | undefined, aggregation: string): number {
  if (!bucket) return 0;

  switch (aggregation) {
    case 'sum':
      return bucket.sum;
    case 'avg':
      return bucket.avgCount > 0 ? bucket.sum / bucket.avgCount : 0;
    case 'count':
    default:
      return bucket.count;
  }
}

function getPivotBucket(
  buckets: PivotMetricBuckets,
  rowLabel: string,
  columnLabel: string
): AggregateBucket | undefined {
  return buckets.get(rowLabel)?.get(columnLabel);
}

function getOrCreatePivotBucket(
  buckets: PivotMetricBuckets,
  rowLabel: string,
  columnLabel: string
): AggregateBucket {
  let rowBuckets = buckets.get(rowLabel);
  if (!rowBuckets) {
    rowBuckets = new Map<string, AggregateBucket>();
    buckets.set(rowLabel, rowBuckets);
  }

  let bucket = rowBuckets.get(columnLabel);
  if (!bucket) {
    bucket = { count: 0, sum: 0, avgCount: 0 };
    rowBuckets.set(columnLabel, bucket);
  }

  return bucket;
}

function forEachPivotBucket(
  buckets: PivotMetricBuckets,
  callback: (entry: { rowLabel: string; columnLabel: string; bucket: AggregateBucket }) => void
): void {
  buckets.forEach((rowBuckets, rowLabel) => {
    rowBuckets.forEach((bucket, columnLabel) => {
      callback({ rowLabel, columnLabel, bucket });
    });
  });
}

function roundToTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function parseDateValueForGrouping(dateValue: unknown): Date | null {
  if (dateValue instanceof Date) {
    return Number.isNaN(dateValue.getTime()) ? null : dateValue;
  }

  if (typeof dateValue === 'number') {
    if (!isExcelDateSerial(dateValue)) return null;
    const excelDate = excelSerialToJSDate(dateValue);
    return Number.isNaN(excelDate.getTime()) ? null : excelDate;
  }

  if (typeof dateValue === 'string') {
    const trimmed = dateValue.trim();
    if (!trimmed) return null;

    if (/^[+-]?([0-9]+(\.[0-9]+)?|\.[0-9]+)$/.test(trimmed)) {
      return null;
    }

    return parseKnownDateStringForGrouping(trimmed);
  }

  return null;
}

/**
 * Returns a stable ISO-ish sort key for a given date grouping so that
 * display labels (e.g. "January 2025", "Q2 2025", "Wk 5, 2025") can be
 * sorted in chronological order regardless of their human-readable form.
 *
 * Keys are always zero-padded strings that sort correctly with plain
 * string comparison (<, >).
 *
 * day     → "YYYY-MM-DD"
 * week    → "YYYY-Www" (ISO week: yyyy-W01 … yyyy-W53)
 * month   → "YYYY-MM"
 * quarter → "YYYY-Q1" … "YYYY-Q4"
 * year    → "YYYY"
 */
function formatDateGroupSortKey(dateValue: unknown, grouping: string): string {
  try {
    const date = parseDateValueForGrouping(dateValue);
    if (!date) return '';

    const utcYear = date.getUTCFullYear();
    const utcMonthIdx = date.getUTCMonth();
    const utcMonth = String(utcMonthIdx + 1).padStart(2, '0');
    const utcDay = String(date.getUTCDate()).padStart(2, '0');

    switch (grouping) {
      case 'day':
        return `${utcYear}-${utcMonth}-${utcDay}`;
      case 'week': {
        // Use the Monday-aligned week start (same logic as formatDateGroup)
        const dayOfWeek = date.getUTCDay() || 7;
        const weekStart = new Date(Date.UTC(utcYear, utcMonthIdx, date.getUTCDate() - dayOfWeek + 1));
        const wy = weekStart.getUTCFullYear();
        const wm = String(weekStart.getUTCMonth() + 1).padStart(2, '0');
        const wd = String(weekStart.getUTCDate()).padStart(2, '0');
        return `${wy}-${wm}-${wd}`;
      }
      case 'month':
        return `${utcYear}-${utcMonth}`;
      case 'quarter': {
        const q = Math.ceil((utcMonthIdx + 1) / 3);
        return `${utcYear}-Q${q}`;
      }
      case 'year':
        return `${utcYear}`;
      default:
        return `${utcYear}-${utcMonth}-${utcDay}`;
    }
  } catch {
    return '';
  }
}

function getISOWeekNumber(date: Date): number {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

function formatDateGroup(dateValue: unknown, grouping: string, displayFormat?: string): string {
  try {
    const date = parseDateValueForGrouping(dateValue);
    if (!date) return EMPTY_LABEL;

    // Use UTC getters to avoid timezone shift issues
    const utcYear = date.getUTCFullYear();
    const utcMonthIdx = date.getUTCMonth(); // 0-based
    const utcMonth = String(utcMonthIdx + 1).padStart(2, '0');
    const utcDay = String(date.getUTCDate()).padStart(2, '0');
    const isoDate = `${utcYear}-${utcMonth}-${utcDay}`;

    switch (grouping) {
      case 'day': {
        const fmt = displayFormat || 'YYYY-MM-DD';
        switch (fmt) {
          case 'MMM D': return `${MONTH_NAMES_SHORT[utcMonthIdx]} ${date.getUTCDate()}`;
          case 'MMMM D': return `${MONTH_NAMES_FULL[utcMonthIdx]} ${date.getUTCDate()}`;
          case 'MMM D, YYYY': return `${MONTH_NAMES_SHORT[utcMonthIdx]} ${date.getUTCDate()}, ${utcYear}`;
          case 'D MMM YYYY': return `${date.getUTCDate()} ${MONTH_NAMES_SHORT[utcMonthIdx]} ${utcYear}`;
          default: return isoDate;
        }
      }
      case 'week': {
        const dayOfWeek = date.getUTCDay() || 7;
        const weekStart = new Date(Date.UTC(utcYear, utcMonthIdx, date.getUTCDate() - dayOfWeek + 1));
        const fmt = displayFormat || 'week-iso';
        switch (fmt) {
          case 'week-short': {
            const weekEnd = new Date(weekStart.getTime() + 6 * 86400000);
            const startStr = `${MONTH_NAMES_SHORT[weekStart.getUTCMonth()]} ${weekStart.getUTCDate()}`;
            const endStr = `${MONTH_NAMES_SHORT[weekEnd.getUTCMonth()]} ${weekEnd.getUTCDate()}`;
            return `${startStr} \u2013 ${endStr}`;
          }
          case 'week-num': {
            const wn = getISOWeekNumber(date);
            return `Wk ${wn}, ${utcYear}`;
          }
          default: {
            const wy = weekStart.getUTCFullYear();
            const wm = String(weekStart.getUTCMonth() + 1).padStart(2, '0');
            const wd = String(weekStart.getUTCDate()).padStart(2, '0');
            return `Week of ${wy}-${wm}-${wd}`;
          }
        }
      }
      case 'month': {
        const fmt = displayFormat || 'MMM YYYY';
        switch (fmt) {
          case 'MMM': return MONTH_NAMES_SHORT[utcMonthIdx];
          case 'MMMM': return MONTH_NAMES_FULL[utcMonthIdx];
          case 'MM': return utcMonth;
          case 'MMM YYYY': return `${MONTH_NAMES_SHORT[utcMonthIdx]} ${utcYear}`;
          case 'MMMM YYYY': return `${MONTH_NAMES_FULL[utcMonthIdx]} ${utcYear}`;
          default: return `${utcYear}-${utcMonth}`;
        }
      }
      case 'quarter': {
        const q = Math.ceil((utcMonthIdx + 1) / 3);
        const fmt = displayFormat || 'Qn YYYY';
        switch (fmt) {
          case 'Qn': return `Q${q}`;
          case 'YYYY Qn': return `${utcYear} Q${q}`;
          default: return `Q${q} ${utcYear}`;
        }
      }
      case 'year': {
        const fmt = displayFormat || 'YYYY';
        if (fmt === 'YY') return `'${String(utcYear).slice(-2)}`;
        return `${utcYear}`;
      }
      default:
        return isoDate;
    }
  } catch {
    return EMPTY_LABEL;
  }
}

