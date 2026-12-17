import { buildContentHash, isRecord } from './content-hash';
import { isDateFormatPattern, jsDateToExcelSerial } from './cell-value';

function mergeRecords(
    base: Record<string, unknown>,
    override: Record<string, unknown>
): Record<string, unknown> {
    const result: Record<string, unknown> = { ...base };

    for (const [key, value] of Object.entries(override)) {
        if (
            isRecord(result[key])
            && isRecord(value)
        ) {
            result[key] = mergeRecords(result[key] as Record<string, unknown>, value);
            continue;
        }

        result[key] = value;
    }

    return result;
}

function normalizeTrimmedText(value: unknown): string | null {
    return typeof value === 'string' && value.trim() !== ''
        ? value.trim()
        : null;
}

function normalizeInteger(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) {
        return Math.trunc(value);
    }

    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
    }

    return null;
}

function normalizeFlagInteger(value: unknown): number | null {
    if (typeof value === 'boolean') {
        return value ? 1 : 0;
    }

    return normalizeInteger(value);
}

function normalizeReal(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) {
        return value;
    }

    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }

    return null;
}

function normalizeColorRgb(value: unknown): string | null {
    if (typeof value === 'string' && value.trim() !== '') {
        return value.trim();
    }

    if (isRecord(value)) {
        const rgb = value.rgb;
        if (typeof rgb === 'string' && rgb.trim() !== '') {
            return rgb.trim();
        }
    }

    return null;
}

function normalizeColorTheme(value: unknown): number | null {
    if (!isRecord(value)) {
        return null;
    }

    return normalizeInteger(value.th);
}

function buildColorStyle(params: {
    rgb?: string | null;
    theme?: number | null;
}): Record<string, unknown> | null {
    const color: Record<string, unknown> = {};

    if (params.rgb !== null && params.rgb !== undefined) {
        color.rgb = params.rgb;
    }

    if (params.theme !== null && params.theme !== undefined) {
        color.th = params.theme;
    }

    return Object.keys(color).length > 0 ? color : null;
}

function normalizeNumberPattern(styleRecord: Record<string, unknown>): string | null {
    const rawNumberStyle = styleRecord.n;

    if (typeof rawNumberStyle === 'string' && rawNumberStyle.trim() !== '') {
        return rawNumberStyle.trim();
    }

    if (isRecord(rawNumberStyle)) {
        const pattern = rawNumberStyle.pattern;
        return typeof pattern === 'string' && pattern.trim() !== ''
            ? pattern.trim()
            : null;
    }

    return null;
}

function normalizeBorderSideValue(value: unknown): string | null {
    if (typeof value === 'number' && Number.isFinite(value)) {
        return String(Math.trunc(value));
    }

    return normalizeTrimmedText(value);
}

function normalizeTextDecorationKind(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null;
    }

    const normalized = value.trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (!normalized) {
        return null;
    }

    switch (normalized) {
        case 'dash': return 'dash';
        case 'dashdotdotheavy': return 'dashDotDotHeavy';
        case 'dashdotheavy': return 'dashDotHeavy';
        case 'dashedheavy': return 'dashedHeavy';
        case 'dashlong': return 'dashLong';
        case 'dashlongheavy': return 'dashLongHeavy';
        case 'dotdash': return 'dotDash';
        case 'dotdotdash': return 'dotDotDash';
        case 'dotted': return 'dotted';
        case 'dottedheavy': return 'dottedHeavy';
        case 'double':
        case 'doubleaccounting':
            return 'double';
        case 'none': return 'none';
        case 'single':
        case 'singleaccounting':
            return 'single';
        case 'thick': return 'thick';
        case 'wave': return 'wave';
        case 'wavydouble': return 'wavyDouble';
        case 'wavyheavy': return 'wavyHeavy';
        case 'words': return 'words';
        default:
            return normalized;
    }
}

function decorationKindToLineType(value: string | null): number | null {
    switch (value) {
        case 'dash': return 0;
        case 'dashDotDotHeavy': return 1;
        case 'dashDotHeavy': return 2;
        case 'dashedHeavy': return 3;
        case 'dashLong': return 4;
        case 'dashLongHeavy': return 5;
        case 'dotDash': return 6;
        case 'dotDotDash': return 7;
        case 'dotted': return 8;
        case 'dottedHeavy': return 9;
        case 'double': return 10;
        case 'none': return 11;
        case 'single': return 12;
        case 'thick': return 13;
        case 'wave': return 14;
        case 'wavyDouble': return 15;
        case 'wavyHeavy': return 16;
        case 'words': return 17;
        default: {
            const parsed = value ? Number(value) : NaN;
            return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
        }
    }
}

function lineTypeToDecorationKind(value: number | null | undefined): string | null {
    switch (value) {
        case 0: return 'dash';
        case 1: return 'dashDotDotHeavy';
        case 2: return 'dashDotHeavy';
        case 3: return 'dashedHeavy';
        case 4: return 'dashLong';
        case 5: return 'dashLongHeavy';
        case 6: return 'dotDash';
        case 7: return 'dotDotDash';
        case 8: return 'dotted';
        case 9: return 'dottedHeavy';
        case 10: return 'double';
        case 11: return 'none';
        case 12: return 'single';
        case 13: return 'thick';
        case 14: return 'wave';
        case 15: return 'wavyDouble';
        case 16: return 'wavyHeavy';
        case 17: return 'words';
        default:
            return null;
    }
}

function normalizeTextDecorationLineType(value: unknown, defaultKind?: string | null): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) {
        return value === 0 ? null : Math.trunc(value);
    }

    if (typeof value === 'boolean') {
        return value ? decorationKindToLineType(defaultKind ?? 'single') : null;
    }

    const normalizedKind = normalizeTextDecorationKind(value);
    return decorationKindToLineType(normalizedKind ?? defaultKind ?? null);
}

interface NormalizedTextDecoration {
    legacyKind: string | null;
    show: number | null;
    followFontColor: number | null;
    colorRgb: string | null;
    colorTheme: number | null;
    lineType: number | null;
}

