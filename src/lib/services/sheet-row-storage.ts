import { and, desc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { UNPLACED_SHEET_ROW_INDEX } from '@/lib/shared/sheet-row-index';
import {
    sheetAlignments,
    sheetBorders,
    sheetCells,
    sheetFills,
    sheetFonts,
    sheetSharedFormulas,
    sheetStyles,
    tableColumns,
    tableRows,
    tables,
} from '@/lib/drizzle/schema';
import { buildContentHash, isRecord } from '@/lib/utils/content-hash';
import { excelSerialToJSDate, isDateFormatPattern } from '@/lib/utils/cell-value';
import {
    buildCellStyleFromStorage,
    decomposeCellStyleForStorage,
    extractCellFormula as extractFormula,
    extractCellFormatPattern as extractFormatPattern,
    extractCellProjectionValue as extractProjectionValue,
    extractCellRecord,
    extractCellStyleRecord,
    normalizeCellTextForColumn,
    rebuildCellPayloadFromStorage,
    splitCellPayloadForStorage,
    type DecomposedCellStyleForStorage,
} from '@/lib/utils/sheet-cell-storage';

interface SheetRowShell {
    id: string;
    rowIndex: number;
    submittedWorkflowIds?: string[] | null;
    submittedAtLatest?: Date | null;
    submittedByLatest?: string | null;
    defaultStyleId?: string | null;
}

interface SyncSheetCellsParams {
    db?: any;
    tableId: string;
    rowId: string;
    rowData: Record<string, unknown>;
}

interface SyncSheetCellsRowInput {
    rowId: string;
    rowData: Record<string, unknown>;
}

interface HydrateSheetRowsParams {
    db?: any;
    tableId: string;
    rows: SheetRowShell[];
    includeStyles?: boolean;
}

export interface TableColumnMapping {
    id: string;
    columnName: string;
    dataType: string;
    defaultStyleId?: string | null;
}

interface ExistingSheetCellRef {
    rowId: string;
    columnId: string;
    formulaSi: string | null;
    sharedFormulaId: string | null;
    styleId: string | null;
}

interface SheetStylePayloadRow {
    id: string;
    numFmtPattern: string | null;
    // Font
    fontBl: number | null;
    fontIt: number | null;
    fontUl: string | null;
    fontUlShow: number | null;
    fontUlFollowFontColor: number | null;
    fontUlColorRgb: string | null;
    fontUlColorTheme: number | null;
    fontUlLineType: number | null;
    fontBblShow: number | null;
    fontBblFollowFontColor: number | null;
    fontBblColorRgb: string | null;
    fontBblColorTheme: number | null;
    fontBblLineType: number | null;
    fontSt: number | null;
    fontStFollowFontColor: number | null;
    fontStColorRgb: string | null;
    fontStColorTheme: number | null;
    fontStLineType: number | null;
    fontOl: number | null;
    fontOlFollowFontColor: number | null;
    fontOlColorRgb: string | null;
    fontOlColorTheme: number | null;
    fontOlLineType: number | null;
    fontFf: string | null;
    fontFs: number | null;
    fontClRgb: string | null;
    fontClTheme: number | null;
    fontScript: string | null;
    // Fill
    fillPatternType: string | null;
    fillFgRgb: string | null;
    fillFgTheme: number | null;
    fillBgRgb: string | null;
    fillBgTheme: number | null;
    // Border — outer
    borderTStyle: string | null;
    borderTColor: string | null;
    borderTColorTheme: number | null;
    borderBStyle: string | null;
    borderBColor: string | null;
    borderBColorTheme: number | null;
    borderLStyle: string | null;
    borderLColor: string | null;
    borderLColorTheme: number | null;
    borderRStyle: string | null;
    borderRColor: string | null;
    borderRColorTheme: number | null;
    // Border — inner
    borderInnerHStyle: string | null;
    borderInnerHColor: string | null;
    borderInnerHColorTheme: number | null;
    borderInnerVStyle: string | null;
    borderInnerVColor: string | null;
    borderInnerVColorTheme: number | null;
    // Border — diagonal
    borderDiagUp: number | null;
    borderDiagDown: number | null;
    borderDiagStyle: string | null;
    borderDiagColor: string | null;
    borderDiagColorTheme: number | null;
    borderTlBrStyle: string | null;
    borderTlBrColor: string | null;
    borderTlBrColorTheme: number | null;
    borderTlBcStyle: string | null;
    borderTlBcColor: string | null;
    borderTlBcColorTheme: number | null;
    borderTlMrStyle: string | null;
    borderTlMrColor: string | null;
    borderTlMrColorTheme: number | null;
    borderBlTrStyle: string | null;
    borderBlTrColor: string | null;
    borderBlTrColorTheme: number | null;
    borderMlTrStyle: string | null;
    borderMlTrColor: string | null;
    borderMlTrColorTheme: number | null;
    borderBcTrStyle: string | null;
    borderBcTrColor: string | null;
    borderBcTrColorTheme: number | null;
    // Alignment
    alignHorizontal: string | null;
    alignVertical: string | null;
    alignWrapText: number | null;
    alignShrinkToFit: number | null;
    alignIndent: number | null;
    alignTextRotation: number | null;
    alignTextRotationVertical: number | null;
    alignTextDirection: number | null;
    alignPadTop: number | null;
    alignPadRight: number | null;
    alignPadBottom: number | null;
    alignPadLeft: number | null;
}

interface HydratedTableRowRecord {
    id: string;
    tableId: string;
    createdAt: Date;
    updatedAt: Date;
    createdBy: string | null;
    assignedTo: string | null;
    data: Record<string, unknown>;
    rowIndex: number;
}

interface CrossTableRowShell extends SheetRowShell {
    tableId: string;
}

export const FALLBACK_SHEET_ROW_INDEX = UNPLACED_SHEET_ROW_INDEX;
const SHEET_CELL_UPSERT_BATCH_SIZE = 500;
const SHEET_STYLE_FRAGMENT_BATCH_SIZE = 2000;
const SHEET_OBSOLETE_DELETE_GROUP_BATCH_SIZE = 200;
const TABLE_ROW_PROJECTION_BATCH_SIZE = 250;

function stripHydratedRowEnvelope(row: Record<string, unknown>): Record<string, unknown> {
    const { id: _id, ...data } = row;
    return data;
}

function isSystemRowKey(key: string): boolean {
    return key.startsWith('_');
}

function normalizeWorkflowIdArray(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return Array.from(new Set(
        value
            .map((item) => (typeof item === 'string' ? item.trim() : ''))
            .filter((item) => item.length > 0)
    ));
}

function normalizeSubmissionTimestamp(value: unknown): string | null {
    if (typeof value !== 'string' || value.trim() === '') {
        return null;
    }

    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function normalizeSubmissionDate(value: unknown): Date | null {
    const normalized = normalizeSubmissionTimestamp(value);
    return normalized ? new Date(normalized) : null;
}

function buildHydratedRowMetadata(params: {
    rowIndex: number;
    submittedWorkflowIds?: unknown;
    submittedAtLatest?: Date | string | null;
    submittedByLatest?: string | null;
}): Record<string, unknown> {
    const workflowIds = normalizeWorkflowIdArray(params.submittedWorkflowIds);
    const submittedAtLatest = params.submittedAtLatest instanceof Date
        ? params.submittedAtLatest
        : normalizeSubmissionDate(params.submittedAtLatest);
    const metadata: Record<string, unknown> = {
        _rowIndex: params.rowIndex,
    };

    if (workflowIds.length > 0) {
        metadata._submittedWorkflowIds = workflowIds;
    }

    const submittedAtIso = submittedAtLatest?.toISOString()
        ?? null;
    if (submittedAtIso) {
        metadata._submittedAt = submittedAtIso;
    }

    const submittedBy = typeof params.submittedByLatest === 'string' && params.submittedByLatest.trim() !== ''
        ? params.submittedByLatest
        : null;
    if (submittedBy) {
        metadata._submittedBy = submittedBy;
    }

    return metadata;
}

export function buildSheetRowShell(params: {
    id: string;
    rowIndex?: number | null;
    sortKey?: number | null;
    submittedWorkflowIds?: string[] | null;
    submittedAtLatest?: Date | null;
    submittedByLatest?: string | null;
    defaultStyleId?: string | null;
}): SheetRowShell {
    const rowIndex = typeof params.rowIndex === 'number' && Number.isFinite(params.rowIndex) && params.rowIndex > 0
        ? params.rowIndex
        : getResolvedRowOrder({
            sortKey: params.sortKey,
            fallback: FALLBACK_SHEET_ROW_INDEX,
        });

    return {
        id: params.id,
        rowIndex,
        submittedWorkflowIds: params.submittedWorkflowIds ?? [],
        submittedAtLatest: params.submittedAtLatest ?? null,
        submittedByLatest: params.submittedByLatest ?? null,
        defaultStyleId: params.defaultStyleId ?? null,
    };
}

export function getResolvedRowOrder(params: {
    sortKey?: number | null;
    fallback?: number;
}): number {
    if (typeof params.sortKey === 'number' && Number.isFinite(params.sortKey) && params.sortKey > 0) {
        return params.sortKey;
    }

    return params.fallback ?? FALLBACK_SHEET_ROW_INDEX;
}

export function buildTableRowOrderExpression(
    fallback = FALLBACK_SHEET_ROW_INDEX
) {
    return sql<number>`COALESCE(NULLIF(${tableRows.sortKey}, 0), ${fallback})`;
}

/**
 * Serialize operations that allocate or shift visual row positions for one
 * table. Call this from inside a database transaction before reading or
 * changing sort keys.
 */
export async function lockTableRowPositions(db: any, tableId: string): Promise<void> {
    await db.execute(sql`
        SELECT pg_advisory_xact_lock(
            hashtext('sheetconnect:table-row-positions'),
            hashtext(${tableId})
        )
    `);
}

function hasMeaningfulSupplementalPayload(cellData: unknown): boolean {
    const record = extractCellRecord(cellData);
    if (!record) {
        return false;
    }

    if (extractFormula(cellData)) return true;
    if (extractFormatPattern(cellData)) return true;

    if (record.p !== undefined && record.p !== null) return true;
    if (typeof record.si === 'string' && record.si.trim() !== '') return true;
    if (record.ref !== undefined && record.ref !== null) return true;
    if (record.xf !== undefined && record.xf !== null) return true;
    const styleRecord = extractCellStyleRecord(cellData);
    if (styleRecord && Object.keys(styleRecord).length > 0) return true;
    return false;
}

function hasMeaningfulStoredCell(cellData: unknown): boolean {
    if (cellData === null || cellData === undefined) {
        return false;
    }

    if (typeof cellData === 'string') {
        return cellData.trim() !== '';
    }

    if (typeof cellData === 'number' || typeof cellData === 'boolean') {
        return true;
    }

    if (Array.isArray(cellData)) {
        return cellData.some((item) => hasMeaningfulStoredCell(item));
    }

    if (!isRecord(cellData)) {
        return true;
    }

    const rawValue = extractProjectionValue(cellData);
    if (rawValue !== cellData && hasMeaningfulStoredCell(rawValue)) {
        return true;
    }

    return hasMeaningfulSupplementalPayload(cellData);
}

function buildSearchTokens(value: unknown): string[] {
    if (value === null || value === undefined) return [];
    if (typeof value === 'string') {
        const trimmed = value.trim();
        return trimmed ? [trimmed] : [];
    }
    if (typeof value === 'number') {
        return Number.isFinite(value) ? [String(value)] : [];
    }
    if (typeof value === 'boolean') {
        return [value ? 'Yes' : 'No'];
    }
    if (Array.isArray(value)) {
        return value.flatMap((item) => buildSearchTokens(item));
    }
    if (!isRecord(value)) {
        return [String(value)];
    }

    const extractedValue = extractProjectionValue(value);
    if (extractedValue !== value) {
        return buildSearchTokens(extractedValue);
    }

    if (typeof value.label === 'string') return buildSearchTokens(value.label);
    if (typeof value.name === 'string') return buildSearchTokens(value.name);
    if ('value' in value) return buildSearchTokens(value.value);

    return Object.entries(value)
        .filter(([key]) => !key.startsWith('_') && !['s', 'p', 'f', 'si', 'ref', 'xf', 'custom', 't'].includes(key))
        .flatMap(([, child]) => buildSearchTokens(child));
}

function computeSubmittedWorkflowIds(rowData: Record<string, unknown>): string[] {
    const explicitIds = normalizeWorkflowIdArray(rowData._submittedWorkflowIds);
    if (explicitIds.length > 0) {
        return explicitIds;
    }
    return [];
}

function computeSubmittedAtLatest(rowData: Record<string, unknown>, createdAt: Date): Date {
    const parsed = normalizeSubmissionDate(rowData._submittedAt);
    if (parsed) {
        return parsed;
    }

    return createdAt;
}

function computeSubmittedByLatest(rowData: Record<string, unknown>): string | null {
    return typeof rowData._submittedBy === 'string' && rowData._submittedBy.trim() !== ''
        ? rowData._submittedBy
        : null;
}

function computeHasMeaningfulData(rowData: Record<string, unknown>): boolean {
    return Object.entries(rowData).some(([key, value]) => {
        if (isSystemRowKey(key)) {
            return false;
        }

        return extractFormula(value) !== null || buildSearchTokens(value).length > 0;
    });
}

function normalizeColumnDataType(dataType: string | null | undefined): string {
    return typeof dataType === 'string' ? dataType.trim().toLowerCase() : '';
}

function isDateLikeColumnDataType(dataType: string | null | undefined): boolean {
    const normalized = normalizeColumnDataType(dataType);
    return normalized === 'date'
        || normalized === 'datetime'
        || normalized === 'created_at'
        || normalized === 'updated_at'
        || normalized === 'createdat'
        || normalized === 'updatedat';
}

function toDateProjection(
    value: unknown,
    pattern: string | null,
    columnDataType?: string | null
): Date | null {
    const shouldTreatValueAsDate = isDateLikeColumnDataType(columnDataType)
        || Boolean(pattern && isDateFormatPattern(pattern));

    if (!shouldTreatValueAsDate) {
        return null;
    }

    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return value;
    }

    if (typeof value === 'number') {
        try {
            const jsDate = excelSerialToJSDate(value);
            return Number.isNaN(jsDate.getTime()) ? null : jsDate;
        } catch {
            return null;
        }
    }

    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed) {
            return null;
        }

        const numericCandidate = Number(trimmed);
        if (Number.isFinite(numericCandidate)) {
            try {
                const jsDate = excelSerialToJSDate(numericCandidate);
                return Number.isNaN(jsDate.getTime()) ? null : jsDate;
            } catch {
                return null;
            }
        }

        const parsed = new Date(trimmed);
        return Number.isNaN(parsed.getTime()) ? null : parsed;
    }

    return null;
}

function normalizeIndexedText(value: string): string | null {
    const normalized = value.replace(/\s+/g, ' ').trim();
    return normalized ? normalized : null;
}

function computeSearchDocument(rowData: Record<string, unknown>): string {
    const tokens = Object.entries(rowData)
        .filter(([key]) => !isSystemRowKey(key))
        .flatMap(([, value]) => buildSearchTokens(value))
        .map((value) => normalizeIndexedText(value))
        .filter((value): value is string => typeof value === 'string' && value.length > 0);

    return normalizeIndexedText(Array.from(new Set(tokens)).join(' ')) ?? '';
}

function buildTableRowProjectionUpdate(params: {
    rowData: Record<string, unknown>;
    createdAt: Date;
    updatedAt?: Date;
}) {
    return {
        submittedWorkflowIds: computeSubmittedWorkflowIds(params.rowData),
        submittedAtLatest: computeSubmittedAtLatest(params.rowData, params.createdAt),
        submittedByLatest: computeSubmittedByLatest(params.rowData),
        hasMeaningfulData: computeHasMeaningfulData(params.rowData),
        searchDocument: computeSearchDocument(params.rowData),
        ...(params.updatedAt ? { updatedAt: params.updatedAt } : {}),
    };
}

function toNumberProjection(
    value: unknown,
    pattern: string | null,
    columnDataType?: string | null
): number | null {
    if (isDateLikeColumnDataType(columnDataType) || (pattern && isDateFormatPattern(pattern))) {
        return null;
    }

    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null;
    }

    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed) return null;
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : null;
    }

    return null;
}

function toBoolProjection(value: unknown): boolean | null {
    if (typeof value === 'boolean') {
        return value;
    }

    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === 'true') return true;
        if (normalized === 'false') return false;
    }

    return null;
}

interface SparseCellProjection {
    tableId: string;
    rowId: string;
    columnId: string;
    textValue: string | null;
    valueType: number | null;
    richTextJsonb: unknown;
    numberValue: number | null;
    dateValue: Date | null;
    boolValue: boolean | null;
    formatPattern: string | null;
    formula: string | null;
    formulaSi: string | null;
    formulaRefJsonb: unknown;
    formulaXfJsonb: unknown;
    sharedFormulaId: string | null;
    updatedAt: Date;
    styleId: string | null;
    styleFragments: DecomposedCellStyleForStorage | null;
}

function buildSheetStyleHash(params: {
    fontHash?: string | null;
    fillHash?: string | null;
    borderHash?: string | null;
    alignmentHash?: string | null;
    numFmtPattern?: string | null;
}): string {
    return buildContentHash({
        fontHash: params.fontHash ?? null,
        fillHash: params.fillHash ?? null,
        borderHash: params.borderHash ?? null,
        alignmentHash: params.alignmentHash ?? null,
        numFmtPattern: params.numFmtPattern ?? null,
    });
}

async function insertHashedRowsInChunks(params: {
    db: any;
    table: any;
    rows: any[];
    hashColumn: any;
    batchSize?: number;
}): Promise<void> {
    if (params.rows.length === 0) {
        return;
    }

    const batchSize = params.batchSize ?? SHEET_CELL_UPSERT_BATCH_SIZE;
    for (const values of chunkValues(params.rows, batchSize)) {
        await params.db
            .insert(params.table)
            .values(values)
            .onConflictDoNothing({
                target: [params.hashColumn],
            });
    }
}

async function loadIdMapByHash(params: {
    db: any;
    table: any;
    hashColumn: any;
    hashes: string[];
    batchSize?: number;
}): Promise<Map<string, string>> {
    const idMap = new Map<string, string>();
    const batchSize = params.batchSize ?? SHEET_CELL_UPSERT_BATCH_SIZE;

    for (const hashChunk of chunkValues(params.hashes, batchSize)) {
        const rows = await params.db
            .select({
                id: params.table.id,
                hash: params.hashColumn,
            })
            .from(params.table)
            .where(inArray(params.hashColumn, hashChunk)) as Array<{ id: string; hash: string }>;

        rows.forEach((row) => {
            if (row?.hash && row?.id) {
                idMap.set(row.hash, row.id);
            }
        });
    }

    return idMap;
}