function normalizeTextDecoration(value: unknown, options?: {
    defaultKind?: string | null;
}): NormalizedTextDecoration | null {
    const emptyResult: NormalizedTextDecoration = {
        legacyKind: null,
        show: null,
        followFontColor: null,
        colorRgb: null,
        colorTheme: null,
        lineType: null,
    };

    if (value === null || value === undefined || value === false || value === 0) {
        return null;
    }

    if (typeof value === 'boolean') {
        return value ? {
            ...emptyResult,
            show: 1,
            lineType: normalizeTextDecorationLineType(value, options?.defaultKind ?? null),
            legacyKind: options?.defaultKind ?? null,
        } : null;
    }

    if (typeof value === 'number' || typeof value === 'string') {
        let show: number | null = 1;
        let lineType: number | null = null;
        let legacyKind: string | null = null;

        if (typeof value === 'number') {
            if (value <= 0) {
                return null;
            }

            if (options?.defaultKind && (value === 1 || value === 2)) {
                legacyKind = value === 2 ? 'double' : options.defaultKind;
                lineType = decorationKindToLineType(legacyKind);
            } else {
                lineType = value > 1 ? Math.trunc(value) : null;
                legacyKind = lineTypeToDecorationKind(lineType);
            }
        } else {
            legacyKind = normalizeTextDecorationKind(value);
            lineType = normalizeTextDecorationLineType(value, options?.defaultKind ?? null);
        }

        return lineType !== null || legacyKind
            ? {
                ...emptyResult,
                legacyKind,
                show,
                lineType,
            }
            : show === 1
                ? {
                    ...emptyResult,
                    show,
                }
                : null;
    }

    if (!isRecord(value)) {
        return null;
    }

    const show = normalizeFlagInteger(value.s);
    const lineType = normalizeTextDecorationLineType(value.t, options?.defaultKind ?? null);
    const legacyKind = normalizeTextDecorationKind(value.t)
        ?? lineTypeToDecorationKind(lineType)
        ?? options?.defaultKind
        ?? null;
    const normalized: NormalizedTextDecoration = {
        legacyKind,
        show,
        followFontColor: normalizeFlagInteger(value.c),
        colorRgb: normalizeColorRgb(value.cl),
        colorTheme: normalizeColorTheme(value.cl),
        lineType,
    };

    return hasAnyPresentValue(normalized)
        ? normalized
        : null;
}

/**
 * Normalize the superscript/subscript script value.
 * Universheet may send as numeric (1=super, 2=sub) or text.
 */
function normalizeScriptValue(value: unknown): string | null {
    if (value === null || value === undefined || value === 0) {
        return null;
    }

    if (typeof value === 'number') {
        if (value === 1) return 'normal';
        if (value === 2) return 'sub';
        if (value === 3) return 'super';
        return null;
    }

    if (typeof value === 'string') {
        const trimmed = value.trim().toLowerCase();
        if (trimmed === 'normal') return 'normal';
        if (trimmed === 'super' || trimmed === 'superscript') return 'super';
        if (trimmed === 'sub' || trimmed === 'subscript') return 'sub';
        return trimmed || null;
    }

    return null;
}

/**
 * Normalize alignment text values from Universheet's numeric codes.
 *
 * Horizontal: 1=left, 2=center, 3=right, 4=justify, 5=both, 6=distributed
 * `fill` is normalized to `justify` because both currently serialize to code 4.
 * Vertical:   1=top, 2=middle, 3=bottom
 */
function normalizeHorizontalAlign(value: unknown): string | null {
    if (value === null || value === undefined) return null;

    if (typeof value === 'string') {
        const trimmed = value.trim().toLowerCase();
        if (trimmed === 'fill') {
            return 'justify';
        }
        if (['left', 'center', 'right', 'justify', 'both', 'distributed'].includes(trimmed)) {
            return trimmed;
        }
        // Try parsing as a number
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed)) return trimmed || null;
        value = parsed;
    }

    if (typeof value === 'number') {
        switch (value) {
            case 1: return 'left';
            case 2: return 'center';
            case 3: return 'right';
            case 4: return 'justify';
            case 5: return 'both';
            case 6: return 'distributed';
            default: return null;
        }
    }

    return null;
}

function normalizeVerticalAlign(value: unknown): string | null {
    if (value === null || value === undefined) return null;

    if (typeof value === 'string') {
        const trimmed = value.trim().toLowerCase();
        if (['top', 'middle', 'bottom'].includes(trimmed)) {
            return trimmed;
        }
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed)) return trimmed || null;
        value = parsed;
    }

    if (typeof value === 'number') {
        switch (value) {
            case 0: return null;
            case 1: return 'top';
            case 2: return 'middle';
            case 3: return 'bottom';
            default: return null;
        }
    }

    return null;
}

function normalizeTextDirection(value: unknown): number | null {
    return normalizeInteger(value);
}

interface NormalizedTextRotation {
    angle: number | null;
    vertical: number | null;
}

/**
 * Normalize text rotation from Universheet's `tr` field.
 * Can be a raw number or an object { a: <degrees>, v?: 0|1 }.
 */
function normalizeTextRotation(value: unknown): NormalizedTextRotation {
    if (value === null || value === undefined) {
        return {
            angle: null,
            vertical: null,
        };
    }

    if (typeof value === 'number' && Number.isFinite(value)) {
        return {
            angle: Math.trunc(value),
            vertical: null,
        };
    }

    if (isRecord(value)) {
        return {
            angle: normalizeInteger(value.a),
            vertical: normalizeFlagInteger(value.v),
        };
    }

    if (typeof value === 'string') {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) {
            return {
                angle: Math.trunc(parsed),
                vertical: null,
            };
        }
    }

    return {
        angle: null,
        vertical: null,
    };
}

function normalizePaddingValue(value: unknown): number | null {
    return normalizeReal(value);
}

function scriptValueToCode(value: string | null | undefined): number | string | null {
    if (!value) return null;

    switch (value) {
        case 'normal': return 1;
        case 'sub': return 2;
        case 'super': return 3;
        default: {
            const parsed = Number(value);
            return Number.isFinite(parsed) ? Math.trunc(parsed) : value;
        }
    }
}

function buildTextDecoration(params: {
    show?: number | null;
    followFontColor?: number | null;
    colorRgb?: string | null;
    colorTheme?: number | null;
    lineType?: number | null;
    legacyKind?: string | null;
}): Record<string, unknown> | null {
    const show = params.show ?? null;
    const followFontColor = params.followFontColor ?? null;
    const colorStyle = buildColorStyle({
        rgb: params.colorRgb ?? null,
        theme: params.colorTheme ?? null,
    });
    const lineType = params.lineType ?? decorationKindToLineType(params.legacyKind ?? null);

    if (
        show === null
        && followFontColor === null
        && !colorStyle
        && lineType === null
    ) {
        return null;
    }

    const decoration: Record<string, unknown> = {};
    if (show !== null) decoration.s = show;
    if (followFontColor !== null) decoration.c = followFontColor;
    if (colorStyle) decoration.cl = colorStyle;
    if (lineType !== null) decoration.t = lineType;

    return decoration;
}

function hasAnyPresentValue<T extends object>(record: T): boolean {
    return Object.values(record).some((value) => value !== null && value !== undefined);
}

// ---------------------------------------------------------------------------
// Storage fragment interfaces
// ---------------------------------------------------------------------------

export interface SheetFontStorageFragment {
    hash: string;
    bl: number | null;
    it: number | null;
    ul: string | null;
    ulShow: number | null;
    ulFollowFontColor: number | null;
    ulColorRgb: string | null;
    ulColorTheme: number | null;
    ulLineType: number | null;
    bblShow: number | null;
    bblFollowFontColor: number | null;
    bblColorRgb: string | null;
    bblColorTheme: number | null;
    bblLineType: number | null;
    st: number | null;
    stFollowFontColor: number | null;
    stColorRgb: string | null;
    stColorTheme: number | null;
    stLineType: number | null;
    ol: number | null;
    olFollowFontColor: number | null;
    olColorRgb: string | null;
    olColorTheme: number | null;
    olLineType: number | null;
    ff: string | null;
    fs: number | null;
    clRgb: string | null;
    clTheme: number | null;
    script: string | null;
}

export interface SheetFillStorageFragment {
    hash: string;
    patternType: string | null;
    fgRgb: string | null;
    fgTheme: number | null;
    bgRgb: string | null;
    bgTheme: number | null;
}

export interface SheetBorderStorageFragment {
    hash: string;
    // Outer edges
    tStyle: string | null;
    tColor: string | null;
    tColorTheme: number | null;
    bStyle: string | null;
    bColor: string | null;
    bColorTheme: number | null;
    lStyle: string | null;
    lColor: string | null;
    lColorTheme: number | null;
    rStyle: string | null;
    rColor: string | null;
    rColorTheme: number | null;
    // Inner borders
    innerHStyle: string | null;
    innerHColor: string | null;
    innerHColorTheme: number | null;
    innerVStyle: string | null;
    innerVColor: string | null;
    innerVColorTheme: number | null;
    // Legacy diagonal
    diagUp: number | null;
    diagDown: number | null;
    diagStyle: string | null;
    diagColor: string | null;
    diagColorTheme: number | null;
    // Explicit diagonal / angled segments
    tlBrStyle: string | null;
    tlBrColor: string | null;
    tlBrColorTheme: number | null;
    tlBcStyle: string | null;
    tlBcColor: string | null;
    tlBcColorTheme: number | null;
    tlMrStyle: string | null;
    tlMrColor: string | null;
    tlMrColorTheme: number | null;
    blTrStyle: string | null;
    blTrColor: string | null;
    blTrColorTheme: number | null;
    mlTrStyle: string | null;
    mlTrColor: string | null;
    mlTrColorTheme: number | null;
    bcTrStyle: string | null;
    bcTrColor: string | null;
    bcTrColorTheme: number | null;
}

export interface SheetAlignmentStorageFragment {
    hash: string;
    horizontal: string | null;
    vertical: string | null;
    wrapText: number | null;
    shrinkToFit: number | null;
    indent: number | null;
    textRotation: number | null;
    textRotationVertical: number | null;
    textDirection: number | null;
    padTop: number | null;
    padRight: number | null;
    padBottom: number | null;
    padLeft: number | null;
}

export interface SheetStyleStorageFragment {
    fontHash: string | null;
    fillHash: string | null;
    borderHash: string | null;
    alignmentHash: string | null;
    numFmtPattern: string | null;
}

export interface DecomposedCellStyleForStorage {
    font: SheetFontStorageFragment | null;
    fill: SheetFillStorageFragment | null;
    border: SheetBorderStorageFragment | null;
    alignment: SheetAlignmentStorageFragment | null;
    style: SheetStyleStorageFragment | null;
}

// Internal storage discriminator for a non-scalar cell value serialized into
// text_value. Univer's public CellValueType values occupy 1-4.
export const STRUCTURED_CELL_VALUE_TYPE = -1;

// ---------------------------------------------------------------------------
// Extraction helpers
// ---------------------------------------------------------------------------

export function extractCellRecord(cellData: unknown): Record<string, unknown> | null {
    if (!isRecord(cellData)) {
        return null;
    }

    if (isRecord(cellData.a)) {
        return cellData.a as Record<string, unknown>;
    }

    return cellData;
}

export function extractCellStyleRecord(cellData: unknown): Record<string, unknown> | null {
    if (!isRecord(cellData)) {
        return null;
    }

    const hasExplicitDirectStyleClear = 's' in cellData && cellData.s === null;
    const directStyle = isRecord(cellData.s)
        ? cellData.s as Record<string, unknown>
        : null;
    const nestedRecord = extractCellRecord(cellData);
    const hasExplicitNestedStyleClear = Boolean(
        nestedRecord
        && 's' in nestedRecord
        && nestedRecord.s === null
    );
    const nestedStyle = nestedRecord && isRecord(nestedRecord.s)
        ? nestedRecord.s as Record<string, unknown>
        : null;

    if (hasExplicitDirectStyleClear || hasExplicitNestedStyleClear) {
        return null;
    }

    if (directStyle && nestedStyle && directStyle !== nestedStyle) {
        return mergeRecords(nestedStyle, directStyle);
    }

    return directStyle ?? nestedStyle ?? null;
}

export function extractCellProjectionValue(cellData: unknown): unknown {
    if (cellData === null || cellData === undefined) return null;
    if (!isRecord(cellData)) return cellData;

    const record = extractCellRecord(cellData);
    if (!record) return cellData;
    if ('v' in record) return record.v;

    return cellData;
}

export function extractCellFormatPattern(cellData: unknown): string | null {
    const styleRecord = extractCellStyleRecord(cellData);
    return styleRecord ? normalizeNumberPattern(styleRecord) : null;
}