async function resolveSheetStyleIdsForProjections(params: {
    db: any;
    projections: SparseCellProjection[];
}): Promise<void> {
    if (params.projections.length === 0) {
        return;
    }

    const uniqueFonts = new Map<string, typeof sheetFonts.$inferInsert>();
    const uniqueFills = new Map<string, typeof sheetFills.$inferInsert>();
    const uniqueBorders = new Map<string, typeof sheetBorders.$inferInsert>();
    const uniqueAlignments = new Map<string, typeof sheetAlignments.$inferInsert>();
    let hasAnyComposedStyle = false;

    for (const projection of params.projections) {
        const styleFragments = projection.styleFragments;
        if (styleFragments?.style) {
            hasAnyComposedStyle = true;
        }
        if (styleFragments?.font) {
            uniqueFonts.set(styleFragments.font.hash, {
                hash: styleFragments.font.hash,
                bl: styleFragments.font.bl,
                it: styleFragments.font.it,
                ul: styleFragments.font.ul,
                ulShow: styleFragments.font.ulShow,
                ulFollowFontColor: styleFragments.font.ulFollowFontColor,
                ulColorRgb: styleFragments.font.ulColorRgb,
                ulColorTheme: styleFragments.font.ulColorTheme,
                ulLineType: styleFragments.font.ulLineType,
                bblShow: styleFragments.font.bblShow,
                bblFollowFontColor: styleFragments.font.bblFollowFontColor,
                bblColorRgb: styleFragments.font.bblColorRgb,
                bblColorTheme: styleFragments.font.bblColorTheme,
                bblLineType: styleFragments.font.bblLineType,
                st: styleFragments.font.st,
                stFollowFontColor: styleFragments.font.stFollowFontColor,
                stColorRgb: styleFragments.font.stColorRgb,
                stColorTheme: styleFragments.font.stColorTheme,
                stLineType: styleFragments.font.stLineType,
                ol: styleFragments.font.ol,
                olFollowFontColor: styleFragments.font.olFollowFontColor,
                olColorRgb: styleFragments.font.olColorRgb,
                olColorTheme: styleFragments.font.olColorTheme,
                olLineType: styleFragments.font.olLineType,
                ff: styleFragments.font.ff,
                fs: styleFragments.font.fs,
                clRgb: styleFragments.font.clRgb,
                clTheme: styleFragments.font.clTheme,
                script: styleFragments.font.script,
            });
        }
        if (styleFragments?.fill) {
            uniqueFills.set(styleFragments.fill.hash, {
                hash: styleFragments.fill.hash,
                patternType: styleFragments.fill.patternType,
                fgRgb: styleFragments.fill.fgRgb,
                fgTheme: styleFragments.fill.fgTheme,
                bgRgb: styleFragments.fill.bgRgb,
                bgTheme: styleFragments.fill.bgTheme,
            });
        }
        if (styleFragments?.border) {
            uniqueBorders.set(styleFragments.border.hash, {
                hash: styleFragments.border.hash,
                tStyle: styleFragments.border.tStyle,
                tColor: styleFragments.border.tColor,
                tColorTheme: styleFragments.border.tColorTheme,
                bStyle: styleFragments.border.bStyle,
                bColor: styleFragments.border.bColor,
                bColorTheme: styleFragments.border.bColorTheme,
                lStyle: styleFragments.border.lStyle,
                lColor: styleFragments.border.lColor,
                lColorTheme: styleFragments.border.lColorTheme,
                rStyle: styleFragments.border.rStyle,
                rColor: styleFragments.border.rColor,
                rColorTheme: styleFragments.border.rColorTheme,
                innerHStyle: styleFragments.border.innerHStyle,
                innerHColor: styleFragments.border.innerHColor,
                innerHColorTheme: styleFragments.border.innerHColorTheme,
                innerVStyle: styleFragments.border.innerVStyle,
                innerVColor: styleFragments.border.innerVColor,
                innerVColorTheme: styleFragments.border.innerVColorTheme,
                diagUp: styleFragments.border.diagUp,
                diagDown: styleFragments.border.diagDown,
                diagStyle: styleFragments.border.diagStyle,
                diagColor: styleFragments.border.diagColor,
                diagColorTheme: styleFragments.border.diagColorTheme,
                tlBrStyle: styleFragments.border.tlBrStyle,
                tlBrColor: styleFragments.border.tlBrColor,
                tlBrColorTheme: styleFragments.border.tlBrColorTheme,
                tlBcStyle: styleFragments.border.tlBcStyle,
                tlBcColor: styleFragments.border.tlBcColor,
                tlBcColorTheme: styleFragments.border.tlBcColorTheme,
                tlMrStyle: styleFragments.border.tlMrStyle,
                tlMrColor: styleFragments.border.tlMrColor,
                tlMrColorTheme: styleFragments.border.tlMrColorTheme,
                blTrStyle: styleFragments.border.blTrStyle,
                blTrColor: styleFragments.border.blTrColor,
                blTrColorTheme: styleFragments.border.blTrColorTheme,
                mlTrStyle: styleFragments.border.mlTrStyle,
                mlTrColor: styleFragments.border.mlTrColor,
                mlTrColorTheme: styleFragments.border.mlTrColorTheme,
                bcTrStyle: styleFragments.border.bcTrStyle,
                bcTrColor: styleFragments.border.bcTrColor,
                bcTrColorTheme: styleFragments.border.bcTrColorTheme,
            });
        }
        if (styleFragments?.alignment) {
            uniqueAlignments.set(styleFragments.alignment.hash, {
                hash: styleFragments.alignment.hash,
                horizontal: styleFragments.alignment.horizontal,
                vertical: styleFragments.alignment.vertical,
                wrapText: styleFragments.alignment.wrapText,
                shrinkToFit: styleFragments.alignment.shrinkToFit,
                indent: styleFragments.alignment.indent,
                textRotation: styleFragments.alignment.textRotation,
                textRotationVertical: styleFragments.alignment.textRotationVertical,
                textDirection: styleFragments.alignment.textDirection,
                padTop: styleFragments.alignment.padTop,
                padRight: styleFragments.alignment.padRight,
                padBottom: styleFragments.alignment.padBottom,
                padLeft: styleFragments.alignment.padLeft,
            });
        }
    }

    if (!hasAnyComposedStyle) {
        params.projections.forEach((projection) => {
            projection.styleId = null;
        });
        return;
    }

    await Promise.all([
        insertHashedRowsInChunks({
            db: params.db,
            table: sheetFonts,
            rows: Array.from(uniqueFonts.values()),
            hashColumn: sheetFonts.hash,
            batchSize: SHEET_STYLE_FRAGMENT_BATCH_SIZE,
        }),
        insertHashedRowsInChunks({
            db: params.db,
            table: sheetFills,
            rows: Array.from(uniqueFills.values()),
            hashColumn: sheetFills.hash,
            batchSize: SHEET_STYLE_FRAGMENT_BATCH_SIZE,
        }),
        insertHashedRowsInChunks({
            db: params.db,
            table: sheetBorders,
            rows: Array.from(uniqueBorders.values()),
            hashColumn: sheetBorders.hash,
            batchSize: SHEET_STYLE_FRAGMENT_BATCH_SIZE,
        }),
        insertHashedRowsInChunks({
            db: params.db,
            table: sheetAlignments,
            rows: Array.from(uniqueAlignments.values()),
            hashColumn: sheetAlignments.hash,
            batchSize: SHEET_STYLE_FRAGMENT_BATCH_SIZE,
        }),
    ]);

    const [fontIdsByHash, fillIdsByHash, borderIdsByHash, alignmentIdsByHash] = await Promise.all([
        loadIdMapByHash({
            db: params.db,
            table: sheetFonts,
            hashColumn: sheetFonts.hash,
            hashes: Array.from(uniqueFonts.keys()),
            batchSize: SHEET_STYLE_FRAGMENT_BATCH_SIZE,
        }),
        loadIdMapByHash({
            db: params.db,
            table: sheetFills,
            hashColumn: sheetFills.hash,
            hashes: Array.from(uniqueFills.keys()),
            batchSize: SHEET_STYLE_FRAGMENT_BATCH_SIZE,
        }),
        loadIdMapByHash({
            db: params.db,
            table: sheetBorders,
            hashColumn: sheetBorders.hash,
            hashes: Array.from(uniqueBorders.keys()),
            batchSize: SHEET_STYLE_FRAGMENT_BATCH_SIZE,
        }),
        loadIdMapByHash({
            db: params.db,
            table: sheetAlignments,
            hashColumn: sheetAlignments.hash,
            hashes: Array.from(uniqueAlignments.keys()),
            batchSize: SHEET_STYLE_FRAGMENT_BATCH_SIZE,
        }),
    ]);

    const uniqueStyles = new Map<string, typeof sheetStyles.$inferInsert>();
    const resolvedStylesByProjection = new Map<SparseCellProjection, {
        fontId: string | null;
        fillId: string | null;
        borderId: string | null;
        alignmentId: string | null;
        styleHash: string;
    }>();

    for (const projection of params.projections) {
        const styleFragments = projection.styleFragments?.style;
        if (!styleFragments) {
            projection.styleId = null;
            continue;
        }

        const fontId = styleFragments.fontHash
            ? fontIdsByHash.get(styleFragments.fontHash) ?? null
            : null;
        const fillId = styleFragments.fillHash
            ? fillIdsByHash.get(styleFragments.fillHash) ?? null
            : null;
        const borderId = styleFragments.borderHash
            ? borderIdsByHash.get(styleFragments.borderHash) ?? null
            : null;
        const alignmentId = styleFragments.alignmentHash
            ? alignmentIdsByHash.get(styleFragments.alignmentHash) ?? null
            : null;
        const styleHash = buildSheetStyleHash({
            fontHash: styleFragments.fontHash,
            fillHash: styleFragments.fillHash,
            borderHash: styleFragments.borderHash,
            alignmentHash: styleFragments.alignmentHash,
            numFmtPattern: styleFragments.numFmtPattern,
        });

        resolvedStylesByProjection.set(projection, {
            fontId,
            fillId,
            borderId,
            alignmentId,
            styleHash,
        });
        uniqueStyles.set(styleHash, {
            hash: styleHash,
            fontId,
            fillId,
            borderId,
            alignmentId,
            numFmtPattern: styleFragments.numFmtPattern,
        });
    }

    await insertHashedRowsInChunks({
        db: params.db,
        table: sheetStyles,
        rows: Array.from(uniqueStyles.values()),
        hashColumn: sheetStyles.hash,
        batchSize: SHEET_STYLE_FRAGMENT_BATCH_SIZE,
    });

    const styleIdsByHash = await loadIdMapByHash({
        db: params.db,
        table: sheetStyles,
        hashColumn: sheetStyles.hash,
        hashes: Array.from(uniqueStyles.keys()),
        batchSize: SHEET_STYLE_FRAGMENT_BATCH_SIZE,
    });

    for (const projection of params.projections) {
        const resolvedStyle = resolvedStylesByProjection.get(projection);
        if (!resolvedStyle) {
            projection.styleId = null;
            continue;
        }

        projection.styleId = styleIdsByHash.get(resolvedStyle.styleHash) ?? null;
    }
}