export function extractCellFormula(cellData: unknown): string | null {
    const record = extractCellRecord(cellData);
    if (!record) {
        return null;
    }

    const formula = record.f;
    return typeof formula === 'string' && formula.trim() !== '' ? formula : null;
}

// ---------------------------------------------------------------------------
// Decompose: Universheet style object → storage fragments
// ---------------------------------------------------------------------------

export function decomposeCellStyleForStorage(cellData: unknown): DecomposedCellStyleForStorage | null {
    const styleRecord = extractCellStyleRecord(cellData);
    if (!styleRecord) {
        return null;
    }

    // --- Font ---
    const underline = normalizeTextDecoration(styleRecord.ul ?? styleRecord.un, {
        defaultKind: 'single',
    });
    const bottomBorderLine = normalizeTextDecoration(styleRecord.bbl);
    const strike = normalizeTextDecoration(styleRecord.st);
    const overline = normalizeTextDecoration(styleRecord.ol);
    const fontPayload = {
        bl: normalizeFlagInteger(styleRecord.bl),
        it: normalizeFlagInteger(styleRecord.it),
        ul: underline?.legacyKind ?? null,
        ulShow: underline?.show ?? null,
        ulFollowFontColor: underline?.followFontColor ?? null,
        ulColorRgb: underline?.colorRgb ?? null,
        ulColorTheme: underline?.colorTheme ?? null,
        ulLineType: underline?.lineType ?? null,
        bblShow: bottomBorderLine?.show ?? null,
        bblFollowFontColor: bottomBorderLine?.followFontColor ?? null,
        bblColorRgb: bottomBorderLine?.colorRgb ?? null,
        bblColorTheme: bottomBorderLine?.colorTheme ?? null,
        bblLineType: bottomBorderLine?.lineType ?? null,
        st: strike?.show ?? null,
        stFollowFontColor: strike?.followFontColor ?? null,
        stColorRgb: strike?.colorRgb ?? null,
        stColorTheme: strike?.colorTheme ?? null,
        stLineType: strike?.lineType ?? null,
        ol: overline?.show ?? null,
        olFollowFontColor: overline?.followFontColor ?? null,
        olColorRgb: overline?.colorRgb ?? null,
        olColorTheme: overline?.colorTheme ?? null,
        olLineType: overline?.lineType ?? null,
        ff: normalizeTrimmedText(styleRecord.ff),
        fs: normalizeReal(styleRecord.fs),
        clRgb: normalizeColorRgb(styleRecord.cl) ?? normalizeColorRgb(styleRecord.fc),
        clTheme: normalizeColorTheme(styleRecord.cl),
        script: normalizeScriptValue(styleRecord.va ?? styleRecord.script),
    };
    const font = hasAnyPresentValue(fontPayload)
        ? {
            hash: buildContentHash(fontPayload),
            ...fontPayload,
        }
        : null;

    // --- Fill ---
    const bgValue = styleRecord.bg;
    const fillPayload = {
        patternType: normalizeTrimmedText(styleRecord.patternType)
            ?? (isRecord(bgValue) ? normalizeTrimmedText((bgValue as Record<string, unknown>).patternType) : null)
            ?? normalizeTrimmedText(styleRecord.pt),
        fgRgb: normalizeColorRgb(styleRecord.fg),
        fgTheme: normalizeColorTheme(styleRecord.fg),
        bgRgb: normalizeColorRgb(bgValue),
        bgTheme: normalizeColorTheme(bgValue),
    };
    const fill = hasAnyPresentValue(fillPayload)
        ? {
            hash: buildContentHash(fillPayload),
            ...fillPayload,
        }
        : null;

    // --- Border ---
    const borderRecord = isRecord(styleRecord.bd)
        ? styleRecord.bd as Record<string, unknown>
        : null;
    const topBorder = borderRecord && isRecord(borderRecord.t)
        ? borderRecord.t as Record<string, unknown>
        : null;
    const bottomBorder = borderRecord && isRecord(borderRecord.b)
        ? borderRecord.b as Record<string, unknown>
        : null;
    const leftBorder = borderRecord && isRecord(borderRecord.l)
        ? borderRecord.l as Record<string, unknown>
        : null;
    const rightBorder = borderRecord && isRecord(borderRecord.r)
        ? borderRecord.r as Record<string, unknown>
        : null;
    // Inner borders
    const innerHBorder = borderRecord && isRecord(borderRecord.h)
        ? borderRecord.h as Record<string, unknown>
        : null;
    const innerVBorder = borderRecord && isRecord(borderRecord.v)
        ? borderRecord.v as Record<string, unknown>
        : null;
    // Diagonal / angled borders
    const diagDownBorder = borderRecord && isRecord(borderRecord.tl_br)
        ? borderRecord.tl_br as Record<string, unknown>
        : null;
    const diagUpBorder = borderRecord && isRecord(borderRecord.bl_tr)
        ? borderRecord.bl_tr as Record<string, unknown>
        : null;
    const topLeftBottomCenterBorder = borderRecord && isRecord(borderRecord.tl_bc)
        ? borderRecord.tl_bc as Record<string, unknown>
        : null;
    const topLeftMiddleRightBorder = borderRecord && isRecord(borderRecord.tl_mr)
        ? borderRecord.tl_mr as Record<string, unknown>
        : null;
    const middleLeftTopRightBorder = borderRecord && isRecord(borderRecord.ml_tr)
        ? borderRecord.ml_tr as Record<string, unknown>
        : null;
    const bottomCenterTopRightBorder = borderRecord && isRecord(borderRecord.bc_tr)
        ? borderRecord.bc_tr as Record<string, unknown>
        : null;

    const borderPayload = {
        tStyle: normalizeBorderSideValue(topBorder?.s),
        tColor: normalizeColorRgb(topBorder?.cl),
        tColorTheme: normalizeColorTheme(topBorder?.cl),
        bStyle: normalizeBorderSideValue(bottomBorder?.s),
        bColor: normalizeColorRgb(bottomBorder?.cl),
        bColorTheme: normalizeColorTheme(bottomBorder?.cl),
        lStyle: normalizeBorderSideValue(leftBorder?.s),
        lColor: normalizeColorRgb(leftBorder?.cl),
        lColorTheme: normalizeColorTheme(leftBorder?.cl),
        rStyle: normalizeBorderSideValue(rightBorder?.s),
        rColor: normalizeColorRgb(rightBorder?.cl),
        rColorTheme: normalizeColorTheme(rightBorder?.cl),
        innerHStyle: normalizeBorderSideValue(innerHBorder?.s),
        innerHColor: normalizeColorRgb(innerHBorder?.cl),
        innerHColorTheme: normalizeColorTheme(innerHBorder?.cl),
        innerVStyle: normalizeBorderSideValue(innerVBorder?.s),
        innerVColor: normalizeColorRgb(innerVBorder?.cl),
        innerVColorTheme: normalizeColorTheme(innerVBorder?.cl),
        diagUp: diagUpBorder ? normalizeFlagInteger(1) : null,
        diagDown: diagDownBorder ? normalizeFlagInteger(1) : null,
        diagStyle: normalizeBorderSideValue(diagDownBorder?.s ?? diagUpBorder?.s),
        diagColor: normalizeColorRgb(diagDownBorder?.cl ?? diagUpBorder?.cl),
        diagColorTheme: normalizeColorTheme(diagDownBorder?.cl ?? diagUpBorder?.cl),
        tlBrStyle: normalizeBorderSideValue(diagDownBorder?.s),
        tlBrColor: normalizeColorRgb(diagDownBorder?.cl),
        tlBrColorTheme: normalizeColorTheme(diagDownBorder?.cl),
        tlBcStyle: normalizeBorderSideValue(topLeftBottomCenterBorder?.s),
        tlBcColor: normalizeColorRgb(topLeftBottomCenterBorder?.cl),
        tlBcColorTheme: normalizeColorTheme(topLeftBottomCenterBorder?.cl),
        tlMrStyle: normalizeBorderSideValue(topLeftMiddleRightBorder?.s),
        tlMrColor: normalizeColorRgb(topLeftMiddleRightBorder?.cl),
        tlMrColorTheme: normalizeColorTheme(topLeftMiddleRightBorder?.cl),
        blTrStyle: normalizeBorderSideValue(diagUpBorder?.s),
        blTrColor: normalizeColorRgb(diagUpBorder?.cl),
        blTrColorTheme: normalizeColorTheme(diagUpBorder?.cl),
        mlTrStyle: normalizeBorderSideValue(middleLeftTopRightBorder?.s),
        mlTrColor: normalizeColorRgb(middleLeftTopRightBorder?.cl),
        mlTrColorTheme: normalizeColorTheme(middleLeftTopRightBorder?.cl),
        bcTrStyle: normalizeBorderSideValue(bottomCenterTopRightBorder?.s),
        bcTrColor: normalizeColorRgb(bottomCenterTopRightBorder?.cl),
        bcTrColorTheme: normalizeColorTheme(bottomCenterTopRightBorder?.cl),
    };
    const border = hasAnyPresentValue(borderPayload)
        ? {
            hash: buildContentHash(borderPayload),
            ...borderPayload,
        }
        : null;

    // --- Alignment ---
    const paddingRecord = isRecord(styleRecord.pd)
        ? styleRecord.pd as Record<string, unknown>
        : null;
    const textRotation = normalizeTextRotation(styleRecord.tr ?? styleRecord.rotation);
    const alignmentPayload = {
        horizontal: normalizeHorizontalAlign(styleRecord.ht),
        vertical: normalizeVerticalAlign(styleRecord.vt),
        wrapText: normalizeInteger(styleRecord.tb),
        shrinkToFit: normalizeFlagInteger(styleRecord.stf ?? styleRecord.shrinkToFit),
        indent: paddingRecord ? normalizeInteger(styleRecord.indent) : normalizeInteger(styleRecord.pd ?? styleRecord.indent),
        textRotation: textRotation.angle,
        textRotationVertical: textRotation.vertical,
        textDirection: normalizeTextDirection(styleRecord.td ?? styleRecord.textDirection),
        padTop: normalizePaddingValue(paddingRecord?.t),
        padRight: normalizePaddingValue(paddingRecord?.r),
        padBottom: normalizePaddingValue(paddingRecord?.b),
        padLeft: normalizePaddingValue(paddingRecord?.l),
    };
    const alignment = hasAnyPresentValue(alignmentPayload)
        ? {
            hash: buildContentHash(alignmentPayload),
            ...alignmentPayload,
        }
        : null;

    // --- Composed style ---
    const stylePayload = {
        fontHash: font?.hash ?? null,
        fillHash: fill?.hash ?? null,
        borderHash: border?.hash ?? null,
        alignmentHash: alignment?.hash ?? null,
        numFmtPattern: normalizeNumberPattern(styleRecord),
    };
    const style = hasAnyPresentValue(stylePayload)
        ? stylePayload
        : null;

    if (!font && !fill && !border && !alignment && !style) {
        return null;
    }

    return {
        font,
        fill,
        border,
        alignment,
        style,
    };
}