async function loadSheetStylePayloads(params: {
    db: any;
    styleIds: string[];
}): Promise<Map<string, Record<string, unknown>>> {
    if (params.styleIds.length === 0) {
        return new Map<string, Record<string, unknown>>();
    }

    const rows: SheetStylePayloadRow[] = [];
    for (const styleIdChunk of chunkValues(params.styleIds, SHEET_CELL_UPSERT_BATCH_SIZE)) {
        const chunkRows = await params.db
            .select({
                id: sheetStyles.id,
                numFmtPattern: sheetStyles.numFmtPattern,
                // Font
                fontBl: sheetFonts.bl,
                fontIt: sheetFonts.it,
                fontUl: sheetFonts.ul,
                fontUlShow: sheetFonts.ulShow,
                fontUlFollowFontColor: sheetFonts.ulFollowFontColor,
                fontUlColorRgb: sheetFonts.ulColorRgb,
                fontUlColorTheme: sheetFonts.ulColorTheme,
                fontUlLineType: sheetFonts.ulLineType,
                fontBblShow: sheetFonts.bblShow,
                fontBblFollowFontColor: sheetFonts.bblFollowFontColor,
                fontBblColorRgb: sheetFonts.bblColorRgb,
                fontBblColorTheme: sheetFonts.bblColorTheme,
                fontBblLineType: sheetFonts.bblLineType,
                fontSt: sheetFonts.st,
                fontStFollowFontColor: sheetFonts.stFollowFontColor,
                fontStColorRgb: sheetFonts.stColorRgb,
                fontStColorTheme: sheetFonts.stColorTheme,
                fontStLineType: sheetFonts.stLineType,
                fontOl: sheetFonts.ol,
                fontOlFollowFontColor: sheetFonts.olFollowFontColor,
                fontOlColorRgb: sheetFonts.olColorRgb,
                fontOlColorTheme: sheetFonts.olColorTheme,
                fontOlLineType: sheetFonts.olLineType,
                fontFf: sheetFonts.ff,
                fontFs: sheetFonts.fs,
                fontClRgb: sheetFonts.clRgb,
                fontClTheme: sheetFonts.clTheme,
                fontScript: sheetFonts.script,
                // Fill
                fillPatternType: sheetFills.patternType,
                fillFgRgb: sheetFills.fgRgb,
                fillFgTheme: sheetFills.fgTheme,
                fillBgRgb: sheetFills.bgRgb,
                fillBgTheme: sheetFills.bgTheme,
                // Border — outer
                borderTStyle: sheetBorders.tStyle,
                borderTColor: sheetBorders.tColor,
                borderTColorTheme: sheetBorders.tColorTheme,
                borderBStyle: sheetBorders.bStyle,
                borderBColor: sheetBorders.bColor,
                borderBColorTheme: sheetBorders.bColorTheme,
                borderLStyle: sheetBorders.lStyle,
                borderLColor: sheetBorders.lColor,
                borderLColorTheme: sheetBorders.lColorTheme,
                borderRStyle: sheetBorders.rStyle,
                borderRColor: sheetBorders.rColor,
                borderRColorTheme: sheetBorders.rColorTheme,
                // Border — inner
                borderInnerHStyle: sheetBorders.innerHStyle,
                borderInnerHColor: sheetBorders.innerHColor,
                borderInnerHColorTheme: sheetBorders.innerHColorTheme,
                borderInnerVStyle: sheetBorders.innerVStyle,
                borderInnerVColor: sheetBorders.innerVColor,
                borderInnerVColorTheme: sheetBorders.innerVColorTheme,
                // Border — diagonal
                borderDiagUp: sheetBorders.diagUp,
                borderDiagDown: sheetBorders.diagDown,
                borderDiagStyle: sheetBorders.diagStyle,
                borderDiagColor: sheetBorders.diagColor,
                borderDiagColorTheme: sheetBorders.diagColorTheme,
                borderTlBrStyle: sheetBorders.tlBrStyle,
                borderTlBrColor: sheetBorders.tlBrColor,
                borderTlBrColorTheme: sheetBorders.tlBrColorTheme,
                borderTlBcStyle: sheetBorders.tlBcStyle,
                borderTlBcColor: sheetBorders.tlBcColor,
                borderTlBcColorTheme: sheetBorders.tlBcColorTheme,
                borderTlMrStyle: sheetBorders.tlMrStyle,
                borderTlMrColor: sheetBorders.tlMrColor,
                borderTlMrColorTheme: sheetBorders.tlMrColorTheme,
                borderBlTrStyle: sheetBorders.blTrStyle,
                borderBlTrColor: sheetBorders.blTrColor,
                borderBlTrColorTheme: sheetBorders.blTrColorTheme,
                borderMlTrStyle: sheetBorders.mlTrStyle,
                borderMlTrColor: sheetBorders.mlTrColor,
                borderMlTrColorTheme: sheetBorders.mlTrColorTheme,
                borderBcTrStyle: sheetBorders.bcTrStyle,
                borderBcTrColor: sheetBorders.bcTrColor,
                borderBcTrColorTheme: sheetBorders.bcTrColorTheme,
                // Alignment
                alignHorizontal: sheetAlignments.horizontal,
                alignVertical: sheetAlignments.vertical,
                alignWrapText: sheetAlignments.wrapText,
                alignShrinkToFit: sheetAlignments.shrinkToFit,
                alignIndent: sheetAlignments.indent,
                alignTextRotation: sheetAlignments.textRotation,
                alignTextRotationVertical: sheetAlignments.textRotationVertical,
                alignTextDirection: sheetAlignments.textDirection,
                alignPadTop: sheetAlignments.padTop,
                alignPadRight: sheetAlignments.padRight,
                alignPadBottom: sheetAlignments.padBottom,
                alignPadLeft: sheetAlignments.padLeft,
            })
            .from(sheetStyles)
            .leftJoin(sheetFonts, eq(sheetStyles.fontId, sheetFonts.id))
            .leftJoin(sheetFills, eq(sheetStyles.fillId, sheetFills.id))
            .leftJoin(sheetBorders, eq(sheetStyles.borderId, sheetBorders.id))
            .leftJoin(sheetAlignments, eq(sheetStyles.alignmentId, sheetAlignments.id))
            .where(inArray(sheetStyles.id, styleIdChunk)) as SheetStylePayloadRow[];

        rows.push(...chunkRows);
    }

    const styleMap = new Map<string, Record<string, unknown>>();
    rows.forEach((row) => {
        const style = buildCellStyleFromStorage({
            font: {
                bl: row.fontBl,
                it: row.fontIt,
                ul: row.fontUl,
                ulShow: row.fontUlShow,
                ulFollowFontColor: row.fontUlFollowFontColor,
                ulColorRgb: row.fontUlColorRgb,
                ulColorTheme: row.fontUlColorTheme,
                ulLineType: row.fontUlLineType,
                bblShow: row.fontBblShow,
                bblFollowFontColor: row.fontBblFollowFontColor,
                bblColorRgb: row.fontBblColorRgb,
                bblColorTheme: row.fontBblColorTheme,
                bblLineType: row.fontBblLineType,
                st: row.fontSt,
                stFollowFontColor: row.fontStFollowFontColor,
                stColorRgb: row.fontStColorRgb,
                stColorTheme: row.fontStColorTheme,
                stLineType: row.fontStLineType,
                ol: row.fontOl,
                olFollowFontColor: row.fontOlFollowFontColor,
                olColorRgb: row.fontOlColorRgb,
                olColorTheme: row.fontOlColorTheme,
                olLineType: row.fontOlLineType,
                ff: row.fontFf,
                fs: row.fontFs,
                clRgb: row.fontClRgb,
                clTheme: row.fontClTheme,
                script: row.fontScript,
            },
            fill: {
                patternType: row.fillPatternType,
                fgRgb: row.fillFgRgb,
                fgTheme: row.fillFgTheme,
                bgRgb: row.fillBgRgb,
                bgTheme: row.fillBgTheme,
            },
            border: {
                tStyle: row.borderTStyle,
                tColor: row.borderTColor,
                tColorTheme: row.borderTColorTheme,
                bStyle: row.borderBStyle,
                bColor: row.borderBColor,
                bColorTheme: row.borderBColorTheme,
                lStyle: row.borderLStyle,
                lColor: row.borderLColor,
                lColorTheme: row.borderLColorTheme,
                rStyle: row.borderRStyle,
                rColor: row.borderRColor,
                rColorTheme: row.borderRColorTheme,
                innerHStyle: row.borderInnerHStyle,
                innerHColor: row.borderInnerHColor,
                innerHColorTheme: row.borderInnerHColorTheme,
                innerVStyle: row.borderInnerVStyle,
                innerVColor: row.borderInnerVColor,
                innerVColorTheme: row.borderInnerVColorTheme,
                diagUp: row.borderDiagUp,
                diagDown: row.borderDiagDown,
                diagStyle: row.borderDiagStyle,
                diagColor: row.borderDiagColor,
                diagColorTheme: row.borderDiagColorTheme,
                tlBrStyle: row.borderTlBrStyle,
                tlBrColor: row.borderTlBrColor,
                tlBrColorTheme: row.borderTlBrColorTheme,
                tlBcStyle: row.borderTlBcStyle,
                tlBcColor: row.borderTlBcColor,
                tlBcColorTheme: row.borderTlBcColorTheme,
                tlMrStyle: row.borderTlMrStyle,
                tlMrColor: row.borderTlMrColor,
                tlMrColorTheme: row.borderTlMrColorTheme,
                blTrStyle: row.borderBlTrStyle,
                blTrColor: row.borderBlTrColor,
                blTrColorTheme: row.borderBlTrColorTheme,
                mlTrStyle: row.borderMlTrStyle,
                mlTrColor: row.borderMlTrColor,
                mlTrColorTheme: row.borderMlTrColorTheme,
                bcTrStyle: row.borderBcTrStyle,
                bcTrColor: row.borderBcTrColor,
                bcTrColorTheme: row.borderBcTrColorTheme,
            },
            alignment: {
                horizontal: row.alignHorizontal,
                vertical: row.alignVertical,
                wrapText: row.alignWrapText,
                shrinkToFit: row.alignShrinkToFit,
                indent: row.alignIndent,
                textRotation: row.alignTextRotation,
                textRotationVertical: row.alignTextRotationVertical,
                textDirection: row.alignTextDirection,
                padTop: row.alignPadTop,
                padRight: row.alignPadRight,
                padBottom: row.alignPadBottom,
                padLeft: row.alignPadLeft,
            },
            numFmtPattern: row.numFmtPattern,
        });

        if (style) {
            styleMap.set(row.id, style);
        }
    });

    return styleMap;
}

function buildSparseCellProjection(params: {
    tableId: string;
    rowId: string;
    columnId: string;
    columnName?: string | null;
    columnDataType?: string | null;
    rawValue: unknown;
}): SparseCellProjection {
    const projectionValue = extractProjectionValue(params.rawValue);
    const formatPattern = extractFormatPattern(params.rawValue);
    const formula = extractFormula(params.rawValue);
    const {
        textValue,
        valueType,
        richTextJsonb,
        formulaSi,
        formulaRefJsonb,
        formulaXfJsonb,
    } = splitCellPayloadForStorage(params.rawValue);
    const styleFragments = decomposeCellStyleForStorage(params.rawValue);
    const normalizedCell = normalizeCellTextForColumn({
        textValue,
        valueType,
        columnName: params.columnName,
        columnDataType: params.columnDataType,
        formatPattern,
    });

    return {
        tableId: params.tableId,
        rowId: params.rowId,
        columnId: params.columnId,
        textValue: normalizedCell.textValue,
        valueType: normalizedCell.valueType,
        richTextJsonb,
        numberValue: toNumberProjection(projectionValue, formatPattern, params.columnDataType),
        dateValue: toDateProjection(projectionValue, formatPattern, params.columnDataType),
        boolValue: toBoolProjection(projectionValue),
        formatPattern,
        formula,
        formulaSi,
        formulaRefJsonb,
        formulaXfJsonb,
        sharedFormulaId: null,
        updatedAt: new Date(),
        styleId: null,
        styleFragments,
    };
}

export async function getTableColumnMappings(
    tableId: string,
    db?: any
): Promise<TableColumnMapping[]> {
    const database = db ?? getDrizzleDB();

    return database
        .select({
            id: tableColumns.id,
            columnName: tableColumns.columnName,
            dataType: tableColumns.dataType,
            defaultStyleId: tableColumns.defaultStyleId,
        })
        .from(tableColumns)
        .where(eq(tableColumns.tableId, tableId)) as Promise<TableColumnMapping[]>;
}

function buildDesiredSparseCellsForRow(params: {
    tableId: string;
    rowId: string;
    rowData: Record<string, unknown>;
    columnsByName: Map<string, TableColumnMapping>;
    columnsById: Map<string, TableColumnMapping>;
}): Map<string, ReturnType<typeof buildSparseCellProjection>> {
    const desiredCells = new Map<string, ReturnType<typeof buildSparseCellProjection>>();

    for (const [key, value] of Object.entries(params.rowData)) {
        if (isSystemRowKey(key)) {
            continue;
        }

        const column = params.columnsByName.get(key) ?? params.columnsById.get(key);
        if (!column || !hasMeaningfulStoredCell(value)) {
            continue;
        }

        desiredCells.set(column.id, buildSparseCellProjection({
            tableId: params.tableId,
            rowId: params.rowId,
            columnId: column.id,
            columnName: column.columnName,
            columnDataType: column.dataType,
            rawValue: value,
        }));
    }

    return desiredCells;
}

function chunkValues<T>(values: T[], size: number): T[][] {
    if (values.length === 0) {
        return [];
    }

    const chunkSize = Math.max(1, Math.floor(size));
    const chunks: T[][] = [];

    for (let index = 0; index < values.length; index += chunkSize) {
        chunks.push(values.slice(index, index + chunkSize));
    }

    return chunks;
}

function normalizeReferencedIds(
    values: Array<string | null | undefined> | undefined
): string[] | undefined {
    if (values === undefined) {
        return undefined;
    }

    return Array.from(new Set(
        values
            .map((value) => (typeof value === 'string' ? value.trim() : ''))
            .filter((value) => value.length > 0)
    ));
}

async function deleteOrphanedSheetStyleFragmentsInBatches(params: {
    db: any;
    ids?: Array<string | null | undefined>;
    fragmentTable: any;
    fragmentIdColumn: any;
    styleForeignKeyColumn: any;
}): Promise<void> {
    const fragmentIds = normalizeReferencedIds(params.ids);
    if (fragmentIds !== undefined) {
        for (const fragmentIdChunk of chunkValues(fragmentIds, SHEET_CELL_UPSERT_BATCH_SIZE)) {
            if (fragmentIdChunk.length === 0) {
                continue;
            }

            await params.db
                .delete(params.fragmentTable)
                .where(and(
                    inArray(params.fragmentIdColumn, fragmentIdChunk),
                    sql`NOT EXISTS (
                        SELECT 1
                        FROM ${sheetStyles}
                        WHERE ${params.styleForeignKeyColumn} = ${params.fragmentIdColumn}
                    )`,
                ));
        }

        return;
    }

    await params.db
        .delete(params.fragmentTable)
        .where(sql`NOT EXISTS (
            SELECT 1
            FROM ${sheetStyles}
            WHERE ${params.styleForeignKeyColumn} = ${params.fragmentIdColumn}
        )`);
}

function getTargetedColumnIds(params: {
    rows: SyncSheetCellsRowInput[];
    columnsByName: Map<string, TableColumnMapping>;
    columnsById: Map<string, TableColumnMapping>;
}): string[] {
    return Array.from(new Set(
        params.rows.flatMap((row) => Object.keys(row.rowData ?? {})
            .filter((key) => key !== 'id' && !isSystemRowKey(key))
            .map((columnKey) => (params.columnsByName.get(columnKey) ?? params.columnsById.get(columnKey))?.id ?? null)
            .filter((columnId): columnId is string => typeof columnId === 'string'))
    ));
}

async function deleteObsoleteSheetCellsInChunks(params: {
    db: any;
    tableId: string;
    obsoleteCellGroups: Array<{
        rowId: string;
        columnIds: string[];
    }>;
}): Promise<void> {
    if (params.obsoleteCellGroups.length === 0) {
        return;
    }

    for (const groupChunk of chunkValues(params.obsoleteCellGroups, SHEET_OBSOLETE_DELETE_GROUP_BATCH_SIZE)) {
        const rowConditions = groupChunk
            .filter((group) => group.columnIds.length > 0)
            .map((group) => and(
                eq(sheetCells.rowId, group.rowId),
                inArray(sheetCells.columnId, group.columnIds),
            ));

        if (rowConditions.length === 0) {
            continue;
        }

        const deleteCondition = rowConditions.length === 1
            ? rowConditions[0]
            : or(...rowConditions);

        if (!deleteCondition) {
            continue;
        }

        await params.db
            .delete(sheetCells)
            .where(and(
                eq(sheetCells.tableId, params.tableId),
                deleteCondition,
            ));
    }
}

async function runSheetCellSyncInTransaction<T>(params: {
    db?: any;
    runner: (db: any) => Promise<T>;
}): Promise<T> {
    if (params.db) {
        return params.runner(params.db);
    }

    const db = getDrizzleDB();
    return db.transaction(async (tx) => params.runner(tx));
}

async function syncSharedFormulaReferencesForTable(params: {
    db: any;
    tableId: string;
    formulaSis?: Array<string | null | undefined>;
}): Promise<void> {
    const formulaSis = normalizeReferencedIds(params.formulaSis);
    if (!formulaSis || formulaSis.length === 0) {
        return;
    }

    const anchorCandidates = await params.db
        .select({
            si: sheetCells.formulaSi,
            anchorRowId: sheetCells.rowId,
            anchorColumnId: sheetCells.columnId,
            formula: sheetCells.formula,
            refJsonb: sheetCells.formulaRefJsonb,
            xfJsonb: sheetCells.formulaXfJsonb,
            createdAt: sheetCells.createdAt,
            updatedAt: sheetCells.updatedAt,
        })
        .from(sheetCells)
        .where(and(
            eq(sheetCells.tableId, params.tableId),
            inArray(sheetCells.formulaSi, formulaSis),
            sql`${sheetCells.formula} IS NOT NULL`,
        ))
        .orderBy(sheetCells.formulaSi, desc(sheetCells.updatedAt), desc(sheetCells.createdAt)) as Array<{
            si: string | null;
            anchorRowId: string;
            anchorColumnId: string;
            formula: string | null;
            refJsonb: unknown;
            xfJsonb: unknown;
            createdAt: Date;
            updatedAt: Date;
        }>;

    const anchorsBySi = new Map<string, {
        si: string;
        anchorRowId: string;
        anchorColumnId: string;
        formula: string;
        refJsonb: unknown;
        xfJsonb: unknown;
        createdAt: Date;
        updatedAt: Date;
    }>();

    for (const candidate of anchorCandidates) {
        if (
            typeof candidate.si !== 'string'
            || candidate.si.trim() === ''
            || typeof candidate.formula !== 'string'
            || candidate.formula.trim() === ''
            || anchorsBySi.has(candidate.si)
        ) {
            continue;
        }

        anchorsBySi.set(candidate.si, {
            si: candidate.si,
            anchorRowId: candidate.anchorRowId,
            anchorColumnId: candidate.anchorColumnId,
            formula: candidate.formula,
            refJsonb: candidate.refJsonb,
            xfJsonb: candidate.xfJsonb,
            createdAt: candidate.createdAt,
            updatedAt: candidate.updatedAt,
        });
    }

    const staleFormulaSis = formulaSis.filter((si) => !anchorsBySi.has(si));
    if (staleFormulaSis.length > 0) {
        for (const chunk of chunkValues(staleFormulaSis, SHEET_CELL_UPSERT_BATCH_SIZE)) {
            await params.db
                .delete(sheetSharedFormulas)
                .where(and(
                    eq(sheetSharedFormulas.tableId, params.tableId),
                    inArray(sheetSharedFormulas.si, chunk),
                ));
        }
    }

    const upsertRows = Array.from(anchorsBySi.values()).map((anchor) => ({
        tableId: params.tableId,
        si: anchor.si,
        anchorRowId: anchor.anchorRowId,
        anchorColumnId: anchor.anchorColumnId,
        formula: anchor.formula,
        refJsonb: anchor.refJsonb,
        xfJsonb: anchor.xfJsonb,
        createdAt: anchor.createdAt,
        updatedAt: anchor.updatedAt,
    }));

    for (const values of chunkValues(upsertRows, SHEET_CELL_UPSERT_BATCH_SIZE)) {
        if (values.length === 0) {
            continue;
        }

        await params.db
            .insert(sheetSharedFormulas)
            .values(values)
            .onConflictDoUpdate({
                target: [sheetSharedFormulas.tableId, sheetSharedFormulas.si],
                set: {
                    anchorRowId: sql`excluded.anchor_row_id`,
                    anchorColumnId: sql`excluded.anchor_column_id`,
                    formula: sql`excluded.formula`,
                    refJsonb: sql`excluded.ref_jsonb`,
                    xfJsonb: sql`excluded.xf_jsonb`,
                    updatedAt: sql`excluded.updated_at`,
                },
            });
    }

    const sharedFormulas = await params.db
        .select({
            id: sheetSharedFormulas.id,
            si: sheetSharedFormulas.si,
        })
        .from(sheetSharedFormulas)
        .where(and(
            eq(sheetSharedFormulas.tableId, params.tableId),
            inArray(sheetSharedFormulas.si, formulaSis),
        )) as Array<{
            id: string;
            si: string;
        }>;

    const sharedFormulaIdBySi = new Map(
        sharedFormulas.map((sharedFormula) => [sharedFormula.si, sharedFormula.id])
    );

    for (const formulaSiChunk of chunkValues(formulaSis, SHEET_CELL_UPSERT_BATCH_SIZE)) {
        if (formulaSiChunk.length === 0) {
            continue;
        }

        await params.db
            .update(sheetCells)
            .set({
                sharedFormulaId: sql`CASE ${sql.join(
                    formulaSiChunk.map((formulaSi) => sql`WHEN ${sheetCells.formulaSi} = ${formulaSi} THEN ${sharedFormulaIdBySi.get(formulaSi) ?? null}`),
                    sql.raw(' ')
                )} ELSE NULL END`,
            })
            .where(and(
                eq(sheetCells.tableId, params.tableId),
                inArray(sheetCells.formulaSi, formulaSiChunk),
            ));
    }
}

async function cleanupOrphanedSheetStyleFragments(params: {
    db: any;
    fontIds?: Array<string | null | undefined>;
    fillIds?: Array<string | null | undefined>;
    borderIds?: Array<string | null | undefined>;
    alignmentIds?: Array<string | null | undefined>;
}): Promise<void> {
    await Promise.all([
        deleteOrphanedSheetStyleFragmentsInBatches({
            db: params.db,
            ids: params.fontIds,
            fragmentTable: sheetFonts,
            fragmentIdColumn: sheetFonts.id,
            styleForeignKeyColumn: sheetStyles.fontId,
        }),
        deleteOrphanedSheetStyleFragmentsInBatches({
            db: params.db,
            ids: params.fillIds,
            fragmentTable: sheetFills,
            fragmentIdColumn: sheetFills.id,
            styleForeignKeyColumn: sheetStyles.fillId,
        }),
        deleteOrphanedSheetStyleFragmentsInBatches({
            db: params.db,
            ids: params.borderIds,
            fragmentTable: sheetBorders,
            fragmentIdColumn: sheetBorders.id,
            styleForeignKeyColumn: sheetStyles.borderId,
        }),
        deleteOrphanedSheetStyleFragmentsInBatches({
            db: params.db,
            ids: params.alignmentIds,
            fragmentTable: sheetAlignments,
            fragmentIdColumn: sheetAlignments.id,
            styleForeignKeyColumn: sheetStyles.alignmentId,
        }),
    ]);
}