// ---------------------------------------------------------------------------
// Recompose: storage fragments → Universheet style object
// ---------------------------------------------------------------------------

/**
 * Reverse-map horizontal alignment text back to Universheet numeric code.
 */
function horizontalAlignToCode(value: string | null | undefined): number | null {
    if (!value) return null;
    switch (value) {
        case 'left': return 1;
        case 'center': return 2;
        case 'right': return 3;
        case 'fill': return 4;
        case 'justify': return 4;
        case 'both': return 5;
        case 'distributed': return 6;
        default: {
            const parsed = Number(value);
            return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
        }
    }
}

function verticalAlignToCode(value: string | null | undefined): number | null {
    if (!value) return null;
    switch (value) {
        case 'top': return 1;
        case 'middle': return 2;
        case 'bottom': return 3;
        default: {
            const parsed = Number(value);
            return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
        }
    }
}

export function buildCellStyleFromStorage(params: {
    font?: {
        bl?: number | null;
        it?: number | null;
        ul?: string | null;
        ulShow?: number | null;
        ulFollowFontColor?: number | null;
        ulColorRgb?: string | null;
        ulColorTheme?: number | null;
        ulLineType?: number | null;
        bblShow?: number | null;
        bblFollowFontColor?: number | null;
        bblColorRgb?: string | null;
        bblColorTheme?: number | null;
        bblLineType?: number | null;
        st?: number | null;
        stFollowFontColor?: number | null;
        stColorRgb?: string | null;
        stColorTheme?: number | null;
        stLineType?: number | null;
        ol?: number | null;
        olFollowFontColor?: number | null;
        olColorRgb?: string | null;
        olColorTheme?: number | null;
        olLineType?: number | null;
        ff?: string | null;
        fs?: number | null;
        clRgb?: string | null;
        clTheme?: number | null;
        script?: string | null;
    } | null;
    fill?: {
        patternType?: string | null;
        fgRgb?: string | null;
        fgTheme?: number | null;
        bgRgb?: string | null;
        bgTheme?: number | null;
    } | null;
    border?: {
        tStyle?: string | null;
        tColor?: string | null;
        tColorTheme?: number | null;
        bStyle?: string | null;
        bColor?: string | null;
        bColorTheme?: number | null;
        lStyle?: string | null;
        lColor?: string | null;
        lColorTheme?: number | null;
        rStyle?: string | null;
        rColor?: string | null;
        rColorTheme?: number | null;
        innerHStyle?: string | null;
        innerHColor?: string | null;
        innerHColorTheme?: number | null;
        innerVStyle?: string | null;
        innerVColor?: string | null;
        innerVColorTheme?: number | null;
        diagUp?: number | null;
        diagDown?: number | null;
        diagStyle?: string | null;
        diagColor?: string | null;
        diagColorTheme?: number | null;
        tlBrStyle?: string | null;
        tlBrColor?: string | null;
        tlBrColorTheme?: number | null;
        tlBcStyle?: string | null;
        tlBcColor?: string | null;
        tlBcColorTheme?: number | null;
        tlMrStyle?: string | null;
        tlMrColor?: string | null;
        tlMrColorTheme?: number | null;
        blTrStyle?: string | null;
        blTrColor?: string | null;
        blTrColorTheme?: number | null;
        mlTrStyle?: string | null;
        mlTrColor?: string | null;
        mlTrColorTheme?: number | null;
        bcTrStyle?: string | null;
        bcTrColor?: string | null;
        bcTrColorTheme?: number | null;
    } | null;
    alignment?: {
        horizontal?: string | null;
        vertical?: string | null;
        wrapText?: number | null;
        shrinkToFit?: number | null;
        indent?: number | null;
        textRotation?: number | null;
        textRotationVertical?: number | null;
        textDirection?: number | null;
        padTop?: number | null;
        padRight?: number | null;
        padBottom?: number | null;
        padLeft?: number | null;
    } | null;
    numFmtPattern?: string | null;
}): Record<string, unknown> | null {
    const style: Record<string, unknown> = {};

    // --- Font ---
    if (params.font?.bl !== null && params.font?.bl !== undefined) style.bl = params.font.bl;
    if (params.font?.it !== null && params.font?.it !== undefined) style.it = params.font.it;
    const underline = buildTextDecoration({
        show: params.font?.ulShow,
        followFontColor: params.font?.ulFollowFontColor,
        colorRgb: params.font?.ulColorRgb,
        colorTheme: params.font?.ulColorTheme,
        lineType: params.font?.ulLineType,
        legacyKind: params.font?.ul,
    });
    if (underline) style.ul = underline;
    const bottomBorderLine = buildTextDecoration({
        show: params.font?.bblShow,
        followFontColor: params.font?.bblFollowFontColor,
        colorRgb: params.font?.bblColorRgb,
        colorTheme: params.font?.bblColorTheme,
        lineType: params.font?.bblLineType,
    });
    if (bottomBorderLine) style.bbl = bottomBorderLine;
    const strike = buildTextDecoration({
        show: params.font?.st,
        followFontColor: params.font?.stFollowFontColor,
        colorRgb: params.font?.stColorRgb,
        colorTheme: params.font?.stColorTheme,
        lineType: params.font?.stLineType,
    });
    if (strike) style.st = strike;
    const overline = buildTextDecoration({
        show: params.font?.ol,
        followFontColor: params.font?.olFollowFontColor,
        colorRgb: params.font?.olColorRgb,
        colorTheme: params.font?.olColorTheme,
        lineType: params.font?.olLineType,
    });
    if (overline) style.ol = overline;
    if (params.font?.ff) style.ff = params.font.ff;
    if (params.font?.fs !== null && params.font?.fs !== undefined) style.fs = params.font.fs;
    const fontColor = buildColorStyle({
        rgb: params.font?.clRgb,
        theme: params.font?.clTheme,
    });
    if (fontColor) style.cl = fontColor;
    const scriptCode = scriptValueToCode(params.font?.script);
    if (scriptCode !== null) style.va = scriptCode;

    // --- Fill ---
    const backgroundColor = buildColorStyle({
        rgb: params.fill?.bgRgb,
        theme: params.fill?.bgTheme,
    });
    if (backgroundColor) style.bg = backgroundColor;
    const foregroundColor = buildColorStyle({
        rgb: params.fill?.fgRgb,
        theme: params.fill?.fgTheme,
    });
    if (foregroundColor) style.fg = foregroundColor;
    if (params.fill?.patternType) {
        style.patternType = params.fill.patternType;
    }

    // --- Number format ---
    if (params.numFmtPattern) {
        style.n = {
            pattern: params.numFmtPattern,
        };
    }

    // --- Alignment ---
    const htCode = horizontalAlignToCode(params.alignment?.horizontal);
    const vtCode = verticalAlignToCode(params.alignment?.vertical);
    if (htCode !== null) style.ht = htCode;
    if (vtCode !== null) style.vt = vtCode;
    if (params.alignment?.wrapText !== null && params.alignment?.wrapText !== undefined) {
        style.tb = params.alignment.wrapText;
    }
    if (params.alignment?.shrinkToFit !== null && params.alignment?.shrinkToFit !== undefined) {
        style.stf = params.alignment.shrinkToFit;
    }
    if (params.alignment?.textDirection !== null && params.alignment?.textDirection !== undefined) {
        style.td = params.alignment.textDirection;
    }
    const padding: Record<string, unknown> = {};
    if (params.alignment?.padTop !== null && params.alignment?.padTop !== undefined) padding.t = params.alignment.padTop;
    if (params.alignment?.padRight !== null && params.alignment?.padRight !== undefined) padding.r = params.alignment.padRight;
    if (params.alignment?.padBottom !== null && params.alignment?.padBottom !== undefined) padding.b = params.alignment.padBottom;
    if (params.alignment?.padLeft !== null && params.alignment?.padLeft !== undefined) padding.l = params.alignment.padLeft;
    if (Object.keys(padding).length > 0) {
        style.pd = padding;
    } else if (params.alignment?.indent !== null && params.alignment?.indent !== undefined) {
        style.indent = params.alignment.indent;
    }
    if (
        (params.alignment?.textRotation !== null && params.alignment?.textRotation !== undefined)
        || (params.alignment?.textRotationVertical !== null && params.alignment?.textRotationVertical !== undefined)
    ) {
        const rotation: Record<string, unknown> = {};
        if (params.alignment?.textRotation !== null && params.alignment?.textRotation !== undefined) {
            rotation.a = params.alignment.textRotation;
        }
        if (params.alignment?.textRotationVertical !== null && params.alignment?.textRotationVertical !== undefined) {
            rotation.v = params.alignment.textRotationVertical;
        }
        if (Object.keys(rotation).length > 0) {
            style.tr = rotation;
        }
    }

    // --- Border ---
    const border: Record<string, unknown> = {};
    const toBorderSide = (
        sideStyle?: string | null,
        sideColor?: string | null,
        sideColorTheme?: number | null
    ): Record<string, unknown> | null => {
        const borderSide: Record<string, unknown> = {};
        const normalizedStyle = normalizeInteger(sideStyle);
        if (normalizedStyle !== null) {
            borderSide.s = normalizedStyle;
        }
        const colorStyle = buildColorStyle({
            rgb: sideColor,
            theme: sideColorTheme,
        });
        if (colorStyle) {
            borderSide.cl = colorStyle;
        }
        return Object.keys(borderSide).length > 0 ? borderSide : null;
    };

    const top = toBorderSide(params.border?.tStyle, params.border?.tColor, params.border?.tColorTheme);
    const bottom = toBorderSide(params.border?.bStyle, params.border?.bColor, params.border?.bColorTheme);
    const left = toBorderSide(params.border?.lStyle, params.border?.lColor, params.border?.lColorTheme);
    const right = toBorderSide(params.border?.rStyle, params.border?.rColor, params.border?.rColorTheme);

    if (top) border.t = top;
    if (bottom) border.b = bottom;
    if (left) border.l = left;
    if (right) border.r = right;

    // Inner borders
    const innerH = toBorderSide(params.border?.innerHStyle, params.border?.innerHColor, params.border?.innerHColorTheme);
    const innerV = toBorderSide(params.border?.innerVStyle, params.border?.innerVColor, params.border?.innerVColorTheme);
    if (innerH) border.h = innerH;
    if (innerV) border.v = innerV;

    // Diagonal / angled borders
    const tlBr = toBorderSide(
        params.border?.tlBrStyle ?? (params.border?.diagDown ? params.border?.diagStyle : null),
        params.border?.tlBrColor ?? (params.border?.diagDown ? params.border?.diagColor : null),
        params.border?.tlBrColorTheme ?? (params.border?.diagDown ? params.border?.diagColorTheme : null)
    );
    const tlBc = toBorderSide(params.border?.tlBcStyle, params.border?.tlBcColor, params.border?.tlBcColorTheme);
    const tlMr = toBorderSide(params.border?.tlMrStyle, params.border?.tlMrColor, params.border?.tlMrColorTheme);
    const blTr = toBorderSide(
        params.border?.blTrStyle ?? (params.border?.diagUp ? params.border?.diagStyle : null),
        params.border?.blTrColor ?? (params.border?.diagUp ? params.border?.diagColor : null),
        params.border?.blTrColorTheme ?? (params.border?.diagUp ? params.border?.diagColorTheme : null)
    );
    const mlTr = toBorderSide(params.border?.mlTrStyle, params.border?.mlTrColor, params.border?.mlTrColorTheme);
    const bcTr = toBorderSide(params.border?.bcTrStyle, params.border?.bcTrColor, params.border?.bcTrColorTheme);
    if (tlBr) border.tl_br = tlBr;
    if (tlBc) border.tl_bc = tlBc;
    if (tlMr) border.tl_mr = tlMr;
    if (blTr) border.bl_tr = blTr;
    if (mlTr) border.ml_tr = mlTr;
    if (bcTr) border.bc_tr = bcTr;

    if (Object.keys(border).length > 0) {
        style.bd = border;
    }

    return Object.keys(style).length > 0 ? style : null;
}