export async function cleanupOrphanedSheetStyleRecords(params: {
    db?: any;
    candidateStyleIds?: Array<string | null | undefined>;
}): Promise<void> {
    const db = params.db ?? getDrizzleDB();
    const candidateStyleIds = normalizeReferencedIds(params.candidateStyleIds);
    const deletedStyles: Array<{
        fontId: string | null;
        fillId: string | null;
        borderId: string | null;
        alignmentId: string | null;
    }> = [];

    if (candidateStyleIds !== undefined) {
        for (const styleIdChunk of chunkValues(candidateStyleIds, SHEET_CELL_UPSERT_BATCH_SIZE)) {
            if (styleIdChunk.length === 0) {
                continue;
            }

            const chunkDeleted = await db
                .delete(sheetStyles)
                .where(and(
                    inArray(sheetStyles.id, styleIdChunk),
                    sql`NOT EXISTS (
                        SELECT 1
                        FROM ${sheetCells}
                        WHERE ${sheetCells.styleId} = ${sheetStyles.id}
                    )`,
                    sql`NOT EXISTS (
                        SELECT 1
                        FROM ${tableRows}
                        WHERE ${tableRows.defaultStyleId} = ${sheetStyles.id}
                    )`,
                    sql`NOT EXISTS (
                        SELECT 1
                        FROM ${tableColumns}
                        WHERE ${tableColumns.defaultStyleId} = ${sheetStyles.id}
                    )`,
                    sql`NOT EXISTS (
                        SELECT 1
                        FROM ${tables}
                        WHERE ${tables.defaultStyleId} = ${sheetStyles.id}
                    )`,
                ))
                .returning({
                    fontId: sheetStyles.fontId,
                    fillId: sheetStyles.fillId,
                    borderId: sheetStyles.borderId,
                    alignmentId: sheetStyles.alignmentId,
                });

            deletedStyles.push(...chunkDeleted);
        }
    } else {
        const removedStyles = await db
            .delete(sheetStyles)
            .where(and(
                sql`NOT EXISTS (
                    SELECT 1
                    FROM ${sheetCells}
                    WHERE ${sheetCells.styleId} = ${sheetStyles.id}
                )`,
                sql`NOT EXISTS (
                    SELECT 1
                    FROM ${tableRows}
                    WHERE ${tableRows.defaultStyleId} = ${sheetStyles.id}
                )`,
                sql`NOT EXISTS (
                    SELECT 1
                    FROM ${tableColumns}
                    WHERE ${tableColumns.defaultStyleId} = ${sheetStyles.id}
                )`,
                sql`NOT EXISTS (
                    SELECT 1
                    FROM ${tables}
                    WHERE ${tables.defaultStyleId} = ${sheetStyles.id}
                )`,
            ))
            .returning({
                fontId: sheetStyles.fontId,
                fillId: sheetStyles.fillId,
                borderId: sheetStyles.borderId,
                alignmentId: sheetStyles.alignmentId,
            });

        deletedStyles.push(...removedStyles);
    }

    await cleanupOrphanedSheetStyleFragments({
        db,
        fontIds: candidateStyleIds === undefined
            ? undefined
            : deletedStyles.map((style) => style.fontId),
        fillIds: candidateStyleIds === undefined
            ? undefined
            : deletedStyles.map((style) => style.fillId),
        borderIds: candidateStyleIds === undefined
            ? undefined
            : deletedStyles.map((style) => style.borderId),
        alignmentIds: candidateStyleIds === undefined
            ? undefined
            : deletedStyles.map((style) => style.alignmentId),
    });
}

export async function cleanupOrphanedSheetSharedFormulaRecords(params: {
    db?: any;
    candidateSharedFormulaIds?: Array<string | null | undefined>;
}): Promise<void> {
    const db = params.db ?? getDrizzleDB();
    const candidateSharedFormulaIds = normalizeReferencedIds(params.candidateSharedFormulaIds);

    if (candidateSharedFormulaIds !== undefined) {
        for (const sharedFormulaIdChunk of chunkValues(candidateSharedFormulaIds, SHEET_CELL_UPSERT_BATCH_SIZE)) {
            if (sharedFormulaIdChunk.length === 0) {
                continue;
            }

            await db
                .delete(sheetSharedFormulas)
                .where(and(
                    inArray(sheetSharedFormulas.id, sharedFormulaIdChunk),
                    sql`NOT EXISTS (
                        SELECT 1
                        FROM ${sheetCells}
                        WHERE ${sheetCells.sharedFormulaId} = ${sheetSharedFormulas.id}
                    )`,
                ));
        }

        return;
    }

    await db
        .delete(sheetSharedFormulas)
        .where(sql`NOT EXISTS (
            SELECT 1
            FROM ${sheetCells}
            WHERE ${sheetCells.sharedFormulaId} = ${sheetSharedFormulas.id}
        )`);
}

export async function cloneSheetSharedFormulaRecords(params: {
    db?: any;
    sourceTableId: string;
    targetTableId: string;
    rowIdMap: Map<string, string>;
    columnIdMap: Map<string, string>;
}): Promise<Map<string, string>> {
    const db = params.db ?? getDrizzleDB();
    const sourceSharedFormulas = await db
        .select({
            id: sheetSharedFormulas.id,
            si: sheetSharedFormulas.si,
            anchorRowId: sheetSharedFormulas.anchorRowId,
            anchorColumnId: sheetSharedFormulas.anchorColumnId,
            formula: sheetSharedFormulas.formula,
            refJsonb: sheetSharedFormulas.refJsonb,
            xfJsonb: sheetSharedFormulas.xfJsonb,
            createdAt: sheetSharedFormulas.createdAt,
            updatedAt: sheetSharedFormulas.updatedAt,
        })
        .from(sheetSharedFormulas)
        .where(eq(sheetSharedFormulas.tableId, params.sourceTableId)) as Array<{
            id: string;
            si: string;
            anchorRowId: string;
            anchorColumnId: string;
            formula: string;
            refJsonb: unknown;
            xfJsonb: unknown;
            createdAt: Date;
            updatedAt: Date;
        }>;

    if (sourceSharedFormulas.length === 0) {
        return new Map();
    }

    const clonedSharedFormulas = sourceSharedFormulas
        .map((sharedFormula) => {
            const targetAnchorRowId = params.rowIdMap.get(sharedFormula.anchorRowId);
            const targetAnchorColumnId = params.columnIdMap.get(sharedFormula.anchorColumnId);
            if (!targetAnchorRowId || !targetAnchorColumnId) {
                return null;
            }

            return {
                tableId: params.targetTableId,
                si: sharedFormula.si,
                anchorRowId: targetAnchorRowId,
                anchorColumnId: targetAnchorColumnId,
                formula: sharedFormula.formula,
                refJsonb: sharedFormula.refJsonb,
                xfJsonb: sharedFormula.xfJsonb,
                createdAt: sharedFormula.createdAt,
                updatedAt: sharedFormula.updatedAt,
            };
        })
        .filter((sharedFormula): sharedFormula is NonNullable<typeof sharedFormula> => !!sharedFormula);

    if (clonedSharedFormulas.length === 0) {
        return new Map();
    }

    for (const values of chunkValues(clonedSharedFormulas, SHEET_CELL_UPSERT_BATCH_SIZE)) {
        if (values.length === 0) {
            continue;
        }

        await db
            .insert(sheetSharedFormulas)
            .values(values)
            .onConflictDoUpdate({
                target: [sheetSharedFormulas.tableId, sheetSharedFormulas.si],
                set: {
                    anchorRowId: sql`excluded.anchor_row_id`,
                    anchorColumnId: sql`excluded.anchor_column_id`,
                    formula: sql`excluded.formula`,
                    refJsonb: sql`excluded.ref_jsonb`,
                    xfJsonb: sql`excluded.xf_jsonb`,
                    updatedAt: sql`excluded.updated_at`,
                },
            });
    }

    const targetSharedFormulas = await db
        .select({
            id: sheetSharedFormulas.id,
            si: sheetSharedFormulas.si,
        })
        .from(sheetSharedFormulas)
        .where(and(
            eq(sheetSharedFormulas.tableId, params.targetTableId),
            inArray(sheetSharedFormulas.si, clonedSharedFormulas.map((sharedFormula) => sharedFormula.si)),
        )) as Array<{
            id: string;
            si: string;
        }>;

    const sourceIdBySi = new Map(
        sourceSharedFormulas.map((sharedFormula) => [sharedFormula.si, sharedFormula.id])
    );
    const targetIdBySi = new Map(
        targetSharedFormulas.map((sharedFormula) => [sharedFormula.si, sharedFormula.id])
    );
    const sharedFormulaIdMap = new Map<string, string>();

    for (const [si, sourceId] of Array.from(sourceIdBySi.entries())) {
        const targetId = targetIdBySi.get(si);
        if (targetId) {
            sharedFormulaIdMap.set(sourceId, targetId);
        }
    }

    return sharedFormulaIdMap;
}

async function syncSheetCellsForRowsDataImpl(params: {
    db?: any;
    tableId: string;
    rows: SyncSheetCellsRowInput[];
    columns?: TableColumnMapping[];
}): Promise<void> {
    const db = params.db ?? getDrizzleDB();
    const rowsById = new Map<string, SyncSheetCellsRowInput>();

    params.rows.forEach((row) => {
        if (!row.rowId) {
            return;
        }

        rowsById.set(row.rowId, row);
    });

    const rows = Array.from(rowsById.values());
    if (rows.length === 0) {
        return;
    }

    const rowIds = rows.map((row) => row.rowId);
    const matchingRows = await db
        .select({ id: tableRows.id })
        .from(tableRows)
        .where(and(
            eq(tableRows.tableId, params.tableId),
            inArray(tableRows.id, rowIds),
        ));

    if (matchingRows.length !== rowIds.length) {
        throw new Error('One or more rows do not belong to the target table');
    }

    const columns = params.columns ?? await getTableColumnMappings(params.tableId, db);
    const columnsByName = new Map(columns.map((column) => [column.columnName, column]));
    const columnsById = new Map(columns.map((column) => [column.id, column]));

    const existingCells = await db
        .select({
            rowId: sheetCells.rowId,
            columnId: sheetCells.columnId,
            formulaSi: sheetCells.formulaSi,
            sharedFormulaId: sheetCells.sharedFormulaId,
            styleId: sheetCells.styleId,
        })
        .from(sheetCells)
        .where(and(
            eq(sheetCells.tableId, params.tableId),
            inArray(sheetCells.rowId, rowIds),
        )) as ExistingSheetCellRef[];
    const candidateStyleIds = existingCells.map((cell) => cell.styleId);
    const candidateSharedFormulaIds = existingCells.map((cell) => cell.sharedFormulaId);

    const existingColumnsByRowId = new Map<string, Set<string>>();
    existingCells.forEach((cell) => {
        const columnIds = existingColumnsByRowId.get(cell.rowId) ?? new Set<string>();
        columnIds.add(cell.columnId);
        existingColumnsByRowId.set(cell.rowId, columnIds);
    });

    const pendingUpserts: Array<ReturnType<typeof buildSparseCellProjection>> = [];
    const obsoleteCellGroups: Array<{
        rowId: string;
        columnIds: string[];
    }> = [];

    for (const row of rows) {
        const desiredCells = buildDesiredSparseCellsForRow({
            tableId: params.tableId,
            rowId: row.rowId,
            rowData: row.rowData,
            columnsByName,
            columnsById,
        });
        const existingColumnIds = existingColumnsByRowId.get(row.rowId);

        if (existingColumnIds && existingColumnIds.size > 0) {
            const obsoleteColumnIds = Array.from(existingColumnIds)
                .filter((columnId) => !desiredCells.has(columnId));

            if (obsoleteColumnIds.length > 0) {
                obsoleteCellGroups.push({
                    rowId: row.rowId,
                    columnIds: obsoleteColumnIds,
                });
            }
        }

        pendingUpserts.push(...Array.from(desiredCells.values()));
    }

    await deleteObsoleteSheetCellsInChunks({
        db,
        tableId: params.tableId,
        obsoleteCellGroups,
    });

    await resolveSheetStyleIdsForProjections({
        db,
        projections: pendingUpserts,
    });

    const formulaSisToRefresh = existingCells
        .map((cell) => cell.formulaSi)
        .concat(pendingUpserts.map((projection) => projection.formulaSi));

    for (const values of chunkValues(pendingUpserts, SHEET_CELL_UPSERT_BATCH_SIZE)) {
        const createdAt = new Date();

        await db
            .insert(sheetCells)
            .values(values.map(({ styleFragments: _styleFragments, ...value }) => ({
                ...value,
                createdAt,
            })))
            .onConflictDoUpdate({
                target: [sheetCells.rowId, sheetCells.columnId],
                set: {
                    valueType: sql`excluded.value_type`,
                    richTextJsonb: sql`excluded.rich_text_jsonb`,
                    textValue: sql`excluded.text_value`,
                    numberValue: sql`excluded.number_value`,
                    dateValue: sql`excluded.date_value`,
                    boolValue: sql`excluded.bool_value`,
                    formatPattern: sql`excluded.format_pattern`,
                    formula: sql`excluded.formula`,
                    formulaSi: sql`excluded.formula_si`,
                    formulaRefJsonb: sql`excluded.formula_ref_jsonb`,
                    formulaXfJsonb: sql`excluded.formula_xf_jsonb`,
                    sharedFormulaId: sql`excluded.shared_formula_id`,
                    styleId: sql`excluded.style_id`,
                    updatedAt: sql`excluded.updated_at`,
                },
            });
    }

    await syncSharedFormulaReferencesForTable({
        db,
        tableId: params.tableId,
        formulaSis: formulaSisToRefresh,
    });

    await Promise.all([
        cleanupOrphanedSheetStyleRecords({
            db,
            candidateStyleIds,
        }),
        cleanupOrphanedSheetSharedFormulaRecords({
            db,
            candidateSharedFormulaIds,
        }),
    ]);
}

export async function syncSheetCellsForRowsData(params: {
    db?: any;
    tableId: string;
    rows: SyncSheetCellsRowInput[];
    columns?: TableColumnMapping[];
}): Promise<void> {
    return runSheetCellSyncInTransaction({
        db: params.db,
        runner: (db) => syncSheetCellsForRowsDataImpl({
            ...params,
            db,
        }),
    });
}

async function syncSheetCellsForRowsPartialDataImpl(params: {
    db?: any;
    tableId: string;
    rows: SyncSheetCellsRowInput[];
    columns?: TableColumnMapping[];
}): Promise<void> {
    const db = params.db ?? getDrizzleDB();
    const rowsById = new Map<string, SyncSheetCellsRowInput>();

    params.rows.forEach((row) => {
        if (!row.rowId) {
            return;
        }

        const existingRow = rowsById.get(row.rowId);
        rowsById.set(row.rowId, {
            rowId: row.rowId,
            rowData: {
                ...(existingRow?.rowData ?? {}),
                ...(row.rowData ?? {}),
            },
        });
    });

    const rows = Array.from(rowsById.values());
    if (rows.length === 0) {
        return;
    }

    const rowIds = rows.map((row) => row.rowId);
    const matchingRows = await db
        .select({ id: tableRows.id })
        .from(tableRows)
        .where(and(
            eq(tableRows.tableId, params.tableId),
            inArray(tableRows.id, rowIds),
        ));

    if (matchingRows.length !== rowIds.length) {
        throw new Error('One or more rows do not belong to the target table');
    }

    const columns = params.columns ?? await getTableColumnMappings(params.tableId, db);
    const columnsByName = new Map(columns.map((column) => [column.columnName, column]));
    const columnsById = new Map(columns.map((column) => [column.id, column]));
    const targetedColumnIds = getTargetedColumnIds({
        rows,
        columnsByName,
        columnsById,
    });

    if (targetedColumnIds.length === 0) {
        return;
    }

    const existingCells = await db
        .select({
            rowId: sheetCells.rowId,
            columnId: sheetCells.columnId,
            formulaSi: sheetCells.formulaSi,
            sharedFormulaId: sheetCells.sharedFormulaId,
            styleId: sheetCells.styleId,
        })
        .from(sheetCells)
        .where(and(
            eq(sheetCells.tableId, params.tableId),
            inArray(sheetCells.rowId, rowIds),
            inArray(sheetCells.columnId, targetedColumnIds),
        )) as ExistingSheetCellRef[];
    const candidateStyleIds = existingCells.map((cell) => cell.styleId);
    const candidateSharedFormulaIds = existingCells.map((cell) => cell.sharedFormulaId);

    const existingColumnsByRowId = new Map<string, Set<string>>();
    existingCells.forEach((cell) => {
        const columnIds = existingColumnsByRowId.get(cell.rowId) ?? new Set<string>();
        columnIds.add(cell.columnId);
        existingColumnsByRowId.set(cell.rowId, columnIds);
    });

    const pendingUpserts: Array<ReturnType<typeof buildSparseCellProjection>> = [];
    const obsoleteCellGroups: Array<{
        rowId: string;
        columnIds: string[];
    }> = [];

    for (const row of rows) {
        const desiredCells = buildDesiredSparseCellsForRow({
            tableId: params.tableId,
            rowId: row.rowId,
            rowData: row.rowData,
            columnsByName,
            columnsById,
        });
        const existingColumnIds = existingColumnsByRowId.get(row.rowId);

        if (existingColumnIds && existingColumnIds.size > 0) {
            const obsoleteColumnIds = Array.from(existingColumnIds)
                .filter((columnId) => !desiredCells.has(columnId));

            if (obsoleteColumnIds.length > 0) {
                obsoleteCellGroups.push({
                    rowId: row.rowId,
                    columnIds: obsoleteColumnIds,
                });
            }
        }

        pendingUpserts.push(...Array.from(desiredCells.values()));
    }

    await deleteObsoleteSheetCellsInChunks({
        db,
        tableId: params.tableId,
        obsoleteCellGroups,
    });

    await resolveSheetStyleIdsForProjections({
        db,
        projections: pendingUpserts,
    });

    const formulaSisToRefresh = existingCells
        .map((cell) => cell.formulaSi)
        .concat(pendingUpserts.map((projection) => projection.formulaSi));

    for (const values of chunkValues(pendingUpserts, SHEET_CELL_UPSERT_BATCH_SIZE)) {
        const createdAt = new Date();

        await db
            .insert(sheetCells)
            .values(values.map(({ styleFragments: _styleFragments, ...value }) => ({
                ...value,
                createdAt,
            })))
            .onConflictDoUpdate({
                target: [sheetCells.rowId, sheetCells.columnId],
                set: {
                    valueType: sql`excluded.value_type`,
                    richTextJsonb: sql`excluded.rich_text_jsonb`,
                    textValue: sql`excluded.text_value`,
                    numberValue: sql`excluded.number_value`,
                    dateValue: sql`excluded.date_value`,
                    boolValue: sql`excluded.bool_value`,
                    formatPattern: sql`excluded.format_pattern`,
                    formula: sql`excluded.formula`,
                    formulaSi: sql`excluded.formula_si`,
                    formulaRefJsonb: sql`excluded.formula_ref_jsonb`,
                    formulaXfJsonb: sql`excluded.formula_xf_jsonb`,
                    sharedFormulaId: sql`excluded.shared_formula_id`,
                    styleId: sql`excluded.style_id`,
                    updatedAt: sql`excluded.updated_at`,
                },
            });
    }

    await syncSharedFormulaReferencesForTable({
        db,
        tableId: params.tableId,
        formulaSis: formulaSisToRefresh,
    });

    await Promise.all([
        cleanupOrphanedSheetStyleRecords({
            db,
            candidateStyleIds,
        }),
        cleanupOrphanedSheetSharedFormulaRecords({
            db,
            candidateSharedFormulaIds,
        }),
    ]);
}

export async function syncSheetCellsForRowsPartialData(params: {
    db?: any;
    tableId: string;
    rows: SyncSheetCellsRowInput[];
    columns?: TableColumnMapping[];
}): Promise<void> {
    return runSheetCellSyncInTransaction({
        db: params.db,
        runner: (db) => syncSheetCellsForRowsPartialDataImpl({
            ...params,
            db,
        }),
    });
}

export async function syncSheetCellsForRowData(params: SyncSheetCellsParams): Promise<void> {
    return syncSheetCellsForRowsData({
        db: params.db,
        tableId: params.tableId,
        rows: [{
            rowId: params.rowId,
            rowData: params.rowData,
        }],
    });
}

export async function syncTableRowProjectionFields(params: {
    db?: any;
    rowId: string;
    rowData: Record<string, unknown>;
    createdAt: Date;
    updatedAt?: Date;
}): Promise<void> {
    const db = params.db ?? getDrizzleDB();

    await db
        .update(tableRows)
        .set(buildTableRowProjectionUpdate(params))
        .where(eq(tableRows.id, params.rowId));
}

export async function syncTableRowProjectionFieldsInBulk(params: {
    db?: any;
    rows: Array<{
        rowId: string;
        rowData: Record<string, unknown>;
        createdAt: Date;
        updatedAt: Date;
    }>;
}): Promise<void> {
    const rows = params.rows.filter((row) => typeof row.rowId === 'string' && row.rowId.trim() !== '');
    if (rows.length === 0) {
        return;
    }

    const db = params.db ?? getDrizzleDB();
    for (const chunk of chunkValues(rows, TABLE_ROW_PROJECTION_BATCH_SIZE)) {
        await Promise.all(chunk.map((row) => syncTableRowProjectionFields({
                db,
                rowId: row.rowId,
                rowData: row.rowData,
                createdAt: row.createdAt,
                updatedAt: row.updatedAt,
            })));
    }
}

export async function shiftTableRowsSortKeys(params: {
    db?: any;
    tableId: string;
    fromRowIndex: number;
    delta: number;
}): Promise<void> {
    if (!Number.isFinite(params.fromRowIndex) || !Number.isFinite(params.delta) || params.delta === 0) {
        return;
    }

    const db = params.db ?? getDrizzleDB();
    const updatedAt = new Date();

    await db
        .update(tableRows)
        .set({
            sortKey: sql`${tableRows.sortKey} + ${params.delta}`,
            updatedAt,
        })
        .where(and(
            eq(tableRows.tableId, params.tableId),
            gte(tableRows.sortKey, params.fromRowIndex),
        ));
}

export async function deleteTableRowsByOrderRange(params: {
    db?: any;
    tableId: string;
    startIndex: number;
    count: number;
}): Promise<void> {
    if (!Number.isFinite(params.startIndex) || !Number.isFinite(params.count) || params.count < 1) {
        return;
    }

    const db = params.db ?? getDrizzleDB();
    const endExclusive = params.startIndex + params.count;

    await lockTableRowPositions(db, params.tableId);

    await db
        .delete(tableRows)
        .where(and(
            eq(tableRows.tableId, params.tableId),
            gte(tableRows.sortKey, params.startIndex),
            lt(tableRows.sortKey, endExclusive),
        ));

    await shiftTableRowsSortKeys({
        db,
        tableId: params.tableId,
        fromRowIndex: endExclusive,
        delta: -params.count,
    });

    await cleanupOrphanedSheetStyleRecords({ db });
    await cleanupOrphanedSheetSharedFormulaRecords({ db });
}