// ---------------------------------------------------------------------------
// Cell payload split / rebuild
// ---------------------------------------------------------------------------

export function splitCellPayloadForStorage(cellData: unknown): {
    textValue: string | null;
    valueType: number | null;
    richTextJsonb: unknown;
    formulaSi: string | null;
    formulaRefJsonb: unknown;
    formulaXfJsonb: unknown;
} {
    if (cellData === null || cellData === undefined) {
        return {
            textValue: null,
            valueType: null,
            richTextJsonb: null,
            formulaSi: null,
            formulaRefJsonb: null,
            formulaXfJsonb: null,
        };
    }

    if (!isRecord(cellData)) {
        const encoded = encodeCellValueAsText(cellData);
        return {
            textValue: encoded.textValue,
            valueType: encoded.valueType,
            richTextJsonb: null,
            formulaSi: null,
            formulaRefJsonb: null,
            formulaXfJsonb: null,
        };
    }

    const record = extractCellRecord(cellData);
    const rawValue = record && 'v' in record ? record.v : null;
    const encoded = encodeCellValueAsText(rawValue);
    return {
        textValue: encoded.textValue,
        valueType: normalizeInteger(record?.t) ?? encoded.valueType,
        richTextJsonb: record?.p ?? null,
        formulaSi: normalizeTrimmedText(record?.si),
        formulaRefJsonb: record?.ref ?? null,
        formulaXfJsonb: record?.xf ?? null,
    };
}