export async function insertBlankTableRowsAtIndex(params: {
    db?: any;
    tableId: string;
    startIndex: number;
    count: number;
    ids?: Array<string | null>;
}) {
    if (!Number.isFinite(params.startIndex) || !Number.isFinite(params.count) || params.count < 1) {
        return [];
    }

    const db = params.db ?? getDrizzleDB();
    const ids = Array.isArray(params.ids) ? params.ids : [];

    await lockTableRowPositions(db, params.tableId);

    await shiftTableRowsSortKeys({
        db,
        tableId: params.tableId,
        fromRowIndex: params.startIndex,
        delta: params.count,
    });

    return db
        .insert(tableRows)
        .values(
            Array.from({ length: params.count }, (_, index) => {
                const sortKey = params.startIndex + index;
                return {
                    ...(ids[index] ? { id: ids[index] } : {}),
                    tableId: params.tableId,
                    sortKey,
                };
            })
        )
        .returning();
}

export async function hydrateSheetRowsFromSparseCells(
    params: HydrateSheetRowsParams
): Promise<Record<string, unknown>[]> {
    if (params.rows.length === 0) {
        return [];
    }

    const db = params.db ?? getDrizzleDB();
    const includeStyles = params.includeStyles !== false;
    const rowIds = params.rows.map((row) => row.id);
    const rowDefaultStyleIds = new Map(
        params.rows.map((row) => [row.id, row.defaultStyleId ?? null])
    );
    const cells = await db
        .select({
            rowId: sheetCells.rowId,
            columnId: sheetCells.columnId,
            columnName: tableColumns.columnName,
            columnDataType: tableColumns.dataType,
            textValue: sheetCells.textValue,
            valueType: sheetCells.valueType,
            formatPattern: sheetCells.formatPattern,
            richTextJsonb: sheetCells.richTextJsonb,
            formula: sheetCells.formula,
            formulaSi: sheetCells.formulaSi,
            formulaRefJsonb: sheetCells.formulaRefJsonb,
            formulaXfJsonb: sheetCells.formulaXfJsonb,
            styleId: sheetCells.styleId,
            columnDefaultStyleId: tableColumns.defaultStyleId,
        })
        .from(sheetCells)
        .innerJoin(tableColumns, eq(sheetCells.columnId, tableColumns.id))
        .where(and(
            eq(sheetCells.tableId, params.tableId),
            inArray(sheetCells.rowId, rowIds),
        )) as Array<{
            rowId: string;
            columnId: string;
            columnName: string;
            columnDataType: string;
            textValue: string | null;
            valueType: number | null;
            formatPattern: string | null;
            richTextJsonb: unknown;
            formula: string | null;
            formulaSi: string | null;
            formulaRefJsonb: unknown;
            formulaXfJsonb: unknown;
            styleId: string | null;
            columnDefaultStyleId: string | null;
        }>;

    let tableDefaultStyleId: string | null = null;
    let stylePayloadById = new Map<string, Record<string, unknown>>();
    if (includeStyles) {
        const needsDefaultStyleFallback = cells.some((cell) => !cell.styleId);
        if (needsDefaultStyleFallback) {
            const [tableRow] = await db
                .select({
                    defaultStyleId: tables.defaultStyleId,
                })
                .from(tables)
                .where(eq(tables.id, params.tableId))
                .limit(1) as Array<{ defaultStyleId: string | null }>;

            tableDefaultStyleId = tableRow?.defaultStyleId ?? null;
        }

        const styleIds = Array.from(new Set(
            cells.flatMap((cell) => [
                cell.styleId,
                !cell.styleId ? cell.columnDefaultStyleId : null,
            ])
                .concat(
                    needsDefaultStyleFallback
                        ? params.rows.map((row) => row.defaultStyleId ?? null)
                        : []
                )
                .concat(
                    tableDefaultStyleId === null
                        ? []
                        : [tableDefaultStyleId]
                )
                .filter((styleId): styleId is string => typeof styleId === 'string' && styleId.trim() !== '')
        ));

        stylePayloadById = await loadSheetStylePayloads({
            db,
            styleIds,
        });
    }

    const cellMap = new Map<string, Record<string, unknown>>();

    for (const cell of cells) {
        const existing = cellMap.get(cell.rowId) ?? {};
        const normalizedCell = normalizeCellTextForColumn({
            textValue: cell.textValue,
            valueType: cell.valueType,
            columnName: cell.columnName,
            columnDataType: cell.columnDataType,
            formatPattern: cell.formatPattern,
        });
        const explicitStyle = includeStyles && cell.styleId
            ? stylePayloadById.get(cell.styleId) ?? null
            : null;
        let payload = rebuildCellPayloadFromStorage({
            textValue: normalizedCell.textValue,
            valueType: normalizedCell.valueType,
            richTextJsonb: cell.richTextJsonb,
            formula: cell.formula,
            formulaSi: cell.formulaSi,
            formulaRefJsonb: cell.formulaRefJsonb,
            formulaXfJsonb: cell.formulaXfJsonb,
            ...(explicitStyle ? { style: explicitStyle } : {}),
        });

        if (includeStyles && !cell.styleId && !extractCellStyleRecord(payload)) {
            const defaultStyleId = rowDefaultStyleIds.get(cell.rowId)
                ?? cell.columnDefaultStyleId
                ?? tableDefaultStyleId
                ?? null;
            const defaultStyle = defaultStyleId
                ? stylePayloadById.get(defaultStyleId) ?? null
                : null;

            if (defaultStyle) {
                payload = rebuildCellPayloadFromStorage({
                    textValue: normalizedCell.textValue,
                    valueType: normalizedCell.valueType,
                    richTextJsonb: cell.richTextJsonb,
                    formula: cell.formula,
                    formulaSi: cell.formulaSi,
                    formulaRefJsonb: cell.formulaRefJsonb,
                    formulaXfJsonb: cell.formulaXfJsonb,
                    style: defaultStyle,
                });
            }
        }

        existing[cell.columnName] = payload;
        cellMap.set(cell.rowId, existing);
    }

    return params.rows.map((row) => {
        const sparseData = cellMap.get(row.id) ?? {};

        return {
            id: row.id,
            ...buildHydratedRowMetadata({
                rowIndex: row.rowIndex,
                submittedWorkflowIds: row.submittedWorkflowIds,
                submittedAtLatest: row.submittedAtLatest,
                submittedByLatest: row.submittedByLatest,
            }),
            ...sparseData,
        };
    });
}

export async function hydrateRowsAcrossTablesFromSparseCells(params: {
    db?: any;
    rows: CrossTableRowShell[];
}): Promise<Map<string, Record<string, unknown>>> {
    const db = params.db ?? getDrizzleDB();
    const hydratedById = new Map<string, Record<string, unknown>>();
    const rowsByTableId = new Map<string, CrossTableRowShell[]>();

    for (const row of params.rows) {
        const existing = rowsByTableId.get(row.tableId) ?? [];
        existing.push(row);
        rowsByTableId.set(row.tableId, existing);
    }

    for (const [tableId, rows] of Array.from(rowsByTableId.entries())) {
        const hydratedRows = await hydrateSheetRowsFromSparseCells({
            db,
            tableId,
            rows,
        });

        hydratedRows.forEach((row) => {
            if (typeof row.id === 'string') {
                hydratedById.set(row.id, stripHydratedRowEnvelope(row));
            }
        });
    }

    return hydratedById;
}

export async function getHydratedTableRowById(
    rowId: string,
    db?: any
): Promise<HydratedTableRowRecord | null> {
    const database = db ?? getDrizzleDB();
    const [row] = await database
        .select({
            id: tableRows.id,
            tableId: tableRows.tableId,
            sortKey: tableRows.sortKey,
            submittedWorkflowIds: tableRows.submittedWorkflowIds,
            submittedAtLatest: tableRows.submittedAtLatest,
            submittedByLatest: tableRows.submittedByLatest,
            defaultStyleId: tableRows.defaultStyleId,
            createdAt: tableRows.createdAt,
            updatedAt: tableRows.updatedAt,
            createdBy: tableRows.createdBy,
            assignedTo: tableRows.assignedTo,
        })
        .from(tableRows)
        .where(eq(tableRows.id, rowId))
        .limit(1) as Array<{
            id: string;
            tableId: string;
            sortKey: number;
            submittedWorkflowIds: string[] | null;
            submittedAtLatest: Date | null;
            submittedByLatest: string | null;
            defaultStyleId: string | null;
            createdAt: Date;
            updatedAt: Date;
            createdBy: string | null;
            assignedTo: string | null;
        }>;

    if (!row) {
        return null;
    }

    const fallbackRowIndex = getResolvedRowOrder({
        sortKey: row.sortKey,
    });

    const [hydratedData] = await hydrateSheetRowsFromSparseCells({
        db: database,
        tableId: row.tableId,
        rows: [buildSheetRowShell({
            id: row.id,
            rowIndex: fallbackRowIndex,
            submittedWorkflowIds: row.submittedWorkflowIds,
            submittedAtLatest: row.submittedAtLatest,
            submittedByLatest: row.submittedByLatest,
            defaultStyleId: row.defaultStyleId,
        })],
    });

    const normalizedData = hydratedData
        ? stripHydratedRowEnvelope(hydratedData)
        : buildHydratedRowMetadata({
            rowIndex: fallbackRowIndex,
            submittedWorkflowIds: row.submittedWorkflowIds,
            submittedAtLatest: row.submittedAtLatest,
            submittedByLatest: row.submittedByLatest,
        });

    return {
        id: row.id,
        tableId: row.tableId,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        createdBy: row.createdBy,
        assignedTo: row.assignedTo,
        data: normalizedData,
        rowIndex: typeof normalizedData._rowIndex === 'number'
            ? Number(normalizedData._rowIndex)
            : fallbackRowIndex,
    };
}

export async function resyncTableRowsForTable(params: {
    db?: any;
    tableId: string;
}): Promise<void> {
    const db = params.db ?? getDrizzleDB();
    const rows = await db
        .select({
            id: tableRows.id,
            tableId: tableRows.tableId,
            sortKey: tableRows.sortKey,
            submittedWorkflowIds: tableRows.submittedWorkflowIds,
            submittedAtLatest: tableRows.submittedAtLatest,
            submittedByLatest: tableRows.submittedByLatest,
            defaultStyleId: tableRows.defaultStyleId,
            createdAt: tableRows.createdAt,
        })
        .from(tableRows)
        .where(eq(tableRows.tableId, params.tableId)) as Array<{
            id: string;
            tableId: string;
            sortKey: number;
            submittedWorkflowIds: string[] | null;
            submittedAtLatest: Date | null;
            submittedByLatest: string | null;
            defaultStyleId: string | null;
            createdAt: Date;
        }>;

    const hydratedById = await hydrateRowsAcrossTablesFromSparseCells({
        db,
        rows: rows.map((row) => ({
            tableId: row.tableId,
            ...buildSheetRowShell({
                id: row.id,
                sortKey: row.sortKey,
                submittedWorkflowIds: row.submittedWorkflowIds,
                submittedAtLatest: row.submittedAtLatest,
                submittedByLatest: row.submittedByLatest,
                defaultStyleId: row.defaultStyleId,
            }),
        })),
    });

    for (const row of rows) {
        const hydrated = hydratedById.get(row.id);
        if (!hydrated) continue;

        await syncTableRowProjectionFields({
            db,
            rowId: row.id,
            rowData: hydrated,
            createdAt: row.createdAt,
        });
    }
}