const NUMERIC_TEXT_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const NUMERIC_COLUMN_TYPES = new Set([
    'number',
    'numeric',
    'integer',
    'decimal',
    'float',
    'double',
    'currency',
    'percentage',
    'percent',
]);
const DATE_COLUMN_TYPES = new Set([
    'date',
    'datetime',
    'created_at',
    'updated_at',
    'createdat',
    'updatedat',
]);

function normalizeColumnMetadata(value: string | null | undefined): string {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isIdentifierTextColumn(columnName: string | null | undefined): boolean {
    const compactName = normalizeColumnMetadata(columnName).replace(/[^a-z0-9]/g, '');
    return compactName.includes('contact')
        || compactName.includes('phone')
        || compactName.includes('mobile')
        || compactName.includes('telephone')
        || compactName.includes('whatsapp');
}

/**
 * Resolves the canonical text storage into the Univer value type expected for
 * a specific column. This is shared by writes and hydration so legacy rows are
 * corrected immediately without requiring a destructive data migration.
 */
export function normalizeCellTextForColumn(params: {
    textValue: string | null;
    valueType?: number | null;
    columnName?: string | null;
    columnDataType?: string | null;
    formatPattern?: string | null;
}): { textValue: string | null; valueType: number | null } {
    if (params.textValue === null || params.textValue === undefined) {
        return {
            textValue: null,
            valueType: params.valueType ?? null,
        };
    }

    if (params.valueType === STRUCTURED_CELL_VALUE_TYPE) {
        return {
            textValue: params.textValue,
            valueType: params.valueType,
        };
    }

    const trimmedValue = params.textValue.trim();
    const columnType = normalizeColumnMetadata(params.columnDataType);
    const isDateColumn = DATE_COLUMN_TYPES.has(columnType)
        || Boolean(params.formatPattern && isDateFormatPattern(params.formatPattern));

    if (isDateColumn && trimmedValue !== '') {
        if (NUMERIC_TEXT_RE.test(trimmedValue)) {
            return { textValue: trimmedValue, valueType: 2 };
        }

        const parsedDate = new Date(trimmedValue);
        if (!Number.isNaN(parsedDate.getTime())) {
            return {
                textValue: String(jsDateToExcelSerial(parsedDate)),
                valueType: 2,
            };
        }
    }

    if (
        NUMERIC_COLUMN_TYPES.has(columnType)
        && NUMERIC_TEXT_RE.test(trimmedValue)
    ) {
        return { textValue: trimmedValue, valueType: 2 };
    }

    // A contact column configured as text is an identifier and must stay text.
    // Contact columns configured as number are handled above as real numbers.
    if (isIdentifierTextColumn(params.columnName)) {
        return { textValue: params.textValue, valueType: 4 };
    }

    return {
        textValue: params.textValue,
        valueType: params.valueType ?? 1,
    };
}

function encodeCellValueAsText(value: unknown): {
    textValue: string | null;
    valueType: number | null;
} {
    if (value === null || value === undefined) {
        return { textValue: null, valueType: null };
    }

    if (typeof value === 'string') {
        return { textValue: value, valueType: 1 };
    }

    if (typeof value === 'number') {
        return Number.isFinite(value)
            ? { textValue: String(value), valueType: 2 }
            : { textValue: null, valueType: null };
    }

    if (typeof value === 'boolean') {
        return { textValue: value ? 'true' : 'false', valueType: 3 };
    }

    try {
        const serialized = JSON.stringify(value);
        return serialized === undefined
            ? { textValue: null, valueType: null }
            : { textValue: serialized, valueType: STRUCTURED_CELL_VALUE_TYPE };
    } catch {
        return { textValue: String(value), valueType: 1 };
    }
}

function decodeCellValueFromText(textValue: string, valueType?: number | null): unknown {
    switch (valueType) {
        case 2: {
            const parsed = Number(textValue);
            return Number.isFinite(parsed) ? parsed : textValue;
        }
        case 3:
            if (textValue === 'true') return true;
            if (textValue === 'false') return false;
            return textValue;
        case STRUCTURED_CELL_VALUE_TYPE:
            try {
                return JSON.parse(textValue);
            } catch {
                return textValue;
            }
        case 1:
        case 4:
        default:
            return textValue;
    }
}

function buildBaseCellPayloadFromStorage(params: {
    textValue: string | null;
    valueType?: number | null;
    richTextJsonb?: unknown;
    formula?: string | null;
    formulaSi?: string | null;
    formulaRefJsonb?: unknown;
    formulaXfJsonb?: unknown;
}): unknown {
    const payload: Record<string, unknown> = {};

    if (params.textValue !== null && params.textValue !== undefined) {
        payload.v = decodeCellValueFromText(params.textValue, params.valueType);
    }

    if (params.valueType !== null && params.valueType !== undefined && params.valueType >= 1 && params.valueType <= 4) {
        payload.t = params.valueType;
    }

    if (params.richTextJsonb !== null && params.richTextJsonb !== undefined) {
        payload.p = params.richTextJsonb;
    }

    if (params.formula && params.formula.trim() !== '') {
        payload.f = params.formula;
    }

    if (params.formulaSi && params.formulaSi.trim() !== '') {
        payload.si = params.formulaSi;
    }

    if (params.formulaRefJsonb !== null && params.formulaRefJsonb !== undefined) {
        payload.ref = params.formulaRefJsonb;
    }

    if (params.formulaXfJsonb !== null && params.formulaXfJsonb !== undefined) {
        payload.xf = params.formulaXfJsonb;
    }

    if (Object.keys(payload).length === 0) {
        return null;
    }

    return Object.keys(payload).length === 1 && 'v' in payload
        ? payload.v ?? null
        : payload;
}

function applyStyleToPayload(payload: unknown, style: Record<string, unknown>): unknown {
    if (isRecord(payload)) {
        if (isRecord(payload.a)) {
            return {
                ...payload,
                a: {
                    ...(payload.a as Record<string, unknown>),
                    s: style,
                },
            };
        }

        return {
            ...payload,
            s: style,
        };
    }

    if (payload === null || payload === undefined) {
        return { s: style };
    }

    return {
        v: payload,
        s: style,
    };
}

export function rebuildCellPayloadFromStorage(params: {
    textValue: string | null;
    valueType?: number | null;
    richTextJsonb?: unknown;
    formula?: string | null;
    formulaSi?: string | null;
    formulaRefJsonb?: unknown;
    formulaXfJsonb?: unknown;
    style?: unknown;
}): unknown {
    const basePayload = buildBaseCellPayloadFromStorage(params);
    const styleRecord = isRecord(params.style)
        ? params.style as Record<string, unknown>
        : null;

    return styleRecord
        ? applyStyleToPayload(basePayload, styleRecord)
        : basePayload;
}
