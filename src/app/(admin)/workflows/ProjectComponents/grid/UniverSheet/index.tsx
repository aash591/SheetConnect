'use client';

import '@univerjs/preset-sheets-core/lib/index.css';
import '@univerjs/preset-sheets-conditional-formatting/lib/index.css';
import '@univerjs/preset-sheets-data-validation/lib/index.css';
import '@univerjs/preset-sheets-filter/lib/index.css';
import '@univerjs/preset-sheets-find-replace/lib/index.css';
import '@univerjs/preset-sheets-sort/lib/index.css';
import '@univerjs/preset-sheets-hyper-link/lib/index.css';

import { UniverSheetsCorePreset } from '@univerjs/preset-sheets-core';
import UniverPresetSheetsCoreEnUS from '@univerjs/preset-sheets-core/locales/en-US';

import { UniverSheetsConditionalFormattingPreset } from '@univerjs/preset-sheets-conditional-formatting';
import UniverPresetSheetsConditionalFormattingEnUS from '@univerjs/preset-sheets-conditional-formatting/locales/en-US';

import { UniverSheetsDataValidationPreset } from '@univerjs/preset-sheets-data-validation';
import UniverPresetSheetsDataValidationEnUS from '@univerjs/preset-sheets-data-validation/locales/en-US';

import { UniverSheetsFilterPreset } from '@univerjs/preset-sheets-filter';
import UniverPresetSheetsFilterEnUS from '@univerjs/preset-sheets-filter/locales/en-US';

import { UniverSheetsFindReplacePreset } from '@univerjs/preset-sheets-find-replace';
import UniverPresetSheetsFindReplaceEnUS from '@univerjs/preset-sheets-find-replace/locales/en-US';

import { UniverSheetsSortPreset } from '@univerjs/preset-sheets-sort';
import UniverPresetSheetsSortEnUS from '@univerjs/preset-sheets-sort/locales/en-US';

import { UniverSheetsHyperLinkPreset } from '@univerjs/preset-sheets-hyper-link';
import UniverPresetSheetsHyperLinkEnUS from '@univerjs/preset-sheets-hyper-link/locales/en-US';

import { IAuthzIoService, ICommandService, LocaleType, mergeLocales, ThemeService, Univer, UserManagerService } from '@univerjs/core';
import { HoverManagerService, SheetPermissionUserManagerService } from '@univerjs/sheets-ui';
import { IContextMenuService } from '@univerjs/ui';

import { useCallback, useEffect, useRef, useState } from 'react';
import { isDarkTheme, subscribeToTheme } from '@/components/providers/ColorThemeProvider';
import { useProjectPermissions } from '@/hooks/useProjectPermissions';
import { useToast } from '@/components/ui/Toast';
import { createUniver } from './createUniver';
import { ImageViewModal } from '@workflows/Actions/FormFields/ImageViewModal';

// Types
import type { SheetData, SheetColumn, UniverSheetProps, SheetTable } from './types';
export type { SheetData, SheetColumn, SheetTable, UniverSheetProps } from './types';

// Constants and utilities
import {
    DEFAULT_HEADER_STYLE,
    ATTACHMENT_HYDRATION_BATCH_SIZE,
    BACKGROUND_SHEET_ROW_LOAD_LIMIT,
    INITIAL_SHEET_ROW_LOAD_LIMIT,
    LARGE_PASTE_IMPORT_CELL_THRESHOLD,
    LARGE_PASTE_IMPORT_ROW_THRESHOLD,
    PASTE_PROCESSING_YIELD_INTERVAL,
    RENAME_DEBOUNCE_DELAY,
    WORKBOOK_HYDRATION_BATCH_SIZE,
    WORKBOOK_ROW_BUFFER,
} from './constants';
import { getSheetMenuConfig } from './menuConfig';
import { isAttachmentUrl, extractAttachmentFileName, normalizeCellData, isImageUrl } from './utils';
import { convertToWorkbook } from './workbookConverter';
import {
    loadSheetPermissionBootstrap,
    ProjectSheetAuthzService,
    saveSheetPermissionResources,
    toUniverCollaborator,
} from './sheetPermissionAuthz';

// API functions
import {
    loadSheetData as fetchSheetData,
    loadTableRowsPage,
    saveBatchCellEdit,
    saveBulkStyleUpdates,
    type BulkPasteProgress,
    saveBulkPaste,
    saveLargePasteImport,
    saveHeaderCellEdit,
    createRow,
    finalizeDeferredPasteActions,
    insertRows,
    deleteAllRows,
    deleteRows,
    renameSheet as apiRenameSheet,
    createSheet as apiCreateSheet,
    deleteSheet as apiDeleteSheet,
    renameColumn,
    reorderColumns as apiReorderColumns,
    duplicateTable,
    updateTabColor,
    saveTableLayout,
    subscribeToPendingCellEditRequests
} from './api';
import type { SheetWriteRequestOptions } from './api';

// Components
import { ErrorDisplay, ErrorOverlay } from './components/StateDisplay';
import { deleteCachedWorkbook, readCachedWorkbook, writeCachedWorkbook } from './browserCache';
// AddColumnModal removed
import TableSkeleton from './components/TableSkeleton';
import SheetLoadProgress from './components/SheetLoadProgress';

const moveArrayItems = <T,>(items: T[], start: number, count: number, target: number): T[] | null => {
    if (
        start < 0 ||
        count <= 0 ||
        target < 0 ||
        target > items.length ||
        start + count > items.length ||
        (target > start && target < start + count)
    ) {
        return null;
    }

    const next = [...items];
    const movedItems = next.slice(start, start + count);
    next.splice(start, count);

    const insertAt = start > target ? target : target - count;
    next.splice(insertAt, 0, ...movedItems);

    return next;
};

function normalizeCellDataForSaveComparison(cellData: unknown): unknown {
    if (Array.isArray(cellData)) {
        return cellData.map((item) => normalizeCellDataForSaveComparison(item));
    }

    if (!cellData || typeof cellData !== 'object') {
        return cellData;
    }

    const record = cellData as Record<string, unknown>;
    const normalized: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
        if (key === 't') continue;

        const value = normalizeCellDataForSaveComparison(record[key]);
        if (value !== undefined) {
            normalized[key] = value;
        }
    }

    return normalized;
}

function hasMeaningfulCellEdit(currentValue: unknown, nextValue: unknown): boolean {
    return JSON.stringify(normalizeCellDataForSaveComparison(currentValue))
        !== JSON.stringify(normalizeCellDataForSaveComparison(nextValue));
}

function isCellRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function hasMeaningfulCellPayloadValue(value: unknown): boolean {
    if (value === null || value === undefined) {
        return false;
    }

    if (typeof value === 'string') {
        return value.trim() !== '';
    }

    if (Array.isArray(value)) {
        return value.length > 0;
    }

    if (isCellRecord(value)) {
        return Object.keys(value).length > 0;
    }

    return true;
}

function shouldCollapseIncomingCellEditToNull(incoming: Record<string, unknown>): boolean {
    const candidate = isCellRecord(incoming.a)
        ? incoming.a as Record<string, unknown>
        : incoming;

    if (!('v' in candidate)) {
        return false;
    }

    if (candidate.v !== null && candidate.v !== undefined && candidate.v !== '') {
        return false;
    }

    return !['s', 'p', 'f', 'si', 'ref', 'xf', 'custom'].some((key) => (
        key in candidate && hasMeaningfulCellPayloadValue(candidate[key])
    ));
}

function deepMergeCellObjects(
    target: Record<string, unknown>,
    source: Record<string, unknown>
): Record<string, unknown> {
    const result = { ...target };

    for (const key of Object.keys(source)) {
        const sourceValue = source[key];
        const targetValue = target[key];

        if (isCellRecord(sourceValue) && isCellRecord(targetValue)) {
            result[key] = deepMergeCellObjects(targetValue, sourceValue);
        } else {
            result[key] = sourceValue;
        }
    }

    return result;
}

function hasExplicitCellValue(value: unknown): boolean {
    if (!isCellRecord(value)) {
        return false;
    }

    const nestedValue = value.a;
    if (isCellRecord(nestedValue)) {
        return 'v' in nestedValue;
    }

    return 'v' in value;
}

function hasSupplementalCellPayload(value: unknown): boolean {
    if (!isCellRecord(value)) {
        return false;
    }

    const payloadKeys = ['s', 'p', 'f', 'si', 'ref', 'xf', 'custom', 't'];
    const nestedValue = value.a;

    if (isCellRecord(nestedValue)) {
        return payloadKeys.some((key) => key in nestedValue);
    }

    return payloadKeys.some((key) => key in value);
}

function extractComparableCellValue(value: unknown): unknown {
    if (!isCellRecord(value)) {
        return value;
    }

    const nestedValue = value.a;
    if (isCellRecord(nestedValue) && 'v' in nestedValue) {
        return nestedValue.v;
    }

    if ('v' in value) {
        return value.v;
    }

    return undefined;
}

function normalizeCellStructureForStyleComparison(value: unknown, wrapPrimitive = true): unknown {
    if (Array.isArray(value)) {
        return value.map((item) => normalizeCellStructureForStyleComparison(item, false));
    }

    if (value === undefined) {
        return undefined;
    }

    if (!isCellRecord(value)) {
        if (!wrapPrimitive || value === null) {
            return value;
        }

        return { v: value };
    }

    const normalized: Record<string, unknown> = {};

    for (const [key, nestedValue] of Object.entries(value)) {
        const comparableValue = normalizeCellStructureForStyleComparison(nestedValue, false);
        if (comparableValue !== undefined) {
            normalized[key] = comparableValue;
        }
    }

    return normalized;
}

function stripCellStylePayloadForComparison(value: unknown): unknown {
    const normalizedValue = normalizeCellStructureForStyleComparison(value);

    if (Array.isArray(normalizedValue)) {
        return normalizedValue.map((item) => stripCellStylePayloadForComparison(item));
    }

    if (!isCellRecord(normalizedValue)) {
        return normalizedValue;
    }

    const stripped: Record<string, unknown> = {};

    for (const [key, nestedValue] of Object.entries(normalizedValue)) {
        if (key === 's') {
            continue;
        }

        const nextValue = key === 'a'
            ? stripCellStylePayloadForComparison(nestedValue)
            : nestedValue;

        if (nextValue !== undefined) {
            stripped[key] = nextValue;
        }
    }

    return stripped;
}

function normalizeCellContentForStyleComparison(value: unknown): unknown {
    const normalized = normalizeCellDataForSaveComparison(
        stripCellStylePayloadForComparison(value)
    );

    const collapseEmptyContent = (candidate: unknown): unknown => {
        if (candidate === undefined || candidate === null || candidate === '') {
            return null;
        }

        if (Array.isArray(candidate)) {
            return candidate.map((item) => collapseEmptyContent(item));
        }

        if (!isCellRecord(candidate)) {
            return candidate;
        }

        const collapsed = Object.fromEntries(
            Object.entries(candidate)
                .map(([key, nestedValue]) => [key, collapseEmptyContent(nestedValue)] as const)
                .filter(([, nestedValue]) => nestedValue !== null)
        );

        return Object.keys(collapsed).length > 0 ? collapsed : null;
    };

    return collapseEmptyContent(normalized);
}

function hasStyleOnlyCellEdit(currentValue: unknown, nextValue: unknown): boolean {
    if (!hasMeaningfulCellEdit(currentValue, nextValue)) {
        return false;
    }

    return JSON.stringify(normalizeCellContentForStyleComparison(currentValue))
        === JSON.stringify(normalizeCellContentForStyleComparison(nextValue));
}

function getRowVisualIndex(row: Record<string, unknown>, arrayIndex: number): number {
    const storedIndex = (row as any)._rowIndex ?? (row as any).data?._rowIndex;
    return typeof storedIndex === 'number' ? storedIndex : (arrayIndex + 1);
}

function buildRowsByVisualIndex(
    rows: Record<string, unknown>[]
): Map<number, Record<string, unknown>> {
    const rowsByVisualIndex = new Map<number, Record<string, unknown>>();

    rows.forEach((row, arrayIndex) => {
        if (!row) {
            return;
        }

        rowsByVisualIndex.set(getRowVisualIndex(row, arrayIndex), row);
    });

    return rowsByVisualIndex;
}

function getWorkbookStructureSignature(sheetData: SheetData): string {
    return JSON.stringify(sheetData.tables.map((table) => ({
        id: table.id,
        displayName: table.displayName,
        tabColor: table.tabColor ?? null,
        layout: table.layout ?? null,
        columns: table.columns.map((column) => ({
            id: column.id,
            columnName: column.columnName,
            displayName: column.displayName,
            dataType: column.dataType,
            order: column.order,
            data: column.data ?? null,
        })),
    })));
}

function hasPersistableCellForNewRowCreation(value: unknown): boolean {
    if (value === null || value === undefined) {
        return false;
    }

    if (typeof value !== 'object') {
        return String(value) !== '';
    }

    const record = value as Record<string, unknown>;
    const nestedRecord = isCellRecord(record.a) ? record.a : null;
    const recordsToCheck = nestedRecord ? [record, nestedRecord] : [record];

    return recordsToCheck.some((candidate) => {
        if ('v' in candidate && candidate.v !== null && candidate.v !== undefined && candidate.v !== '') {
            return true;
        }

        return ['s', 'p', 'f', 'si', 'ref', 'xf', 'custom'].some((key) => (
            key in candidate && hasMeaningfulCellPayloadValue(candidate[key])
        ));
    });
}

function matrixRowHasPersistableNewRowCell(cols: Record<string, unknown>): boolean {
    return Object.values(cols).some((cellData) => (
        hasPersistableCellForNewRowCreation(
            mergeCellEditForPersistence(undefined, cellData ?? null)
        )
    ));
}

function mergeCellEditForPersistence(existing: unknown, incoming: unknown): unknown {
    if (incoming === null) {
        return null;
    }

    if (incoming === undefined) {
        return existing;
    }

    let existingObject: Record<string, unknown> = {};
    if (existing !== null && existing !== undefined) {
        if (isCellRecord(existing)) {
            existingObject = existing;
        } else {
            existingObject = { v: existing };
        }
    }

    if (!isCellRecord(incoming)) {
        return incoming;
    }

    const incomingObject = incoming;
    if (shouldCollapseIncomingCellEditToNull(incomingObject)) {
        return null;
    }

    if (isCellRecord(existingObject.a) && isCellRecord(incomingObject.a)) {
        const existingA = existingObject.a as Record<string, unknown>;
        const incomingA = incomingObject.a as Record<string, unknown>;
        const shouldDropNestedType = ('v' in incomingA) && !('t' in incomingA);

        return {
            ...existingObject,
            ...incomingObject,
            a: {
                ...existingA,
                ...incomingA,
                ...(shouldDropNestedType ? { t: undefined } : {}),
                v: 'v' in incomingA ? incomingA.v : existingA.v,
                s: ('s' in incomingA)
                    ? (existingA.s && incomingA.s && isCellRecord(existingA.s) && isCellRecord(incomingA.s)
                        ? deepMergeCellObjects(existingA.s as Record<string, unknown>, incomingA.s as Record<string, unknown>)
                        : incomingA.s)
                    : existingA.s,
                f: 'f' in incomingA ? incomingA.f : existingA.f,
                p: 'p' in incomingA ? incomingA.p : existingA.p,
                si: 'si' in incomingA ? incomingA.si : existingA.si,
                ref: 'ref' in incomingA ? incomingA.ref : existingA.ref,
                xf: 'xf' in incomingA ? incomingA.xf : existingA.xf,
                custom: 'custom' in incomingA ? incomingA.custom : existingA.custom,
            },
        };
    }

    const shouldDropType = ('v' in incomingObject) && !('t' in incomingObject);

    return {
        ...existingObject,
        ...incomingObject,
        ...(shouldDropType ? { t: undefined } : {}),
        v: 'v' in incomingObject ? incomingObject.v : existingObject.v,
        s: ('s' in incomingObject)
            ? (existingObject.s && incomingObject.s && isCellRecord(existingObject.s) && isCellRecord(incomingObject.s)
                ? deepMergeCellObjects(existingObject.s as Record<string, unknown>, incomingObject.s as Record<string, unknown>)
                : incomingObject.s)
            : existingObject.s,
        f: 'f' in incomingObject ? incomingObject.f : existingObject.f,
        p: 'p' in incomingObject ? incomingObject.p : existingObject.p,
        si: 'si' in incomingObject ? incomingObject.si : existingObject.si,
        ref: 'ref' in incomingObject ? incomingObject.ref : existingObject.ref,
        xf: 'xf' in incomingObject ? incomingObject.xf : existingObject.xf,
        custom: 'custom' in incomingObject ? incomingObject.custom : existingObject.custom,
    };
}

const NO_OP_EDIT_PENDING_WINDOW_MS = 2000;
const BACKGROUND_ROW_HYDRATION_TRIGGER = 'sheetconnect.background-load';
const STYLE_ONLY_WRITE_DEBOUNCE_MS = 400;
const TABLE_LAYOUT_WRITE_DEBOUNCE_MS = 250;
const SHEET_REVEAL_DURATION_MS = 160;
const SKELETON_FADE_DURATION_MS = 140;
const SKELETON_UNMOUNT_DELAY_MS = 180;
const SHEET_REVEAL_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const CONTAINER_READY_DIMENSION_PX = 40;
const KEYBOARD_SELECT_ALL_DELETE_WINDOW_MS = 3000;
const SHEET_SESSION_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHED_SHEET_SESSIONS = 4;
interface BackgroundHydrationProgress {
    visible: boolean;
    progress: number | null;
}

interface CachedSheetSession {
    sheetData: SheetData;
    lastAccessedAt: number;
}

interface AttachmentHydrationJob {
    univerAPI: ReturnType<typeof createUniver>['univerAPI'];
    table: SheetTable;
    rows: Record<string, unknown>[];
}

interface PendingStyleWriteRow {
    rowId: string;
    rowData: Record<string, unknown>;
    updates: Record<string, unknown>;
}

interface PendingStyleWriteBatch {
    timer: NodeJS.Timeout | null;
    inFlight: Promise<void> | null;
    rows: Map<string, PendingStyleWriteRow>;
    options?: SheetWriteRequestOptions;
}

interface BulkWriteProgressState {
    totalRows: number;
    processedRows: number;
}

const INITIAL_LOAD_PROGRESS_STEPS: Array<{ match: string; progress: number }> = [
    { match: 'Initializing...', progress: 8 },
    { match: 'Loading Project Data...', progress: 14 },
    { match: 'Fetching spreadsheet data for project...', progress: 28 },
    { match: 'Parsing response...', progress: 42 },
    { match: 'Building spreadsheet...', progress: 58 },
    { match: 'Initializing Univer...', progress: 72 },
    { match: 'Creating workbook...', progress: 86 },
    { match: 'Setting up auto-save...', progress: 94 },
    { match: 'Ready!', progress: 100 },
];

const sheetSessionCache = new Map<string, CachedSheetSession>();
const pendingSheetSessionLoads = new Map<string, Promise<SheetData | null>>();
interface PendingTableLayoutWrite {
    timer: ReturnType<typeof setTimeout> | null;
    columnWidths: Record<number, number>;
    rowHeights: Record<number, number>;
    writeChain: Promise<void>;
}
const pendingTableLayoutWrites = new Map<string, PendingTableLayoutWrite>();

const flushQueuedTableLayoutUpdate = async (tableId: string): Promise<void> => {
    const pendingWrite = pendingTableLayoutWrites.get(tableId);
    if (!pendingWrite) {
        return;
    }

    if (pendingWrite.timer) {
        clearTimeout(pendingWrite.timer);
        pendingWrite.timer = null;
    }

    const columnWidths = pendingWrite.columnWidths;
    const rowHeights = pendingWrite.rowHeights;
    pendingWrite.columnWidths = {};
    pendingWrite.rowHeights = {};

    if (Object.keys(columnWidths).length === 0 && Object.keys(rowHeights).length === 0) {
        return pendingWrite.writeChain;
    }

    pendingWrite.writeChain = pendingWrite.writeChain
        .catch(() => undefined)
        .then(async () => {
            const saved = await saveTableLayout(tableId, {
                ...(Object.keys(columnWidths).length > 0 ? { columnWidths } : {}),
                ...(Object.keys(rowHeights).length > 0 ? { rowHeights } : {}),
            });

            if (!saved) {
                throw new Error('Failed to save table layout');
            }
        });

    const cleanup = () => {
        if (
            pendingTableLayoutWrites.get(tableId) === pendingWrite
            && pendingWrite.timer === null
            && Object.keys(pendingWrite.columnWidths).length === 0
            && Object.keys(pendingWrite.rowHeights).length === 0
        ) {
            pendingTableLayoutWrites.delete(tableId);
        }
    };
    void pendingWrite.writeChain.then(cleanup, cleanup);

    return pendingWrite.writeChain;
};

const queueTableLayoutUpdate = (
    tableId: string,
    layout: {
        columnWidths?: Record<number, number>;
        rowHeights?: Record<number, number>;
    }
): void => {
    const pendingWrite = pendingTableLayoutWrites.get(tableId) ?? {
        timer: null,
        columnWidths: {},
        rowHeights: {},
        writeChain: Promise.resolve(),
    };

    Object.assign(pendingWrite.columnWidths, layout.columnWidths ?? {});
    Object.assign(pendingWrite.rowHeights, layout.rowHeights ?? {});

    if (pendingWrite.timer) {
        clearTimeout(pendingWrite.timer);
    }

    pendingWrite.timer = setTimeout(() => {
        void flushQueuedTableLayoutUpdate(tableId).catch((error) => {
            console.error('Error saving table layout:', error);
        });
    }, TABLE_LAYOUT_WRITE_DEBOUNCE_MS);

    pendingTableLayoutWrites.set(tableId, pendingWrite);
};

const createEmptyHydrationProgress = (): BackgroundHydrationProgress => ({
    visible: false,
    progress: null,
});

const getSheetSessionCacheKey = (projectId: string): string => projectId;

const getCachedSheetSession = (projectId: string): SheetData | null => {
    const cacheKey = getSheetSessionCacheKey(projectId);
    const cachedSession = sheetSessionCache.get(cacheKey);
    if (!cachedSession) {
        return null;
    }

    if (cachedSession.sheetData.projectId !== projectId) {
        sheetSessionCache.delete(cacheKey);
        return null;
    }

    if (Date.now() - cachedSession.lastAccessedAt > SHEET_SESSION_CACHE_TTL_MS) {
        sheetSessionCache.delete(cacheKey);
        return null;
    }

    cachedSession.lastAccessedAt = Date.now();
    return cachedSession.sheetData;
};

const setCachedSheetSession = (projectId: string, sheetData: SheetData): void => {
    if (sheetData.projectId !== projectId) {
        return;
    }

    const cacheKey = getSheetSessionCacheKey(projectId);
    sheetSessionCache.delete(cacheKey);
    sheetSessionCache.set(cacheKey, { sheetData, lastAccessedAt: Date.now() });

    while (sheetSessionCache.size > MAX_CACHED_SHEET_SESSIONS) {
        const oldestCacheKey = sheetSessionCache.keys().next().value as string | undefined;
        if (!oldestCacheKey) {
            break;
        }
        sheetSessionCache.delete(oldestCacheKey);
    }

    void writeCachedWorkbook(projectId, sheetData);
};

const clearCachedSheetSession = (projectId: string): void => {
    const cacheKey = getSheetSessionCacheKey(projectId);
    sheetSessionCache.delete(cacheKey);
    pendingSheetSessionLoads.delete(cacheKey);
};

const yieldToBrowser = async (): Promise<void> => {
    if (typeof window === 'undefined') {
        return;
    }

    await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
    });
};

const yieldToWorkbookPaint = async (): Promise<void> => {
    if (typeof window === 'undefined' || document.visibilityState === 'hidden') {
        await yieldToBrowser();
        return;
    }

    await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => resolve());
    });
};

const formatProgressCount = (value: number): string => {
    const safeValue = Math.max(0, Math.floor(value));

    try {
        return new Intl.NumberFormat('en', {
            notation: safeValue >= 1000 ? 'compact' : 'standard',
            maximumFractionDigits: 1,
        }).format(safeValue);
    } catch {
        return safeValue.toLocaleString();
    }
};

const getInitialLoadProgress = (status: string): number => {
    const matchedStep = INITIAL_LOAD_PROGRESS_STEPS.find((step) => status.includes(step.match));
    return matchedStep?.progress ?? 18;
};

const getBackgroundHydrationProgressValue = (
    sheetData: SheetData,
    preferredTableId?: string | null
): number | null => {
    let totalLoadedRows = 0;
    let totalExpectedRows = 0;
    let hasTrackableRows = false;
    const scopedTables = preferredTableId
        ? sheetData.tables.filter((table) => table.id === preferredTableId)
        : sheetData.tables;
    const hasPendingTables = scopedTables.some((table) => table.hasMoreRows === true);

    scopedTables.forEach((table) => {
        const loadedRows = Math.max(0, table.loadedRows ?? table.rows.length ?? 0);
        const knownTotalRows = typeof table.totalRows === 'number' ? Math.max(0, table.totalRows) : 0;

        if (knownTotalRows <= 0) {
            return;
        }

        hasTrackableRows = true;
        totalLoadedRows += Math.min(loadedRows, knownTotalRows);
        totalExpectedRows += knownTotalRows;
    });

    if (!hasTrackableRows || totalExpectedRows <= 0) {
        return hasPendingTables ? null : 100;
    }

    const rawProgress = (totalLoadedRows / totalExpectedRows) * 100;
    const cappedProgress = Math.max(0, Math.min(hasPendingTables ? 99 : 100, rawProgress));

    return hasPendingTables ? Math.max(0, cappedProgress) : cappedProgress;
};

const remapColumnWidthsForMove = (
    columnWidths: Record<number, number> | undefined,
    realColumnCount: number,
    sourceStart: number,
    count: number,
    target: number
): Record<number, number> | undefined => {
    if (!columnWidths) {
        return undefined;
    }

    const realColumnWidths = Array.from({ length: realColumnCount }, (_, index) => columnWidths[index]);
    const reorderedRealWidths = moveArrayItems(realColumnWidths, sourceStart, count, target);

    if (!reorderedRealWidths) {
        return undefined;
    }

    const reorderedWidths: Record<number, number> = {};

    reorderedRealWidths.forEach((width, index) => {
        if (typeof width === 'number') {
            reorderedWidths[index] = width;
        }
    });

    Object.entries(columnWidths).forEach(([key, width]) => {
        const index = Number(key);
        if (!Number.isNaN(index) && index >= realColumnCount) {
            reorderedWidths[index] = width;
        }
    });

    return reorderedWidths;
};

const UniverSheet = function ({ projectId, tableId }: UniverSheetProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const univerRef = useRef<ReturnType<typeof createUniver> | null>(null);

    useEffect(() => subscribeToTheme(() => {
        const theme = univerRef.current?.univer.__getInjector().get(ThemeService);
        if (theme && theme.darkMode !== isDarkTheme()) theme.setDarkMode(isDarkTheme());
    }), []);

    const commandServiceRef = useRef<any>(null);
    const rowCreationPromisesRef = useRef<Map<string, Promise<any>>>(new Map());
    const rowEditPromisesRef = useRef<Map<string, Promise<void>>>(new Map());
    const pendingStyleWriteBatchesRef = useRef<Map<string, PendingStyleWriteBatch>>(new Map());
    const copySourceRef = useRef<string | null>(null);
    const sheetIdMapRef = useRef<Map<string, string>>(new Map());
    const skipHyperlinkSaveRef = useRef(false);
    const backgroundLoadAbortRef = useRef<AbortController | null>(null);
    const backgroundProgressHideTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const keyboardSelectAllDeleteIntentRef = useRef<{ expiresAt: number } | null>(null);
    const fullTableClearOverrideRef = useRef<(() => Promise<boolean>) | null>(null);
    const clearingTableIdsRef = useRef<Set<string>>(new Set());
    const restoredSheetCacheRef = useRef(false);
    const freshSheetDataPromiseRef = useRef<Promise<SheetData | null> | null>(null);
    const attachmentHydrationQueueRef = useRef<AttachmentHydrationJob[]>([]);
    const attachmentHydrationActiveRef = useRef(false);
    const attachmentHydrationTimerRef = useRef<number | null>(null);
    const zeroBasedRowHeaderCountsRef = useRef<Map<string, number>>(new Map());
    const activeProjectIdRef = useRef(projectId);
    activeProjectIdRef.current = projectId;

    // State
    const [isLoading, setIsLoading] = useState(true);
    const [renderSkeleton, setRenderSkeleton] = useState(true);
    const [pendingCellEditCount, setPendingCellEditCount] = useState(0);
    const [pendingBulkClearCount, setPendingBulkClearCount] = useState(0);
    const [showPendingCellEditIndicator, setShowPendingCellEditIndicator] = useState(false);
    const [pendingCellEditIndicatorCycle, setPendingCellEditIndicatorCycle] = useState(0);
    const [pendingPasteWriteCount, setPendingPasteWriteCount] = useState(0);
    const [pendingStyleWriteCount, setPendingStyleWriteCount] = useState(0);
    const [bulkWriteProgress, setBulkWriteProgress] = useState<BulkWriteProgressState | null>(null);
    const [imagePreview, setImagePreview] = useState<{ url: string; alt: string } | null>(null);

    // Smooth skeleton unmount
    useEffect(() => {
        if (!isLoading) {
            const t = setTimeout(() => setRenderSkeleton(false), SKELETON_UNMOUNT_DELAY_MS);
            return () => clearTimeout(t);
        } else {
            setRenderSkeleton(true);
        }
    }, [isLoading]);

    const [error, setError] = useState<string | null>(null);
    const [status, setStatus] = useState<string>('Initializing...');
    const sheetDataRef = useRef<SheetData | null>(null);
    const pendingCellEditIndicatorTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const hadPendingSaveRef = useRef(false);
    const [backgroundHydrationProgress, setBackgroundHydrationProgress] = useState<BackgroundHydrationProgress>(createEmptyHydrationProgress);
    const backgroundHydrationProgressRef = useRef<BackgroundHydrationProgress>(createEmptyHydrationProgress());

    useEffect(() => {
        backgroundHydrationProgressRef.current = backgroundHydrationProgress;
    }, [backgroundHydrationProgress]);

    /**
     * Univer uses zero-based row coordinates internally but displays row + 1.
     * Override only the visible labels so row 0 remains the header row and all
     * persistence, formulas, permissions, and insertion coordinates stay stable.
     */
    const applyZeroBasedRowHeaders = useCallback((sheet: any): boolean => {
        if (!sheet || typeof sheet.customizeRowHeader !== 'function') {
            return false;
        }

        const sheetId = String(sheet.getSheetId?.() ?? '');
        const rawRowCount = Number(sheet.getMaxRows?.() ?? 0);
        if (!sheetId || !Number.isSafeInteger(rawRowCount) || rawRowCount <= 0) {
            return false;
        }

        if (zeroBasedRowHeaderCountsRef.current.get(sheetId) === rawRowCount) {
            return true;
        }

        const rowsCfg: Record<number, string> = {};
        for (let rowIndex = 0; rowIndex < rawRowCount; rowIndex += 1) {
            rowsCfg[rowIndex] = String(rowIndex);
        }

        try {
            sheet.customizeRowHeader({ rowsCfg });
            zeroBasedRowHeaderCountsRef.current.set(sheetId, rawRowCount);
            return true;
        } catch (error) {
            // The worksheet facade can exist for one render cycle before Univer
            // registers its render unit. The ready-state effect retries this.
            if (!(error instanceof Error) || !error.message.includes('Render Unit')) {
                throw error;
            }
            return false;
        }
    }, []);

    const clearBackgroundProgressHideTimeout = useCallback(() => {
        if (backgroundProgressHideTimeoutRef.current) {
            clearTimeout(backgroundProgressHideTimeoutRef.current);
            backgroundProgressHideTimeoutRef.current = null;
        }
    }, []);

    const syncBackgroundHydrationProgress = useCallback((
        sheetData: SheetData | null,
        preferredTableId?: string | null
    ) => {
        if (!sheetData) {
            clearBackgroundProgressHideTimeout();
            setBackgroundHydrationProgress(createEmptyHydrationProgress());
            return;
        }

        const scopedTables = preferredTableId
            ? sheetData.tables.filter((table) => table.id === preferredTableId)
            : sheetData.tables;
        const pendingTables = scopedTables.filter((table) => table.hasMoreRows === true);

        if (pendingTables.length > 0) {
            clearBackgroundProgressHideTimeout();
            const nextProgress = getBackgroundHydrationProgressValue(sheetData, preferredTableId);
            setBackgroundHydrationProgress({
                visible: true,
                progress: nextProgress === null
                    ? null
                    : Math.max(backgroundHydrationProgressRef.current.progress ?? 0, nextProgress),
            });
            return;
        }

        const shouldShowCompletion = backgroundHydrationProgressRef.current.visible;

        clearBackgroundProgressHideTimeout();

        if (!shouldShowCompletion) {
            setBackgroundHydrationProgress(createEmptyHydrationProgress());
            return;
        }

        setBackgroundHydrationProgress({
            visible: true,
            progress: 100,
        });

        backgroundProgressHideTimeoutRef.current = setTimeout(() => {
            setBackgroundHydrationProgress(createEmptyHydrationProgress());
            backgroundProgressHideTimeoutRef.current = null;
        }, 500);
    }, [clearBackgroundProgressHideTimeout]);

    const syncPendingStyleWriteCount = useCallback(() => {
        const pendingCount = Array.from(pendingStyleWriteBatchesRef.current.values()).reduce((count, batch) => {
            return count + batch.rows.size;
        }, 0);

        setPendingStyleWriteCount(pendingCount);
    }, []);

    const flushPendingStyleWriteBatch = useCallback(async (tableId: string): Promise<void> => {
        const batch = pendingStyleWriteBatchesRef.current.get(tableId);
        if (!batch) {
            return;
        }

        if (batch.timer) {
            clearTimeout(batch.timer);
            batch.timer = null;
        }

        if (batch.inFlight) {
            await batch.inFlight.catch(() => { });
            if (batch.rows.size === 0) {
                if (!batch.timer) {
                    pendingStyleWriteBatchesRef.current.delete(tableId);
                }
                syncPendingStyleWriteCount();
                return;
            }
        }

        const rowsToFlush = Array.from(batch.rows.values())
            .map(({ rowId, updates }) => ({
                rowId,
                updates,
            }))
            .filter(({ updates }) => Object.keys(updates).length > 0);

        if (rowsToFlush.length === 0) {
            pendingStyleWriteBatchesRef.current.delete(tableId);
            syncPendingStyleWriteCount();
            return;
        }

        batch.rows.clear();
        syncPendingStyleWriteCount();
        const options = batch.options;
        batch.options = undefined;
        setBulkWriteProgress({
            totalRows: rowsToFlush.length,
            processedRows: 0,
        });

        const flushPromise = saveBulkStyleUpdates(
            tableId,
            rowsToFlush,
            rowEditPromisesRef.current,
            options,
            (progress) => {
                setBulkWriteProgress({
                    totalRows: progress.totalRows,
                    processedRows: Math.min(progress.processedRows, progress.totalRows),
                });
            }
        );

        batch.inFlight = flushPromise;

        try {
            await flushPromise;
        } finally {
            if (batch.inFlight === flushPromise) {
                batch.inFlight = null;
            }

            if (batch.rows.size === 0 && !batch.timer) {
                pendingStyleWriteBatchesRef.current.delete(tableId);
            }

            syncPendingStyleWriteCount();
            setBulkWriteProgress(null);
        }
    }, [syncPendingStyleWriteCount]);

    const queueStyleOnlyRowUpdates = useCallback((
        tableId: string,
        rows: Array<{
            rowId: string;
            rowData: Record<string, unknown>;
            updates: Record<string, unknown>;
        }>,
        options?: SheetWriteRequestOptions
    ) => {
        if (!tableId || rows.length === 0) {
            return;
        }

        let batch = pendingStyleWriteBatchesRef.current.get(tableId);
        if (!batch) {
            batch = {
                timer: null,
                inFlight: null,
                rows: new Map(),
            };
            pendingStyleWriteBatchesRef.current.set(tableId, batch);
        }

        if (options) {
            batch.options = {
                ...(batch.options ?? {}),
                ...options,
            };
        }

        rows.forEach(({ rowId, rowData, updates }) => {
            if (!rowId || Object.keys(updates).length === 0) {
                return;
            }

            const existingRow = batch!.rows.get(rowId) ?? {
                rowId,
                rowData,
                updates: {},
            };

            Object.entries(updates).forEach(([columnName, value]) => {
                const previousValue = existingRow.updates[columnName];
                existingRow.updates[columnName] = previousValue === undefined
                    ? value
                    : mergeCellEditForPersistence(previousValue, value);

                rowData[columnName] = value;

                const nestedRowData = (rowData as any).data;
                if (nestedRowData && typeof nestedRowData === 'object') {
                    nestedRowData[columnName] = value;
                }
            });

            batch!.rows.set(rowId, existingRow);
        });

        syncPendingStyleWriteCount();

        if (batch.timer) {
            clearTimeout(batch.timer);
        }

        batch.timer = setTimeout(() => {
            void flushPendingStyleWriteBatch(tableId);
        }, STYLE_ONLY_WRITE_DEBOUNCE_MS);
    }, [flushPendingStyleWriteBatch, syncPendingStyleWriteCount]);

    const flushAllPendingStyleWriteBatches = useCallback(() => {
        Array.from(pendingStyleWriteBatchesRef.current.entries()).forEach(([pendingTableId, batch]) => {
            if (batch.timer) {
                clearTimeout(batch.timer);
                batch.timer = null;
            }

            if (batch.rows.size > 0) {
                void flushPendingStyleWriteBatch(pendingTableId);
            }
        });
    }, [flushPendingStyleWriteBatch]);

    // Column management state

    const [currentTableId, setCurrentTableId] = useState<string | null>(null);
    const [currentColumns, setCurrentColumns] = useState<SheetColumn[]>([]);
    const [allTables, setAllTables] = useState<Array<{ id: string; displayName: string }>>([]);
    const currentTableIdRef = useRef<string | null>(currentTableId);
    useEffect(() => {
        currentTableIdRef.current = currentTableId;
    }, [currentTableId]);

    const headerPointerSubRef = useRef<{ unsubscribe: () => void } | null>(null);

    useEffect(() => {
        return subscribeToPendingCellEditRequests((nextPendingCount) => {
            setPendingCellEditCount(nextPendingCount);
        });
    }, []);

    useEffect(() => {
        return () => {
            clearBackgroundProgressHideTimeout();
            if (pendingCellEditIndicatorTimeoutRef.current) {
                clearTimeout(pendingCellEditIndicatorTimeoutRef.current);
                pendingCellEditIndicatorTimeoutRef.current = null;
            }

            flushAllPendingStyleWriteBatches();
        };
    }, [clearBackgroundProgressHideTimeout, flushAllPendingStyleWriteBatches]);

    useEffect(() => {
        const persistCurrentWorkbook = () => {
            const currentData = sheetDataRef.current;
            if (currentData) {
                void writeCachedWorkbook(projectId, currentData);
            }
        };

        window.addEventListener('pagehide', persistCurrentWorkbook);
        return () => window.removeEventListener('pagehide', persistCurrentWorkbook);
    }, [projectId]);

    useEffect(() => {
        const totalPendingSaveCount = pendingCellEditCount + pendingBulkClearCount + pendingPasteWriteCount + pendingStyleWriteCount;
        const hasPendingSaves = totalPendingSaveCount > 0 || (bulkWriteProgress?.totalRows ?? 0) > 0;

        if (!hasPendingSaves) {
            if (hadPendingSaveRef.current && sheetDataRef.current) {
                setCachedSheetSession(projectId, sheetDataRef.current);
            }
            hadPendingSaveRef.current = false;
            setShowPendingCellEditIndicator(false);

            if (pendingCellEditIndicatorTimeoutRef.current) {
                clearTimeout(pendingCellEditIndicatorTimeoutRef.current);
                pendingCellEditIndicatorTimeoutRef.current = null;
            }

            return;
        }

        if (hadPendingSaveRef.current) {
            return;
        }

        hadPendingSaveRef.current = true;
        setShowPendingCellEditIndicator(false);
        setPendingCellEditIndicatorCycle((currentCycle) => currentCycle + 1);

        if (pendingCellEditIndicatorTimeoutRef.current) {
            clearTimeout(pendingCellEditIndicatorTimeoutRef.current);
        }

        pendingCellEditIndicatorTimeoutRef.current = setTimeout(() => {
            setShowPendingCellEditIndicator(true);
            pendingCellEditIndicatorTimeoutRef.current = null;
        }, 150);
    }, [bulkWriteProgress, pendingBulkClearCount, pendingCellEditCount, pendingPasteWriteCount, pendingStyleWriteCount, projectId]);

    // ─── Permission-based read-only enforcement ──────────────────────────
    const { can, loading: permissionsLoading, isPrivileged } = useProjectPermissions(projectId);
    const toast = useToast();
    const canEditSheets = can('sheets', 'edit');
    const canCreateSheets = can('sheets', 'create');
    const canDeleteSheets = can('sheets', 'delete');
    // Ref to make the permission available inside the setupAutoSave closure
    const permissionsLoadingRef = useRef(permissionsLoading);
    useEffect(() => { permissionsLoadingRef.current = permissionsLoading; }, [permissionsLoading]);
    const canEditSheetsRef = useRef(canEditSheets);
    useEffect(() => { canEditSheetsRef.current = canEditSheets; }, [canEditSheets]);
    const canCreateSheetsRef = useRef(canCreateSheets);
    useEffect(() => { canCreateSheetsRef.current = canCreateSheets; }, [canCreateSheets]);
    const canDeleteSheetsRef = useRef(canDeleteSheets);
    useEffect(() => { canDeleteSheetsRef.current = canDeleteSheets; }, [canDeleteSheets]);
    // Toast ref for closure access
    const toastRef = useRef(toast);
    useEffect(() => { toastRef.current = toast; }, [toast]);
    // Throttle toast so it doesn't fire on every keystroke
    const lastReadOnlyToastRef = useRef(0);
    const lastFullLoadWarningToastRef = useRef(0);

    const fetchFreshSheetData = useCallback((): Promise<SheetData | null> => {
        const cacheKey = getSheetSessionCacheKey(projectId);
        const pendingLoad = pendingSheetSessionLoads.get(cacheKey);
        if (pendingLoad) {
            return pendingLoad;
        }

        const request = (async () => {
            try {
                const preferredTableId = tableId || (
                    typeof window !== 'undefined'
                        ? localStorage.getItem(`lastTableId_${projectId}`)
                        : null
                );
                const data = await fetchSheetData(projectId, setStatus, {
                    initialRowLimit: INITIAL_SHEET_ROW_LOAD_LIMIT,
                    preferredTableId,
                });

                if (data) {
                    setCachedSheetSession(projectId, data);
                }

                return data;
            } finally {
                pendingSheetSessionLoads.delete(cacheKey);
            }
        })();

        pendingSheetSessionLoads.set(cacheKey, request);
        return request;
    }, [projectId, tableId]);

    // Restore cached workbook data first, then revalidate from the server.
    const loadSheetData = useCallback(async (): Promise<SheetData | null> => {
        let cachedSheetData = getCachedSheetSession(projectId);
        if (!cachedSheetData) {
            setStatus('Restoring spreadsheet...');
            cachedSheetData = await readCachedWorkbook(projectId);
            if (cachedSheetData) {
                setCachedSheetSession(projectId, cachedSheetData);
            }
        }

        if (cachedSheetData) {
            restoredSheetCacheRef.current = true;
            setStatus('Restoring spreadsheet...');
            setError(null);
            freshSheetDataPromiseRef.current = fetchFreshSheetData().catch((error) => {
                console.error('Error refreshing cached sheet data:', error);
                return null;
            });
            return cachedSheetData;
        }

        restoredSheetCacheRef.current = false;
        freshSheetDataPromiseRef.current = null;

        try {
            return await fetchFreshSheetData();
        } catch (err) {
            console.error('Error loading sheet data:', err);
            setError(err instanceof Error ? err.message : 'Failed to load data');
            return null;
        }
    }, [fetchFreshSheetData, projectId]);

    const resolveInitialTableId = useCallback((tables: SheetTable[]): string | null => {
        if (tables.length === 0) {
            return null;
        }

        let initialTableId = tableId;
        if (!initialTableId && typeof window !== 'undefined') {
            const storageKey = `lastTableId_${projectId}`;
            const lastTableId = localStorage.getItem(storageKey);
            if (lastTableId && tables.find((table) => table.id === lastTableId)) {
                initialTableId = lastTableId;
            }
        }

        return initialTableId && tables.find((table) => table.id === initialTableId)
            ? initialTableId
            : tables[0].id;
    }, [projectId, tableId]);

    const applyAttachmentLinksToRows = useCallback((
        univerAPI: ReturnType<typeof createUniver>['univerAPI'],
        table: SheetTable,
        rows: Record<string, unknown>[]
    ) => {
        if (typeof window === 'undefined' || rows.length === 0) {
            return;
        }

        const workbook = univerAPI.getActiveWorkbook?.();
        const sheet = workbook?.getSheetBySheetId(table.id);
        if (!sheet) {
            return;
        }

        const attachmentCols: { colIndex: number; columnName: string }[] = [];
        table.columns.forEach((col, colIndex) => {
            if (col.dataType?.toLowerCase() === 'attachment') {
                attachmentCols.push({ colIndex, columnName: col.columnName });
            }
        });

        if (attachmentCols.length === 0) {
            return;
        }

        skipHyperlinkSaveRef.current = true;
        try {
            rows.forEach((row, rowIndex) => {
                if (!row || typeof row !== 'object') {
                    return;
                }

                const storedIndex = (row as any)._rowIndex ?? (row as any).data?._rowIndex;
                const dataRowIndex = typeof storedIndex === 'number' ? storedIndex : (rowIndex + 1);

                attachmentCols.forEach(({ colIndex, columnName }) => {
                    const rawValue = row[columnName];
                    let plainValue: string | null = null;
                    if (typeof rawValue === 'string') {
                        plainValue = rawValue;
                    } else if (rawValue && typeof rawValue === 'object') {
                        const obj = rawValue as Record<string, unknown>;
                        if (typeof obj.v === 'string') {
                            plainValue = obj.v;
                        }
                    }

                    if (plainValue && isAttachmentUrl(plainValue)) {
                        try {
                            const fileName = extractAttachmentFileName(plainValue);
                            const fullUrl = `${window.location.origin}${plainValue.startsWith('/') ? '' : '/'}${plainValue}`;
                            const range = sheet.getRange(dataRowIndex, colIndex, 1, 1);
                            const richText = univerAPI.newRichText().insertLink(fileName, fullUrl);
                            range.setRichTextValueForCell(richText);
                        } catch {
                            // Ignore cells that fail hyperlink hydration.
                        }
                    }
                });
            });
        } finally {
            skipHyperlinkSaveRef.current = false;
        }
    }, []);

    const clearAttachmentHydrationQueue = useCallback(() => {
        attachmentHydrationQueueRef.current = [];
        attachmentHydrationActiveRef.current = false;

        if (attachmentHydrationTimerRef.current !== null && typeof window !== 'undefined') {
            clearTimeout(attachmentHydrationTimerRef.current);
            attachmentHydrationTimerRef.current = null;
        }
    }, []);

    const runNextAttachmentHydrationBatch = useCallback(() => {
        if (attachmentHydrationActiveRef.current) {
            return;
        }

        const nextJob = attachmentHydrationQueueRef.current[0];
        if (!nextJob) {
            return;
        }

        attachmentHydrationActiveRef.current = true;

        try {
            const batchRows = nextJob.rows.slice(0, ATTACHMENT_HYDRATION_BATCH_SIZE);
            nextJob.rows = nextJob.rows.slice(batchRows.length);

            if (batchRows.length > 0) {
                applyAttachmentLinksToRows(nextJob.univerAPI, nextJob.table, batchRows);
            }
        } catch (err) {
            console.error('Error applying attachment hyperlinks:', err);
            nextJob.rows = [];
        } finally {
            attachmentHydrationActiveRef.current = false;

            if (nextJob.rows.length === 0) {
                attachmentHydrationQueueRef.current.shift();
            }
        }

        if (attachmentHydrationQueueRef.current.length === 0) {
            return;
        }

        if (typeof window === 'undefined') {
            runNextAttachmentHydrationBatch();
            return;
        }

        attachmentHydrationTimerRef.current = window.setTimeout(() => {
            attachmentHydrationTimerRef.current = null;
            runNextAttachmentHydrationBatch();
        }, 0);
    }, [applyAttachmentLinksToRows]);

    const queueAttachmentLinkHydration = useCallback((
        univerAPI: ReturnType<typeof createUniver>['univerAPI'],
        table: SheetTable,
        rows: Record<string, unknown>[],
        options: { priority?: boolean } = {}
    ) => {
        if (rows.length === 0) {
            return;
        }

        const job: AttachmentHydrationJob = {
            univerAPI,
            table,
            rows: [...rows],
        };

        if (options.priority) {
            attachmentHydrationQueueRef.current.unshift(job);
        } else {
            attachmentHydrationQueueRef.current.push(job);
        }

        if (attachmentHydrationActiveRef.current || attachmentHydrationTimerRef.current !== null) {
            return;
        }

        if (typeof window === 'undefined') {
            runNextAttachmentHydrationBatch();
            return;
        }

        attachmentHydrationTimerRef.current = window.setTimeout(() => {
            attachmentHydrationTimerRef.current = null;
            runNextAttachmentHydrationBatch();
        }, 0);
    }, [runNextAttachmentHydrationBatch]);

    const hydrateRowsIntoWorkbook = useCallback(async (
        univerAPI: ReturnType<typeof createUniver>['univerAPI'],
        table: SheetTable,
        rows: Record<string, unknown>[]
    ) => {
        if (rows.length === 0 || table.columns.length === 0) {
            return;
        }

        const workbook = univerAPI.getActiveWorkbook?.();
        const sheet = workbook?.getSheetBySheetId(table.id);
        const commandService = commandServiceRef.current;

        if (!workbook || !sheet || !commandService) {
            return;
        }

        let maxRowIndex = 0;
        rows.forEach((row, rowArrayIndex) => {
            const storedIndex = (row as any)._rowIndex ?? (row as any).data?._rowIndex;
            const dataRowIndex = typeof storedIndex === 'number' ? storedIndex : (rowArrayIndex + 1);
            maxRowIndex = Math.max(maxRowIndex, dataRowIndex);
        });

        const requiredRowCount = Math.max(
            sheet.getMaxRows?.() ?? 0,
            (typeof table.totalRows === 'number' ? table.totalRows : 0) + 1 + WORKBOOK_ROW_BUFFER,
            maxRowIndex + 1 + WORKBOOK_ROW_BUFFER
        );
        if ((sheet.getMaxRows?.() ?? 0) < requiredRowCount) {
            sheet.setRowCount(requiredRowCount);
        }
        applyZeroBasedRowHeaders(sheet);

        for (let startIndex = 0; startIndex < rows.length; startIndex += WORKBOOK_HYDRATION_BATCH_SIZE) {
            const rowBatch = rows.slice(startIndex, startIndex + WORKBOOK_HYDRATION_BATCH_SIZE);
            const matrix: Record<number, Record<number, unknown>> = {};

            rowBatch.forEach((row, rowArrayIndex) => {
                const storedIndex = (row as any)._rowIndex ?? (row as any).data?._rowIndex;
                const dataRowIndex = typeof storedIndex === 'number'
                    ? storedIndex
                    : (startIndex + rowArrayIndex + 1);

                matrix[dataRowIndex] = {};
                table.columns.forEach((column, colIndex) => {
                    const normalizedCell = normalizeCellData(row[column.columnName]);
                    matrix[dataRowIndex][colIndex] = {
                        ...(normalizedCell || {}),
                        custom: {
                            rowId: (row as any).id,
                            columnName: column.columnName,
                            tableId: table.id,
                        },
                    };
                });
            });

            commandService.executeCommand('sheet.mutation.set-range-values', {
                unitId: workbook.getId(),
                subUnitId: table.id,
                cellValue: matrix,
                trigger: BACKGROUND_ROW_HYDRATION_TRIGGER,
            });

            if (startIndex + WORKBOOK_HYDRATION_BATCH_SIZE < rows.length) {
                await yieldToWorkbookPaint();
            }
        }
    }, [applyZeroBasedRowHeaders]);

    const applyFreshSheetDataInPlace = useCallback(async (
        univerAPI: ReturnType<typeof createUniver>['univerAPI'],
        currentData: SheetData,
        freshData: SheetData
    ): Promise<boolean> => {
        if (
            currentData.projectId !== projectId
            || freshData.projectId !== projectId
            || activeProjectIdRef.current !== projectId
        ) {
            return false;
        }

        if (getWorkbookStructureSignature(currentData) !== getWorkbookStructureSignature(freshData)) {
            return false;
        }

        const workbook = univerAPI.getActiveWorkbook?.();
        const commandService = commandServiceRef.current;
        if (!workbook || !commandService) {
            return false;
        }

        for (const freshTable of freshData.tables) {
            const currentTable = currentData.tables.find((table) => table.id === freshTable.id);
            if (!currentTable) {
                return false;
            }

            const freshRowsByIndex = buildRowsByVisualIndex(freshTable.rows);
            const currentRowsByIndex = buildRowsByVisualIndex(currentTable.rows);
            const freshBoundary = freshTable.hasMoreRows
                ? (freshTable.nextRowCursor
                    ?? Math.max(0, ...Array.from(freshRowsByIndex.keys())))
                : Number.POSITIVE_INFINITY;
            const staleRowIndexes = Array.from(currentRowsByIndex.keys())
                .filter((rowIndex) => (
                    !freshRowsByIndex.has(rowIndex)
                    && rowIndex <= freshBoundary
                ));

            for (let startIndex = 0; startIndex < staleRowIndexes.length; startIndex += WORKBOOK_HYDRATION_BATCH_SIZE) {
                const matrix: Record<number, Record<number, null>> = {};
                staleRowIndexes
                    .slice(startIndex, startIndex + WORKBOOK_HYDRATION_BATCH_SIZE)
                    .forEach((rowIndex) => {
                        matrix[rowIndex] = {};
                        freshTable.columns.forEach((_, columnIndex) => {
                            matrix[rowIndex][columnIndex] = null;
                        });
                    });

                commandService.executeCommand('sheet.mutation.set-range-values', {
                    unitId: workbook.getId(),
                    subUnitId: freshTable.id,
                    cellValue: matrix,
                    trigger: BACKGROUND_ROW_HYDRATION_TRIGGER,
                });

                if (startIndex + WORKBOOK_HYDRATION_BATCH_SIZE < staleRowIndexes.length) {
                    await yieldToWorkbookPaint();
                }
            }

            const reconciledRows: Record<string, unknown>[] = [];
            freshRowsByIndex.forEach((row, rowIndex) => {
                reconciledRows[rowIndex] = row;
            });
            currentRowsByIndex.forEach((row, rowIndex) => {
                if (rowIndex > freshBoundary) {
                    reconciledRows[rowIndex] = row;
                }
            });
            currentTable.rows = reconciledRows;
            currentTable.totalRows = freshTable.totalRows;
            currentTable.loadedRows = freshTable.loadedRows;
            currentTable.hasExactTotalRows = freshTable.hasExactTotalRows;
            currentTable.nextRowCursor = freshTable.nextRowCursor;
            currentTable.hasMoreRows = freshTable.hasMoreRows;

            await hydrateRowsIntoWorkbook(univerAPI, currentTable, freshTable.rows);
            queueAttachmentLinkHydration(univerAPI, currentTable, freshTable.rows);
        }

        sheetDataRef.current = currentData;
        setCachedSheetSession(projectId, currentData);
        syncBackgroundHydrationProgress(currentData, currentTableIdRef.current);
        return true;
    }, [hydrateRowsIntoWorkbook, projectId, queueAttachmentLinkHydration, syncBackgroundHydrationProgress]);

    const hydrateRemainingRowsInBackground = useCallback(async (
        univerAPI: ReturnType<typeof createUniver>['univerAPI'],
        sheetData: SheetData,
        preferredTableId: string | null
    ) => {
        const hydrationProjectId = projectId;
        if (
            sheetData.projectId !== hydrationProjectId
            || activeProjectIdRef.current !== hydrationProjectId
        ) {
            return;
        }

        backgroundLoadAbortRef.current?.abort();
        backgroundLoadAbortRef.current = null;

        const preferredTable = preferredTableId
            ? sheetData.tables.find((table) => table.id === preferredTableId) ?? null
            : null;
        const pendingTables = preferredTable?.hasMoreRows ? [preferredTable] : [];
        if (pendingTables.length === 0) {
            syncBackgroundHydrationProgress(sheetData, preferredTableId);
            return;
        }

        const controller = new AbortController();
        backgroundLoadAbortRef.current = controller;

        const orderedTables = [...pendingTables].sort((left, right) => {
            if (preferredTableId && left.id === preferredTableId) {
                return -1;
            }
            if (preferredTableId && right.id === preferredTableId) {
                return 1;
            }
            return 0;
        });

        try {
            for (const table of orderedTables) {
                while (table.hasMoreRows && !controller.signal.aborted) {
                    if (activeProjectIdRef.current !== hydrationProjectId) {
                        controller.abort();
                        return;
                    }

                    if (clearingTableIdsRef.current.has(table.id)) {
                        table.hasMoreRows = false;
                        table.nextRowCursor = null;
                        break;
                    }

                    const page = await loadTableRowsPage(hydrationProjectId, table.id, {
                        afterRowIndex: table.nextRowCursor ?? null,
                        limit: BACKGROUND_SHEET_ROW_LOAD_LIMIT,
                        loadedRows: table.loadedRows ?? 0,
                        totalRows: table.totalRows ?? 0,
                        signal: controller.signal,
                    });

                    if (
                        controller.signal.aborted
                        || activeProjectIdRef.current !== hydrationProjectId
                        || sheetDataRef.current?.projectId !== hydrationProjectId
                    ) {
                        return;
                    }

                    if (clearingTableIdsRef.current.has(table.id)) {
                        table.hasMoreRows = false;
                        table.nextRowCursor = null;
                        break;
                    }

                    if (page.data.length === 0) {
                        table.hasMoreRows = false;
                        table.hasExactTotalRows = true;
                        table.totalRows = Math.max(table.totalRows ?? 0, table.loadedRows ?? 0);
                        table.nextRowCursor = null;
                        break;
                    }

                    page.data.forEach((row, fallbackIndex) => {
                        const storedIndex = (row as any)._rowIndex ?? (row as any).data?._rowIndex;
                        const rowIndex = typeof storedIndex === 'number'
                            ? storedIndex
                            : ((table.loadedRows ?? 0) + fallbackIndex + 1);

                        if (typeof rowIndex === 'number') {
                            table.rows[rowIndex] = row;
                        } else {
                            table.rows.push(row);
                        }
                    });

                    const nextLoadedRows = page.pagination.loadedRows;
                    table.loadedRows = nextLoadedRows;
                    table.totalRows = page.pagination.totalRows;
                    table.nextRowCursor = page.pagination.nextCursor;
                    table.hasMoreRows = page.pagination.hasMore;

                    await hydrateRowsIntoWorkbook(univerAPI, table, page.data);
                    queueAttachmentLinkHydration(univerAPI, table, page.data);

                    if (!page.pagination.hasMore) {
                        table.loadedRows = nextLoadedRows;
                        table.totalRows = page.pagination.totalRows;
                        table.hasExactTotalRows = true;
                    } else {
                        table.hasExactTotalRows = false;
                    }

                    syncBackgroundHydrationProgress(sheetData, preferredTableId);
                }
            }
        } catch (err) {
            if (
                controller.signal.aborted
                || activeProjectIdRef.current !== hydrationProjectId
                || (err instanceof Error && err.name === 'AbortError')
            ) {
                return;
            }

            console.error('Error hydrating remaining rows in background:', err);
        } finally {
            if (activeProjectIdRef.current === hydrationProjectId) {
                syncBackgroundHydrationProgress(sheetData, preferredTableId);
            }
            if (backgroundLoadAbortRef.current === controller) {
                backgroundLoadAbortRef.current = null;
            }
        }
    }, [hydrateRowsIntoWorkbook, projectId, queueAttachmentLinkHydration, syncBackgroundHydrationProgress]);

    // Handle header cell edit - save to table_columns.data
    const handleHeaderCellEdit = useCallback(async (
        tableId: string,
        columnId: string,
        cellData: unknown
    ) => {
        return saveHeaderCellEdit(tableId, columnId, cellData);
    }, []);

    const trackPendingPasteWrites = useCallback((count: number) => {
        if (count <= 0) {
            return;
        }

        setPendingPasteWriteCount((currentCount) => currentCount + count);
    }, []);

    const releasePendingPasteWrites = useCallback((count: number) => {
        if (count <= 0) {
            return;
        }

        setPendingPasteWriteCount((currentCount) => Math.max(0, currentCount - count));
    }, []);

    const startBulkWriteProgress = useCallback((totalRows: number) => {
        if (totalRows <= 0) {
            setBulkWriteProgress(null);
            return;
        }

        setBulkWriteProgress({
            totalRows,
            processedRows: 0,
        });
    }, []);

    const updateBulkWriteProgress = useCallback((progress: BulkPasteProgress) => {
        setBulkWriteProgress({
            totalRows: progress.totalRows,
            processedRows: Math.min(progress.processedRows, progress.totalRows),
        });
    }, []);

    const finishBulkWriteProgress = useCallback(() => {
        setBulkWriteProgress(null);
    }, []);

    // Create new row
    const createNewRow = useCallback(async (
        tableId: string,
        rowData: Record<string, unknown>,
        rowIndex: number,
        options?: SheetWriteRequestOptions
    ) => {
        const newRow = await createRow(tableId, rowData, rowIndex, options);

        if (newRow && sheetDataRef.current) {
            const table = sheetDataRef.current.tables.find(t => t.id === tableId);
            if (table) {
                table.rows.push({
                    id: newRow.id,
                    ...rowData,
                    _rowIndex: rowIndex
                });
                table.totalRows = Math.max(table.totalRows ?? 0, rowIndex);
                table.loadedRows = Math.max(table.loadedRows ?? 0, rowIndex);
            }
        }

        return newRow;
    }, []);

    // Rename sheet
    const renameSheet = useCallback(async (tableId: string, newName: string) => {
        return apiRenameSheet(projectId, tableId, newName);
    }, [projectId]);

    // Create new sheet
    const createNewSheet = useCallback(async (sheetName: string, univerSheetId: string) => {
        return apiCreateSheet(projectId, sheetName, univerSheetId);
    }, [projectId]);

    // Delete sheet
    const deleteSheet = useCallback(async (tableId: string) => {
        return apiDeleteSheet(projectId, tableId);
    }, [projectId]);

    // Setup auto-save for cell edits
    const setupAutoSave = useCallback((
        univerInstance: ReturnType<typeof createUniver>,
        sheetData: SheetData,
        canManageProtection: boolean
    ) => {
        sheetDataRef.current = sheetData;
        setCachedSheetSession(projectId, sheetData);
        const activeSheetIdRef = { current: null as string | null };

        try {
            if (!univerInstance || !univerInstance.univerAPI || !univerInstance.univer) {
                return;
            }

            const univerAPI = univerInstance.univerAPI;
            const univer = univerInstance.univer;
            const workbook = univerAPI.getActiveWorkbook?.();
            const getSheetDimensions = (sheet: any) => ({
                rowCount: sheet?.getMaxRows?.() ?? 1000,
                columnCount: sheet?.getMaxColumns?.() ?? 26,
            });

            if (!workbook) {
                return;
            }

            // Get Command Service via DI
            let commandService: ICommandService;
            try {
                commandService = univer.__getInjector().get(ICommandService);
            } catch (e) {
                return;
            }

            commandServiceRef.current = commandService;

            let renameTimeout: NodeJS.Timeout | null = null;
            let permissionSaveTimeout: NodeJS.Timeout | null = null;
            const sheetIdMap = sheetIdMapRef.current;
            let activeEditSession: { sheetId: string; row: number; column: number; hasChanged: boolean } | null = null;
            let pendingNoOpEdit: { sheetId: string; row: number; column: number; expiresAt: number } | null = null;
            let pendingFullTableClear:
                | { sheetId: string; tableId: string; expiresAt: number }
                | null = null;
            let pendingSelectAllIntent:
                | { sheetId: string; tableId: string; expiresAt: number }
                | null = null;
            const fullTableClearPromises = new Map<string, Promise<boolean>>();
            const suppressedFullTableClearMutations = new Map<string, number>();
            interface ActivePasteSession {
                id: string;
                tableId: string | null;
                pendingWrites: Set<Promise<unknown>>;
                pasteCompleted: boolean;
                hasTrackedWrites: boolean;
                finalizeTimer: NodeJS.Timeout | null;
                finalizePromise: Promise<void> | null;
                totalRowsQueued: number;
                processedRows: number;
            }

            let activePasteSession: ActivePasteSession | null = null;
            // Reset and populate with current table IDs
            sheetIdMap.clear();

            sheetData.tables.forEach(table => {
                sheetIdMap.set(table.id, table.id);
            });

            const getWorksheetSheetId = (worksheet: any): string | null => {
                return worksheet?.getSheetId?.() ?? null;
            };

            const clearExpiredPendingNoOpEdit = () => {
                if (pendingNoOpEdit && pendingNoOpEdit.expiresAt <= Date.now()) {
                    pendingNoOpEdit = null;
                }
            };

            const consumePendingNoOpEdit = (sheetId: string, row: number, column: number): boolean => {
                clearExpiredPendingNoOpEdit();

                if (
                    pendingNoOpEdit &&
                    pendingNoOpEdit.sheetId === sheetId &&
                    pendingNoOpEdit.row === row &&
                    pendingNoOpEdit.column === column
                ) {
                    pendingNoOpEdit = null;
                    return true;
                }

                return false;
            };

            const getTableMaxRowIndex = (table: SheetTable): number => {
                let maxRowIndex = table.hasExactTotalRows === true && typeof table.totalRows === 'number'
                    ? table.totalRows
                    : 0;

                table.rows.forEach((row, arrayIndex) => {
                    if (!row) return;

                    const storedRowIndex = (row as any)._rowIndex ?? (row as any).data?._rowIndex;
                    const visualIndex = typeof storedRowIndex === 'number'
                        ? storedRowIndex
                        : (arrayIndex + 1);

                    maxRowIndex = Math.max(maxRowIndex, visualIndex);
                });

                return maxRowIndex;
            };

            interface NormalizedSheetRange {
                startRow: number;
                endRow: number;
                startColumn: number;
                endColumn: number;
            }

            const normalizeSheetRange = (range: any): NormalizedSheetRange | null => {
                const candidate = range?.range || range;
                if (!candidate) {
                    return null;
                }

                const startRow = candidate.startRow ?? candidate.getRow?.();
                const endRow = candidate.endRow ?? candidate.getLastRow?.() ?? startRow;
                const startColumn = candidate.startColumn ?? candidate.getColumn?.();
                const endColumn = candidate.endColumn ?? candidate.getLastColumn?.() ?? startColumn;

                if (
                    typeof startRow !== 'number'
                    || typeof endRow !== 'number'
                    || typeof startColumn !== 'number'
                    || typeof endColumn !== 'number'
                ) {
                    return null;
                }

                return {
                    startRow: Math.min(startRow, endRow),
                    endRow: Math.max(startRow, endRow),
                    startColumn: Math.min(startColumn, endColumn),
                    endColumn: Math.max(startColumn, endColumn),
                };
            };

            const dedupeNormalizedRanges = (ranges: NormalizedSheetRange[]): NormalizedSheetRange[] => {
                const seen = new Set<string>();

                return ranges.filter((range) => {
                    const key = `${range.startRow}:${range.endRow}:${range.startColumn}:${range.endColumn}`;
                    if (seen.has(key)) {
                        return false;
                    }

                    seen.add(key);
                    return true;
                });
            };

            const getSheetSelectionRanges = (sheet: any, params?: any): NormalizedSheetRange[] => {
                const ranges: NormalizedSheetRange[] = [];

                const addRange = (candidate: any) => {
                    const normalizedRange = normalizeSheetRange(candidate);
                    if (normalizedRange) {
                        ranges.push(normalizedRange);
                    }
                };

                addRange(params?.range);

                const paramSelections = params?.selections || params?.selectionRanges || params?.ranges;
                if (Array.isArray(paramSelections)) {
                    paramSelections.forEach((selection) => addRange(selection));
                }

                const activeSelection = sheet?.getSelection?.() || sheet?.getActiveSelection?.();
                addRange(activeSelection);

                const selections = sheet?.getSelections?.();
                if (Array.isArray(selections)) {
                    selections.forEach((selection) => addRange(selection));
                }

                return dedupeNormalizedRanges(ranges);
            };

            const getPrimarySheetSelectionRange = (sheet: any, params?: any): NormalizedSheetRange | null => {
                return getSheetSelectionRanges(sheet, params)[0] ?? null;
            };

            const getMatrixBounds = (matrix: unknown): NormalizedSheetRange | null => {
                if (!matrix || typeof matrix !== 'object') {
                    return null;
                }

                let startRow = Number.POSITIVE_INFINITY;
                let endRow = Number.NEGATIVE_INFINITY;
                let startColumn = Number.POSITIVE_INFINITY;
                let endColumn = Number.NEGATIVE_INFINITY;
                let hasCell = false;

                Object.entries(matrix as Record<string, unknown>).forEach(([rowKey, columns]) => {
                    const rowIndex = Number.parseInt(rowKey, 10);
                    if (!Number.isInteger(rowIndex) || !columns || typeof columns !== 'object') {
                        return;
                    }

                    Object.keys(columns as Record<string, unknown>).forEach((columnKey) => {
                        const columnIndex = Number.parseInt(columnKey, 10);
                        if (!Number.isInteger(columnIndex)) {
                            return;
                        }

                        hasCell = true;
                        startRow = Math.min(startRow, rowIndex);
                        endRow = Math.max(endRow, rowIndex);
                        startColumn = Math.min(startColumn, columnIndex);
                        endColumn = Math.max(endColumn, columnIndex);
                    });
                });

                if (!hasCell) {
                    return null;
                }

                return {
                    startRow,
                    endRow,
                    startColumn,
                    endColumn,
                };
            };

            const FULL_TABLE_CLEAR_PENDING_WINDOW_MS = 3000;
            const FULL_TABLE_CLEAR_MUTATION_SUPPRESSION_WINDOW_MS = 3000;
            const SELECT_ALL_INTENT_WINDOW_MS = 3000;
            const PASTE_FINALIZE_GRACE_PERIOD_MS = 500;

            const createPasteSessionId = (): string => {
                if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
                    return crypto.randomUUID();
                }

                return `paste_${Date.now()}_${Math.random().toString(36).slice(2)}`;
            };

            const syncPasteSessionProgress = (session: ActivePasteSession | null): void => {
                if (!session || session.totalRowsQueued <= 0) {
                    finishBulkWriteProgress();
                    return;
                }

                setBulkWriteProgress({
                    totalRows: session.totalRowsQueued,
                    processedRows: Math.min(session.processedRows, session.totalRowsQueued),
                });
            };

            const clearActivePasteSession = (session: ActivePasteSession): void => {
                if (session.finalizeTimer) {
                    clearTimeout(session.finalizeTimer);
                    session.finalizeTimer = null;
                }

                syncPasteSessionProgress(null);

                if (activePasteSession?.id === session.id) {
                    activePasteSession = null;
                }
            };

            const finalizePasteSession = async (session: ActivePasteSession): Promise<void> => {
                if (session.finalizePromise) {
                    return session.finalizePromise;
                }

                session.finalizePromise = (async () => {
                    if (session.pendingWrites.size > 0) {
                        return;
                    }

                    if (!session.hasTrackedWrites || !session.tableId) {
                        clearActivePasteSession(session);
                        return;
                    }

                    try {
                        await finalizeDeferredPasteActions(session.tableId, session.id);
                    } finally {
                        clearActivePasteSession(session);
                    }
                })().finally(() => {
                    session.finalizePromise = null;
                });

                return session.finalizePromise;
            };

            const schedulePasteSessionFinalize = (session: ActivePasteSession): void => {
                if (!session.pasteCompleted || session.pendingWrites.size > 0 || session.finalizePromise) {
                    return;
                }

                if (session.finalizeTimer) {
                    clearTimeout(session.finalizeTimer);
                }

                session.finalizeTimer = setTimeout(() => {
                    session.finalizeTimer = null;
                    void finalizePasteSession(session);
                }, PASTE_FINALIZE_GRACE_PERIOD_MS);
            };

            const startPasteSession = (): ActivePasteSession => {
                if (activePasteSession) {
                    activePasteSession.pasteCompleted = true;
                    schedulePasteSessionFinalize(activePasteSession);
                }

                const activeSheetId = workbook.getActiveSheet()?.getSheetId?.() ?? null;
                const dbId = activeSheetId ? (sheetIdMap.get(activeSheetId) || activeSheetId) : null;

                activePasteSession = {
                    id: createPasteSessionId(),
                    tableId: dbId,
                    pendingWrites: new Set<Promise<unknown>>(),
                    pasteCompleted: false,
                    hasTrackedWrites: false,
                    finalizeTimer: null,
                    finalizePromise: null,
                    totalRowsQueued: 0,
                    processedRows: 0,
                };

                syncPasteSessionProgress(activePasteSession);

                return activePasteSession;
            };

            const markPasteSessionCompleted = (session: ActivePasteSession | null): void => {
                if (!session) {
                    return;
                }

                session.pasteCompleted = true;
                schedulePasteSessionFinalize(session);
            };

            const getActivePasteWriteOptions = (tableId: string): SheetWriteRequestOptions | undefined => {
                if (!activePasteSession) {
                    return undefined;
                }

                if (!activePasteSession.tableId) {
                    activePasteSession.tableId = tableId;
                }

                return {
                    pasteSessionId: activePasteSession.id,
                    deferWorkflowActions: true,
                };
            };

            const trackPasteWritePromise = <T,>(promise: Promise<T>, tableId: string): Promise<T> => {
                if (!activePasteSession) {
                    return promise;
                }

                const session = activePasteSession;
                session.tableId = tableId;
                session.hasTrackedWrites = true;
                session.pendingWrites.add(promise);

                const cleanup = () => {
                    session.pendingWrites.delete(promise);
                    schedulePasteSessionFinalize(session);
                };

                void promise.then(cleanup, cleanup);

                return promise;
            };

            const selectionCoversAllPersistedRows = (table: SheetTable, range: any): boolean => {
                const normalizedRange = normalizeSheetRange(range);
                if (!normalizedRange || table.columns.length === 0 || table.hasExactTotalRows !== true) {
                    return false;
                }

                const maxRowIndex = getTableMaxRowIndex(table);
                if (maxRowIndex < 1) {
                    return false;
                }

                return normalizedRange.startRow <= 1
                    && normalizedRange.endRow >= maxRowIndex
                    && normalizedRange.startColumn <= 0
                    && normalizedRange.endColumn >= (table.columns.length - 1);
            };

            const isClearedCellValue = (cellData: unknown): boolean => {
                if (cellData === null || cellData === undefined || cellData === '') {
                    return true;
                }

                if (!isCellRecord(cellData)) {
                    return false;
                }

                const isEmptySupplementalValue = (value: unknown): boolean => {
                    if (value === null || value === undefined) {
                        return true;
                    }

                    if (typeof value === 'string') {
                        return value.trim() === '';
                    }

                    if (Array.isArray(value)) {
                        return value.length === 0;
                    }

                    if (isCellRecord(value)) {
                        return Object.keys(value).length === 0;
                    }

                    return false;
                };

                const hasNonEmptySupplementalPayload = (record: Record<string, unknown>): boolean => {
                    return ['p', 'f', 'si']
                        .some((key) => key in record && !isEmptySupplementalValue(record[key]));
                };

                if (isCellRecord(cellData.a)) {
                    const nestedRecord = cellData.a;
                    if (!('v' in nestedRecord)) {
                        return false;
                    }

                    if (nestedRecord.v !== null && nestedRecord.v !== undefined && nestedRecord.v !== '') {
                        return false;
                    }

                    return !hasNonEmptySupplementalPayload(nestedRecord);
                }

                if (!('v' in cellData)) {
                    return false;
                }

                if (cellData.v !== null && cellData.v !== undefined && cellData.v !== '') {
                    return false;
                }

                return !hasNonEmptySupplementalPayload(cellData);
            };

            const isClearMatrixPayload = (matrix: unknown): boolean => {
                if (!matrix || typeof matrix !== 'object') {
                    return false;
                }

                return Object.values(matrix as Record<string, unknown>).every((cols) => {
                    if (!cols || typeof cols !== 'object') {
                        return true;
                    }

                    return Object.values(cols as Record<string, unknown>)
                        .every((cellData) => isClearedCellValue(cellData));
                });
            };

            const isFullTableClearMutation = (
                table: SheetTable,
                range: any,
                matrix: unknown
            ): boolean => {
                const normalizedRange = normalizeSheetRange(range) || getMatrixBounds(matrix);
                if (!selectionCoversAllPersistedRows(table, normalizedRange)) {
                    return false;
                }

                return isClearMatrixPayload(matrix);
            };

            const hasRecentSelectAllIntentFor = (sheetId: string, tableId: string): boolean => {
                if (!pendingSelectAllIntent) {
                    return false;
                }

                if (pendingSelectAllIntent.expiresAt <= Date.now()) {
                    pendingSelectAllIntent = null;
                    return false;
                }

                return pendingSelectAllIntent.sheetId === sheetId
                    || pendingSelectAllIntent.tableId === tableId;
            };

            const hasRecentKeyboardSelectAllDeleteIntent = (): boolean => {
                const intent = keyboardSelectAllDeleteIntentRef.current;
                if (!intent) {
                    return false;
                }

                if (intent.expiresAt <= Date.now()) {
                    keyboardSelectAllDeleteIntentRef.current = null;
                    return false;
                }

                return true;
            };

            const consumeKeyboardSelectAllDeleteIntent = (): boolean => {
                if (!hasRecentKeyboardSelectAllDeleteIntent()) {
                    return false;
                }

                keyboardSelectAllDeleteIntentRef.current = null;
                return true;
            };

            const hasPendingFullTableClearFor = (sheetId: string, tableId: string): boolean => {
                if (!pendingFullTableClear) {
                    return false;
                }

                if (pendingFullTableClear.expiresAt <= Date.now()) {
                    pendingFullTableClear = null;
                    return false;
                }

                return pendingFullTableClear.sheetId === sheetId || pendingFullTableClear.tableId === tableId;
            };

            const consumePendingFullTableClearFor = (sheetId: string, tableId: string): boolean => {
                if (!hasPendingFullTableClearFor(sheetId, tableId)) {
                    return false;
                }

                pendingFullTableClear = null;
                return true;
            };

            const markFullTableClearMutationSuppressed = (tableId: string): void => {
                suppressedFullTableClearMutations.set(
                    tableId,
                    Date.now() + FULL_TABLE_CLEAR_MUTATION_SUPPRESSION_WINDOW_MS
                );
            };

            const isFullTableClearMutationSuppressed = (tableId: string): boolean => {
                const expiresAt = suppressedFullTableClearMutations.get(tableId);
                if (!expiresAt) {
                    return false;
                }

                if (expiresAt <= Date.now()) {
                    suppressedFullTableClearMutations.delete(tableId);
                    return false;
                }

                return true;
            };

            const clearPendingRowOperationsForTable = (tableId: string): void => {
                Array.from(rowEditPromisesRef.current.keys()).forEach((key) => {
                    if (key.startsWith(`${tableId}_`)) {
                        rowEditPromisesRef.current.delete(key);
                    }
                });

                Array.from(rowCreationPromisesRef.current.keys()).forEach((key) => {
                    if (key.startsWith(`${tableId}_`)) {
                        rowCreationPromisesRef.current.delete(key);
                    }
                });
            };

            const isTableReadyForFullDelete = (table: SheetTable): boolean => {
                return table.hasExactTotalRows === true && table.hasMoreRows !== true;
            };

            const showFullLoadWarningToast = (): void => {
                const now = Date.now();
                if (now - lastFullLoadWarningToastRef.current <= 3000) {
                    return;
                }

                lastFullLoadWarningToastRef.current = now;
                toastRef.current.warning(
                    'Please wait until all sheet rows finish loading before using Ctrl+A + Delete',
                    3500
                );
            };

            const clearPersistedRowsFromWorkbook = (
                table: SheetTable,
                maxRowIndex: number,
                preferredSheetId?: string | null
            ): void => {
                if (maxRowIndex < 1 || table.columns.length === 0) {
                    return;
                }

                const activeWorkbook = univerAPI.getActiveWorkbook?.();
                const activeSheet = preferredSheetId
                    ? activeWorkbook?.getSheetBySheetId(preferredSheetId)
                    : activeWorkbook?.getActiveSheet?.();
                const sheet = activeSheet || activeWorkbook?.getActiveSheet?.();

                if (!sheet) {
                    return;
                }

                try {
                    markFullTableClearMutationSuppressed(table.id);
                    const range = sheet.getRange(1, 0, maxRowIndex, table.columns.length);
                    range?.clear?.();
                } catch (error) {
                    console.error('Error clearing sheet rows locally after delete-all:', error);
                }
            };

            const runFullTableClear = async (
                table: SheetTable,
                preferredSheetId?: string | null
            ): Promise<boolean> => {
                const existingClear = fullTableClearPromises.get(table.id);
                if (existingClear) {
                    return existingClear;
                }

                if (!isTableReadyForFullDelete(table)) {
                    showFullLoadWarningToast();
                    return false;
                }

                const maxRowIndex = getTableMaxRowIndex(table);
                const knowsTableIsEmpty =
                    maxRowIndex < 1
                    && table.hasExactTotalRows === true
                    && table.hasMoreRows !== true
                    && (table.totalRows ?? 0) < 1;

                if (knowsTableIsEmpty) {
                    table.rows = [];
                    table.totalRows = 0;
                    table.loadedRows = 0;
                    table.hasExactTotalRows = true;
                    table.hasMoreRows = false;
                    table.nextRowCursor = null;
                    return true;
                }

                markFullTableClearMutationSuppressed(table.id);
                clearingTableIdsRef.current.add(table.id);
                backgroundLoadAbortRef.current?.abort();
                backgroundLoadAbortRef.current = null;
                table.hasMoreRows = false;
                table.nextRowCursor = null;
                setPendingBulkClearCount((currentCount) => currentCount + 1);

                const clearPromise = deleteAllRows(table.id)
                    .then((success) => {
                        if (success) {
                            clearPersistedRowsFromWorkbook(table, maxRowIndex, preferredSheetId);
                            table.rows = [];
                            table.totalRows = 0;
                            table.loadedRows = 0;
                            table.hasExactTotalRows = true;
                            table.hasMoreRows = false;
                            table.nextRowCursor = null;
                            clearPendingRowOperationsForTable(table.id);
                        }

                        return success;
                    })
                    .catch((error) => {
                        console.error('Error clearing all persisted rows:', error);
                        return false;
                    })
                    .finally(() => {
                        clearingTableIdsRef.current.delete(table.id);
                        fullTableClearPromises.delete(table.id);
                        setPendingBulkClearCount((currentCount) => Math.max(0, currentCount - 1));
                    });

                fullTableClearPromises.set(table.id, clearPromise);

                return clearPromise;
            };

            fullTableClearOverrideRef.current = async (): Promise<boolean> => {
                const activeWorkbook = univerAPI.getActiveWorkbook?.();
                const activeSheet = activeWorkbook?.getActiveSheet?.();
                const sheetId = activeSheet?.getSheetId?.();

                if (!sheetId) {
                    return false;
                }

                const dbId = sheetIdMap.get(sheetId) || sheetId;
                const table = sheetData.tables.find((candidate) => candidate.id === dbId || candidate.id === sheetId);

                if (!table) {
                    return false;
                }

                pendingFullTableClear = null;
                pendingSelectAllIntent = null;
                keyboardSelectAllDeleteIntentRef.current = null;

                return runFullTableClear(table, sheetId);
            };

            // Univer documents that cell editing ends on blur. Track the edit session itself so a
            // double-click followed by blur without typing does not get persisted as a real change.
            univerAPI.addEvent(univerAPI.Event.BeforeSheetEditStart, (params: any) => {
                const sheetId = getWorksheetSheetId(params?.worksheet);
                pendingNoOpEdit = null;

                if (!sheetId || typeof params?.row !== 'number' || typeof params?.column !== 'number') {
                    activeEditSession = null;
                    return;
                }

                activeEditSession = {
                    sheetId,
                    row: params.row,
                    column: params.column,
                    hasChanged: false,
                };
            });

            univerAPI.addEvent(univerAPI.Event.SheetEditChanging, (params: any) => {
                const sheetId = getWorksheetSheetId(params?.worksheet);

                if (
                    activeEditSession &&
                    sheetId === activeEditSession.sheetId &&
                    params?.row === activeEditSession.row &&
                    params?.column === activeEditSession.column
                ) {
                    activeEditSession.hasChanged = true;
                }
            });

            univerAPI.addEvent(univerAPI.Event.BeforeSheetEditEnd, (params: any) => {
                const sheetId = getWorksheetSheetId(params?.worksheet);

                if (
                    activeEditSession &&
                    sheetId === activeEditSession.sheetId &&
                    params?.row === activeEditSession.row &&
                    params?.column === activeEditSession.column &&
                    params?.isConfirm &&
                    !activeEditSession.hasChanged
                ) {
                    pendingNoOpEdit = {
                        sheetId,
                        row: params.row,
                        column: params.column,
                        expiresAt: Date.now() + NO_OP_EDIT_PENDING_WINDOW_MS,
                    };
                } else {
                    clearExpiredPendingNoOpEdit();
                }

                activeEditSession = null;
            });

            univerAPI.addEvent(univerAPI.Event.BeforeClipboardPaste, () => {
                startPasteSession();
            });

            univerAPI.addEvent(univerAPI.Event.ClipboardPasted, () => {
                markPasteSessionCompleted(activePasteSession);
            });

            // Listen for Before Command (Early detection for copy-sheet and select-all)
            const beforeDisposable = commandService.beforeCommandExecuted((command: any) => {

                // ─── Read-only permission guard ──────────────────────────────
                // Block all mutating commands when user lacks sheets.edit permission
                const MUTATING_COMMANDS = [
                    'sheet.command.set-range-values',
                    'sheet.mutation.set-range-values',
                    'sheet.command.insert-multi-rows-above',
                    'sheet.command.insert-multi-rows-after',
                    'sheet.command.insert-row-before',
                    'sheet.command.insert-row-by-range',
                    'sheet.command.remove-row-confirm',
                    'sheet.command.remove-row',
                    'sheet.command.set-tab-color',
                    'sheet.mutation.set-worksheet-name',
                    'sheet.command.clear-selection-all',
                    'sheet.command.clear-selection-content',
                    'sheet.command.clear-selection-format',
                    'doc.command.insert-text',
                    'sheet.command.set-cell-edit-visible',
                ];
                const CREATE_COMMANDS = [
                    'sheet.mutation.insert-sheet',
                    'sheet.command.copy-sheet',
                ];
                const DELETE_COMMANDS = [
                    'sheet.mutation.remove-sheet',
                ];
                const isWriteRelatedCommand =
                    MUTATING_COMMANDS.includes(command.id) ||
                    CREATE_COMMANDS.includes(command.id) ||
                    DELETE_COMMANDS.includes(command.id);

                // Univer emits some setup commands while the sheet is booting.
                // Cancel them silently until project permissions are fully resolved so
                // authorized users do not get a false read-only warning during load.
                if (permissionsLoadingRef.current && isWriteRelatedCommand) {
                    command.cancel = true;
                    return;
                }

                if (!canEditSheetsRef.current && MUTATING_COMMANDS.includes(command.id)) {
                    if (command?.params?.trigger === BACKGROUND_ROW_HYDRATION_TRIGGER) {
                        return;
                    }
                    command.cancel = true;
                    const now = Date.now();
                    if (now - lastReadOnlyToastRef.current > 3000) {
                        lastReadOnlyToastRef.current = now;
                        toastRef.current.warning('You have read-only access to this spreadsheet', 3000);
                    }
                    return;
                }
                if (!canCreateSheetsRef.current && CREATE_COMMANDS.includes(command.id)) {
                    command.cancel = true;
                    const now = Date.now();
                    if (now - lastReadOnlyToastRef.current > 3000) {
                        lastReadOnlyToastRef.current = now;
                        toastRef.current.warning('You do not have permission to create sheets', 3000);
                    }
                    return;
                }
                if (!canDeleteSheetsRef.current && DELETE_COMMANDS.includes(command.id)) {
                    command.cancel = true;
                    const now = Date.now();
                    if (now - lastReadOnlyToastRef.current > 3000) {
                        lastReadOnlyToastRef.current = now;
                        toastRef.current.warning('You do not have permission to delete sheets', 3000);
                    }
                    return;
                }

                if (command.id === 'sheet.command.copy-sheet') {
                    const params = command.params as any;
                    const activeWorkbook = univerAPI.getActiveWorkbook();
                    const sourceId = params?.subUnitId || activeWorkbook?.getActiveSheet().getSheetId();
                    if (!sourceId) return;
                    const dbId = sheetIdMap.get(sourceId) || sourceId;
                    copySourceRef.current = dbId;
                }

                if (
                    command.id === 'sheet.command.clear-selection-content'
                    || command.id === 'sheet.command.clear-selection-all'
                ) {
                    const params = command.params as any;
                    const workbook = univerAPI.getActiveWorkbook();
                    const sheet = workbook?.getActiveSheet();
                    const selectionRanges = getSheetSelectionRanges(sheet, params);
                    const sheetId = sheet?.getSheetId();

                    if (!sheetId || selectionRanges.length === 0) {
                        pendingFullTableClear = null;
                        return;
                    }

                    const dbId = sheetIdMap.get(sheetId) || sheetId;
                    const table = sheetData.tables.find((t) => t.id === dbId || t.id === sheetId);
                    const shouldOverrideDefaultClearForDeleteAll =
                        !!table && (
                            hasRecentSelectAllIntentFor(sheetId, table.id)
                            || hasRecentKeyboardSelectAllDeleteIntent()
                        );

                    if (table && shouldOverrideDefaultClearForDeleteAll) {
                        command.cancel = true;
                        pendingFullTableClear = null;
                        pendingSelectAllIntent = null;
                        consumeKeyboardSelectAllDeleteIntent();
                        void runFullTableClear(table, sheetId);
                        return;
                    }

                    if (
                        table
                        && (
                            selectionRanges.some((range) => selectionCoversAllPersistedRows(table, range))
                            || hasRecentSelectAllIntentFor(sheetId, table.id)
                        )
                    ) {
                        pendingFullTableClear = {
                            sheetId,
                            tableId: table.id,
                            expiresAt: Date.now() + FULL_TABLE_CLEAR_PENDING_WINDOW_MS,
                        };
                    } else {
                        pendingFullTableClear = null;
                    }
                }

                // Intercept select-all commands (Ctrl+A) and modify to exclude header row
                if (command.id === 'sheet.command.set-selections' || command.id === 'sheet.operation.set-selection') {
                    const params = command.params as any;
                    const selections = params?.selections || params?.selectionRanges || params?.ranges;

                    if (Array.isArray(selections) && selections.length > 0) {
                        const firstSelection = selections[0];
                        const range = firstSelection.range || firstSelection;

                        // Check if this is a select-all operation (starts at row 0 and spans multiple rows)
                        const startRow = range?.startRow ?? range?.getRow?.() ?? -1;
                        const endRow = range?.endRow ?? range?.getLastRow?.() ?? -1;

                        if (startRow === 0 && endRow > 0) {
                            const workbook = univerAPI.getActiveWorkbook();
                            const sheet = workbook?.getActiveSheet();

                            if (sheet) {
                                const { rowCount, columnCount } = getSheetDimensions(sheet);

                                // Check if this is actually selecting all cells (full sheet selection)
                                const startCol = range?.startColumn ?? range?.getColumn?.() ?? 0;
                                const endCol = range?.endColumn ?? range?.getLastColumn?.() ?? columnCount - 1;

                                // If selecting from first column to last and first row to last, it's select-all
                                if (startCol === 0 && endCol >= columnCount - 1 && endRow >= rowCount - 1) {
                                    const activeSheetId = sheet.getSheetId();
                                    const dbId = sheetIdMap.get(activeSheetId) || activeSheetId;
                                    const table = sheetData.tables.find((t) => t.id === dbId || t.id === activeSheetId);
                                    if (table) {
                                        pendingSelectAllIntent = {
                                            sheetId: activeSheetId,
                                            tableId: table.id,
                                            expiresAt: Date.now() + SELECT_ALL_INTENT_WINDOW_MS,
                                        };
                                    }

                                    // Cancel the original command
                                    command.cancel = true;

                                    // Set selection to start from row 1 instead of row 0
                                    const newRange = sheet.getRange(1, 0, rowCount - 1, columnCount);
                                    newRange.activate();

                                    return;
                                }
                            }
                        }
                    }
                }
            });

            // Listen for command executions
            const disposable = commandService.onCommandExecuted(async (command: any) => {
                const isProtectionChange = typeof command?.id === 'string' && (
                    command.id.includes('range-protection')
                    || command.id.includes('worksheet-protection')
                    || command.id.includes('worksheet-permission-points')
                );

                if (canManageProtection && isProtectionChange) {
                    if (permissionSaveTimeout) clearTimeout(permissionSaveTimeout);
                    permissionSaveTimeout = setTimeout(() => {
                        permissionSaveTimeout = null;
                        try {
                            const resources = univerAPI.getActiveWorkbook?.()?.save?.()?.resources;
                            void saveSheetPermissionResources(projectId, Array.isArray(resources) ? resources : [])
                                .catch((saveError) => {
                                    console.error('Failed to persist sheet protection resources:', saveError);
                                    toastRef.current.error('Sheet protection could not be saved', 3500);
                                });
                        } catch (saveError) {
                            console.error('Failed to read sheet protection resources:', saveError);
                        }
                    }, 250);
                }

                // Handle sheet rename
                if (command.id === 'sheet.mutation.set-worksheet-name') {
                    const params = command.params as any;
                    const subUnitId = params?.subUnitId;
                    const name = params?.name;

                    if (subUnitId && name) {
                        if (renameTimeout) clearTimeout(renameTimeout);
                        renameTimeout = setTimeout(() => {
                            const dbId = sheetIdMap.get(subUnitId) || subUnitId;
                            const table = sheetData.tables.find(t => t.id === dbId);
                            if (table && table.displayName !== name) {
                                apiRenameSheet(projectId, table.id, name);
                            }
                        }, RENAME_DEBOUNCE_DELAY);
                    }
                }

                // Handle new sheet creation
                const savedSheetIds = new Set<string>(sheetData.tables.map(t => t.id));
                if (command.id === 'sheet.mutation.insert-sheet') {
                    const params = command.params as any;
                    if (params?.sheet) {
                        const sheetId = params.sheet.id;
                        const sheetName = params.sheet.name;

                        if (!savedSheetIds.has(sheetId)) {
                            savedSheetIds.add(sheetId);

                            const tempSheet: SheetTable = {
                                id: sheetId,
                                tableName: `sheet_${sheetId}`,
                                displayName: sheetName,
                                columns: [],
                                rows: []
                            };
                            sheetData.tables.push(tempSheet);

                            // A duplicated sheet already has its header row from the source.
                            const isDuplicate = !!copySourceRef.current;

                            if (!isDuplicate) {
                                setTimeout(() => {
                                    try {
                                        const workbook = univerInstance.univerAPI.getActiveWorkbook();
                                        workbook?.getSheetBySheetId(sheetId)?.setRowHeights(0, 1, 40);
                                    } catch (e) {
                                        console.error('Failed to init new sheet:', e);
                                    }
                                }, 100);
                            }

                            // Handle Duplicate vs Create
                            if (copySourceRef.current) {
                                const sourceId = copySourceRef.current;
                                copySourceRef.current = null; // Reset

                                duplicateTable(projectId, sourceId).then(async (newTable) => {
                                    if (newTable) {
                                        // Map the new Univer sheet ID to the new DB table ID
                                        sheetIdMap.set(sheetId, newTable.id);

                                        // Find the source table to copy its structure for local state
                                        const sourceTable = sheetData.tables.find(t => t.id === sourceId);

                                        if (sourceTable) {
                                            // Fetch the new rows from DB (they have new IDs)
                                            try {
                                                const response = await fetch(`/api/admin/sheet/${projectId}`);
                                                const result = await response.json();
                                                if (result.success) {
                                                    const newTableData = result.data.tables.find((t: any) => t.id === newTable.id);
                                                    if (newTableData) {
                                                        // Add the new table to local state with proper row IDs
                                                        sheetData.tables.push(newTableData);
                                                    }
                                                }
                                            } catch (e) {
                                                console.error('Failed to fetch new table rows:', e);
                                                // Fallback: copy source rows (edits won't work until refresh)
                                                const newLocalTable = {
                                                    ...sourceTable,
                                                    id: newTable.id,
                                                    rows: [...sourceTable.rows]
                                                };
                                                sheetData.tables.push(newLocalTable);
                                            }
                                        }
                                    }
                                });
                            } else {
                                createNewSheet(sheetName, sheetId).then(newTable => {
                                    if (newTable) {
                                        sheetIdMap.set(sheetId, newTable.id);
                                        const tempIdx = sheetData.tables.findIndex(t => t.id === sheetId);
                                        if (tempIdx !== -1) {
                                            sheetData.tables[tempIdx].id = newTable.id;
                                        }

                                        // Update React state to the real DB ID
                                        setCurrentTableId(prev => prev === sheetId ? newTable.id : prev);
                                        setAllTables(prev => prev.map(t =>
                                            t.id === sheetId ? { ...t, id: newTable.id } : t
                                        ));
                                    }
                                });
                            }
                        }
                    }
                }

                // Handle Tab Color Change - Save to database
                if (command.id === 'sheet.command.set-tab-color') {
                    const params = command.params as any;
                    const sheetId = params?.subUnitId;
                    const color = params?.value || null;

                    if (sheetId) {
                        const dbId = sheetIdMap.get(sheetId) || sheetId;
                        updateTabColor(projectId, dbId, color);
                    }
                }

                // Handle sheet deletion
                if (command.id === 'sheet.mutation.remove-sheet') {
                    const params = command.params as any;
                    const univerSheetId = params?.subUnitId;

                    if (univerSheetId) {
                        const dbId = sheetIdMap.get(univerSheetId) || univerSheetId;
                        const table = sheetData.tables.find(t => t.id === dbId);

                        if (table) {
                            deleteSheet(table.id).then(() => {
                                const idx = sheetData.tables.findIndex(t => t.id === table.id);
                                if (idx !== -1) sheetData.tables.splice(idx, 1);
                                sheetIdMap.delete(univerSheetId);
                            });
                        }
                    }
                }

                // Handle row insertion (Insert Row Above / Insert Row Below)
                if (command.id === 'sheet.command.insert-multi-rows-above' ||
                    command.id === 'sheet.command.insert-multi-rows-after' ||
                    command.id === 'sheet.command.insert-row-before') {

                    const params = command.params as any;
                    let range = params?.range;
                    const workbook = univerInstance.univerAPI.getActiveWorkbook();
                    const sheet = workbook?.getActiveSheet();

                    if (!range && sheet) {
                        // Fallback: Get active selection if range is not in params
                        const selection = (sheet as any).getSelection?.() || (sheet as any).getActiveSelection?.();
                        if (selection) {
                            range = selection.range || selection.getRange?.() || selection;
                        } else {
                            // Try to get ranges from getSelections if single selection fails
                            const selections = (sheet as any).getSelections?.();
                            if (selections && selections.length > 0) {
                                range = selections[0].range || selections[0];
                            }
                        }
                    }

                    if (range && sheet) {
                        const sheetId = sheet.getSheetId();
                        const dbId = sheetIdMap.get(sheetId) || sheetId;
                        const table = sheetData.tables.find(t => t.id === dbId || t.id === sheetId);

                        if (table) {
                            // Normalize range properties if they are functions/accessors
                            const startRow = range.startRow ?? range.getRow?.() ?? 0;
                            const endRow = range.endRow ?? range.getLastRow?.() ?? startRow;

                            // Determine row count: prefer param value (if number), otherwise calculate from range
                            let rowCount = 1;
                            if (typeof params.value === 'number') {
                                rowCount = params.value;
                            } else {
                                rowCount = (endRow - startRow + 1) || 1;
                            }

                            // For "insert after", the new rows go after the selection
                            // For "insert before", the new rows go at the selection position
                            let insertAtIndex = startRow;
                            if (command.id === 'sheet.command.insert-multi-rows-after') {
                                insertAtIndex = endRow + 1;
                            }

                            // Skip header row (row 0 is header)
                            if (insertAtIndex === 0) {
                                insertAtIndex = 1;
                            }

                            // Call API to insert rows
                            insertRows(table.id, insertAtIndex, rowCount).then((result) => {
                                if (result) {
                                    // Update local data
                                    result.forEach((row: any, idx: number) => {
                                        table.rows[insertAtIndex + idx] = row;
                                    });
                                    table.totalRows = (table.totalRows ?? getTableMaxRowIndex(table)) + result.length;
                                    table.loadedRows = Math.max(table.loadedRows ?? 0, insertAtIndex + result.length - 1);

                                    // FIX: If inserted at index 1 (directly after header), clear styles
                                    // because Univer inherits header styles by default
                                    if (insertAtIndex === 1) {
                                        setTimeout(() => {
                                            try {
                                                const workbook = univerInstance?.univerAPI?.getActiveWorkbook();
                                                const sheet = workbook?.getActiveSheet();
                                                if (sheet) {
                                                    // Get the range of the newly inserted rows
                                                    // (rowCount rows, all columns)
                                                    const range = sheet.getRange(insertAtIndex, 0, rowCount, table.columns.length);
                                                    if (range) {
                                                        range.clearFormat();
                                                    }
                                                }
                                            } catch (e) {
                                                console.error('Error clearing styles:', e);
                                            }
                                        }, 100); // Small delay to ensure Univer UI is ready
                                    }
                                }
                            });
                        }
                    }
                }

                // Handle row deletion
                if (command.id === 'sheet.command.remove-row-confirm' || command.id === 'sheet.command.remove-row') {
                    const params = command.params as any;
                    let range = params?.range;
                    const workbook = univerInstance.univerAPI.getActiveWorkbook();
                    const sheet = workbook?.getActiveSheet();

                    if (!range && sheet) {
                        const selection = (sheet as any).getSelection?.() || (sheet as any).getActiveSelection?.();
                        if (selection) {
                            range = selection.range || selection.getRange?.() || selection;
                        }
                    }

                    if (range && sheet) {
                        const sheetId = sheet.getSheetId();
                        const dbId = sheetIdMap.get(sheetId) || sheetId;
                        const table = sheetData.tables.find(t => t.id === dbId || t.id === sheetId);

                        if (table) {
                            const startRow = range.startRow ?? range.getRow?.() ?? 0;
                            const endRow = range.endRow ?? range.getLastRow?.() ?? startRow;

                            // Check for header deletion attempt
                            if (startRow === 0) {
                                return;
                            }

                            const rowCount = (endRow - startRow + 1) || 1;

                            deleteRows(table.id, startRow, rowCount).then((success) => {
                                if (success) {
                                    // Update local data: Remove rows and shift subsequent rows UP
                                    // 1. Remove deleted rows
                                    for (let i = 0; i < rowCount; i++) {
                                        delete table.rows[startRow + i];
                                    }

                                    // 2. Shift subsequent rows UP
                                    const rowIndices = Object.keys(table.rows)
                                        .map(Number)
                                        .sort((a, b) => a - b);

                                    for (const idx of rowIndices) {
                                        if (idx >= startRow + rowCount) {
                                            const newIdx = idx - rowCount;
                                            table.rows[newIdx] = table.rows[idx];
                                            delete table.rows[idx];

                                            // Update internal index if accessible
                                            if (table.rows[newIdx]) {
                                                (table.rows[newIdx] as any)._rowIndex = newIdx;
                                            }
                                        }
                                    }
                                    table.totalRows = Math.max(0, (table.totalRows ?? getTableMaxRowIndex(table)) - rowCount);
                                    table.loadedRows = Math.max(0, Math.min(table.loadedRows ?? 0, table.totalRows));
                                }
                            });
                        }
                    }
                }

                if (command.id === 'sheet.mutation.move-columns') {
                    const params = command.params as any;
                    const subUnitId = params?.subUnitId;
                    const sourceRange = params?.sourceRange;
                    const targetRange = params?.targetRange;

                    if (subUnitId && sourceRange && targetRange) {
                        const dbId = sheetIdMap.get(subUnitId) || subUnitId;
                        const table = sheetData.tables.find(t => t.id === dbId || t.id === subUnitId);

                        if (table) {
                            const sourceStart = sourceRange.startColumn;
                            const sourceEnd = sourceRange.endColumn ?? sourceStart;
                            const targetStart = targetRange.startColumn;
                            const movedColumnCount = (sourceEnd - sourceStart + 1) || 1;

                            if (
                                Number.isInteger(sourceStart) &&
                                Number.isInteger(sourceEnd) &&
                                Number.isInteger(targetStart) &&
                                sourceStart >= 0 &&
                                sourceEnd < table.columns.length &&
                                targetStart >= 0 &&
                                targetStart <= table.columns.length
                            ) {
                                const reorderedColumns = moveArrayItems(
                                    table.columns,
                                    sourceStart,
                                    movedColumnCount,
                                    targetStart
                                );

                                if (reorderedColumns) {
                                    const normalizedColumns = reorderedColumns.map((column, order) => ({
                                        ...column,
                                        order,
                                    }));

                                    table.columns = normalizedColumns;

                                    const reorderedColumnWidths = remapColumnWidthsForMove(
                                        table.layout?.columnWidths,
                                        normalizedColumns.length,
                                        sourceStart,
                                        movedColumnCount,
                                        targetStart
                                    );

                                    if (reorderedColumnWidths) {
                                        table.layout = {
                                            ...(table.layout || {}),
                                            columnWidths: reorderedColumnWidths,
                                        };
                                    }

                                    if (currentTableIdRef.current === table.id) {
                                        setCurrentColumns(normalizedColumns.map((column) => ({ ...column })));
                                    }

                                    void apiReorderColumns(projectId, table.id, normalizedColumns.map((column) => column.id))
                                        .catch((err) => console.error('Error persisting column order:', err));

                                    if (reorderedColumnWidths) {
                                        void (async () => {
                                            await flushQueuedTableLayoutUpdate(table.id);
                                            const saved = await saveTableLayout(
                                                table.id,
                                                { columnWidths: reorderedColumnWidths },
                                                { replaceColumnWidths: true }
                                            );
                                            if (!saved) {
                                                throw new Error('Failed to save reordered column widths');
                                            }
                                        })().catch((err) => console.error('Error saving reordered column widths:', err));
                                    }
                                }
                            }
                        }
                    }
                }

                // Handle header clicks / selection
                if (command.id?.includes('selection') || command.id?.includes('set-selections')) {
                    try {
                        const params = command.params;
                        const selections = params?.selections || params?.selectionRanges || params?.ranges;
                        const subUnitId = params?.subUnitId || params?.unitId;

                        // Check for sheet switch
                        if (subUnitId && !subUnitId.includes('__INTERNAL_') && subUnitId !== activeSheetIdRef.current) {
                            activeSheetIdRef.current = subUnitId;
                            // Update currentTableId when sheet changes and persist to localStorage
                            const dbId = sheetIdMap.get(subUnitId) || subUnitId;
                            const table = sheetData.tables.find(t => t.id === dbId);
                            if (table) {
                                setCurrentTableId(table.id);
                                setCurrentColumns(table.columns);
                                // Persist table selection
                                if (typeof window !== 'undefined') {
                                    localStorage.setItem(`lastTableId_${projectId}`, table.id);
                                }
                            }
                            return;
                        }

                        let range = null;
                        if (Array.isArray(selections) && selections.length > 0) {
                            range = selections[0].range || selections[0];
                        } else if (params?.range) {
                            range = params.range;
                        } else if (params?.startRow !== undefined) {
                            range = params;
                        }

                        if (!range || typeof range.startRow === 'undefined') return;

                        const startRow = range.startRow ?? range.getRow?.() ?? 0;
                        const endRow = range.endRow ?? range.getLastRow?.() ?? startRow;
                        const { startColumn } = range;

                        // If selection includes header row (row 0) and spans multiple rows (like Ctrl+A), modify it
                        // But allow single-row header selection for column actions
                        if (startRow === 0 && endRow > 0) {
                            const workbook = univerAPI.getActiveWorkbook();
                            const sheet = workbook?.getActiveSheet();

                            if (sheet) {
                                const { columnCount: maxColumnCount } = getSheetDimensions(sheet);

                                // Modify selection to start from row 1, keeping the same end row and columns
                                const endColumn = range.endColumn ?? range.getLastColumn?.() ?? (maxColumnCount - 1);
                                const columnCount = (endColumn - (startColumn || 0) + 1);
                                const newRange = sheet.getRange(1, startColumn || 0, endRow, columnCount);
                                newRange.activate();
                                return;
                            }
                        }

                    } catch (err) {
                        console.error('Selection handling error:', err);
                    }
                }

                // Handle Undo/Redo specific row mutations
                // When Undoing a Delete, Univer emits 'sheet.mutation.insert-row'
                // When Undoing an Insert, Univer emits 'sheet.mutation.remove-row'
                if (command.id === 'sheet.mutation.insert-row') {
                    const params = command.params as any;
                    const trigger = params?.trigger;

                    if (trigger === 'univer.command.undo' || trigger === 'univer.command.redo') {
                        const range = params.range;
                        const subUnitId = params.subUnitId;

                        if (range && subUnitId) {
                            const dbId = sheetIdMap.get(subUnitId) || subUnitId;
                            const table = sheetData.tables.find(t => t.id === dbId || t.id === subUnitId);

                            if (table) {
                                const startRow = range.startRow;
                                const rowCount = (range.endRow - range.startRow + 1) || 1;

                                // Extract original IDs if available (Undo case) to ensure we restore with same UUIDs
                                const ids: string[] = [];
                                const rowInfo = params.rowInfo;
                                if (rowInfo) {
                                    for (let i = 0; i < rowCount; i++) {
                                        const rowIndex = startRow + i;
                                        const rowData = rowInfo[rowIndex];
                                        if (rowData && rowData.custom && rowData.custom.rowId) {
                                            ids.push(rowData.custom.rowId);
                                        } else {
                                            ids.push(undefined as any);
                                        }
                                    }
                                }

                                // Shift local rows down to make space (mirroring backend behavior)
                                // We must iterate backwards to verify we don't overwrite rows as we shift
                                const indicesToShift = Object.keys(table.rows)
                                    .map(Number)
                                    .filter(idx => idx >= startRow && !isNaN(idx))
                                    .sort((a, b) => b - a);

                                indicesToShift.forEach(idx => {
                                    const row = table.rows[idx];
                                    if (row) {
                                        table.rows[idx + rowCount] = row;
                                        // Update internal index for findRowByVisualIndex
                                        const r = row as any;
                                        if (r.data) r.data._rowIndex = idx + rowCount;
                                        else r._rowIndex = idx + rowCount;

                                        delete table.rows[idx];
                                    }
                                });

                                insertRows(table.id, startRow, rowCount, ids).then((result) => {
                                    if (result) {
                                        // Update local data
                                        result.forEach((row: any) => {
                                            // Drizzle returning() order is not guaranteed, so use the _rowIndex from valid data
                                            const rowIndex = (row.data as any)?._rowIndex ?? (row as any)._rowIndex;

                                            if (typeof rowIndex === 'number') {
                                                table.rows[rowIndex] = row;
                                            } else {
                                                // Ignore rows without a resolved visual index.
                                            }
                                        });
                                        table.totalRows = (table.totalRows ?? getTableMaxRowIndex(table)) + result.length;
                                        table.loadedRows = Math.max(table.loadedRows ?? 0, startRow + result.length - 1);
                                    }
                                });
                            }
                        }
                    }
                }

                if (command.id === 'sheet.mutation.remove-row') {
                    const params = command.params as any;
                    const trigger = params?.trigger;

                    if (trigger === 'univer.command.undo' || trigger === 'univer.command.redo') {
                        const range = params.range;
                        const subUnitId = params.subUnitId;

                        if (range && subUnitId) {
                            const dbId = sheetIdMap.get(subUnitId) || subUnitId;
                            const table = sheetData.tables.find(t => t.id === dbId || t.id === subUnitId);

                            if (table) {
                                const startRow = range.startRow;
                                const rowCount = (range.endRow - range.startRow + 1) || 1;
                                deleteRows(table.id, startRow, rowCount).then((success) => {
                                    if (success) {
                                        // Update local data
                                        for (let i = 0; i < rowCount; i++) {
                                            delete table.rows[startRow + i];
                                        }
                                        // Update/Shift keys
                                        const rowIndices = Object.keys(table.rows).map(Number).sort((a, b) => a - b);
                                        for (const idx of rowIndices) {
                                            if (idx >= startRow + rowCount) {
                                                const newIdx = idx - rowCount;
                                                table.rows[newIdx] = table.rows[idx];
                                                delete table.rows[idx];
                                                if (table.rows[newIdx]) (table.rows[newIdx] as any)._rowIndex = newIdx;
                                            }
                                        }
                                        table.totalRows = Math.max(0, (table.totalRows ?? getTableMaxRowIndex(table)) - rowCount);
                                        table.loadedRows = Math.max(0, Math.min(table.loadedRows ?? 0, table.totalRows));
                                    }
                                });
                            }
                        }
                    }
                }

                // Handle cut/move range operations directly.
                // Univer may emit this mutation without a full source-clear set-range-values payload.
                if (command.id === 'sheet.mutation.move-range') {
                    const params = command.params as any;

                    const persistMatrix = async (sheetId: string | undefined, matrix: unknown) => {
                        if (!sheetId || !matrix || typeof matrix !== 'object') return;

                        const dbId = sheetIdMap.get(sheetId) || sheetId;
                        const table = sheetData.tables.find(t => t.id === dbId || t.id === sheetId);
                        if (!table) return;

                        const rowsByVisualIndex = buildRowsByVisualIndex(table.rows);
                        const rowUpdates = new Map<string, { rowId: string; updates: Record<string, unknown> }>();

                        Object.entries(matrix as Record<string, unknown>).forEach(([rowStr, cols]) => {
                            const rowIndex = parseInt(rowStr);
                            if (isNaN(rowIndex) || rowIndex <= 0) return; // Ignore header/invalid rows
                            if (!cols || typeof cols !== 'object') return;

                            const rowData = rowsByVisualIndex.get(rowIndex);
                            if (!rowData) return;

                            const rowId = (rowData as any).id;
                            if (!rowId) return;

                            if (!rowUpdates.has(rowId)) {
                                rowUpdates.set(rowId, { rowId, updates: {} });
                            }

                            Object.entries(cols as Record<string, unknown>).forEach(([colStr, cellData]) => {
                                const colIndex = parseInt(colStr);
                                if (isNaN(colIndex) || colIndex < 0) return;
                                if (colIndex >= table.columns.length) return;

                                const column = table.columns[colIndex];
                                if (!column) return;

                                const valueToSave = cellData ?? null;
                                rowUpdates.get(rowId)!.updates[column.columnName] = valueToSave;
                            });
                        });

                        await flushPendingStyleWriteBatch(table.id);

                        Array.from(rowUpdates.values()).forEach(({ rowId, updates }) => {
                            if (Object.keys(updates).length > 0) {
                                const writeOptions = getActivePasteWriteOptions(table.id);
                                void trackPasteWritePromise(
                                    saveBatchCellEdit(table.id, rowId, updates, rowEditPromisesRef.current, writeOptions),
                                    table.id
                                ).catch((error) => {
                                    console.error('Error saving moved range:', error);
                                });
                            }
                        });
                    };

                    const fromSheetId = params?.from?.subUnitId;
                    const toSheetId = params?.to?.subUnitId;
                    const fromMatrix = params?.from?.value;
                    const toMatrix = params?.to?.value;

                    // Source matrix should clear moved-out cells.
                    await persistMatrix(fromSheetId, fromMatrix);
                    // Destination matrix should persist moved-in values.
                    await persistMatrix(toSheetId, toMatrix);
                }

                // Handle cell edits
                if (command.id === 'sheet.mutation.set-range-values') {
                    const params = command.params as any;
                    const trigger = params?.trigger;

                    if (trigger === BACKGROUND_ROW_HYDRATION_TRIGGER) {
                        return;
                    }

                    // Skip saves triggered by attachment hyperlink formatting
                    if (skipHyperlinkSaveRef.current) return;
                    clearExpiredPendingNoOpEdit();
                    const sheetId = params?.subUnitId || params?.sheetId;
                    const cellValue = params?.cellValue || params?.values || params?.value;
                    const commandRange = params?.range;

                    // UNDO/REDO RACE CONDITION FIX:
                    // When undoing a delete, Univer triggers 'sheet.mutation.insert-row' THEN 'sheet.mutation.set-range-values'.
                    // Our 'insert-row' handler calls the backend asynchronously to restore rows.
                    // We must wait for that to complete (and local table.rows to update) before processing 'set-range-values',
                    // otherwise we won't find the restored row and might try to create a duplicate.
                    if (trigger === 'univer.command.undo' || trigger === 'univer.command.redo') {
                        await new Promise(resolve => setTimeout(resolve, 300));
                    }

                    // IGNORE style inheritance when inserting a row directly under header
                    // Univer automatically copies styles from the row above (header).
                    // We don't want to persist header styles to the database for data rows.
                    // if (trigger === 'sheet.command.insert-row-by-range') {
                    //    // Debug log removed
                    // }

                    if (!sheetId) return;

                    const dbId = sheetIdMap.get(sheetId) || sheetId;
                    const table = sheetData.tables.find(t => t.id === dbId || t.id === sheetId);

                    if (!table) return;
                    if (clearingTableIdsRef.current.has(table.id)) {
                        return;
                    }

                    const workbook = univerAPI.getActiveWorkbook();
                    const sheet = workbook?.getSheetBySheetId(sheetId) || workbook?.getActiveSheet();
                    const resolvedRange = normalizeSheetRange(commandRange)
                        || getPrimarySheetSelectionRange(sheet, params)
                        || getMatrixBounds(cellValue);
                    const rowsByVisualIndex = buildRowsByVisualIndex(table.rows);

                    if (isFullTableClearMutationSuppressed(table.id)) {
                        return;
                    }

                    const shouldRunKeyboardFullTableClear =
                        hasRecentKeyboardSelectAllDeleteIntent()
                        && isClearMatrixPayload(cellValue);

                    if (shouldRunKeyboardFullTableClear) {
                        consumeKeyboardSelectAllDeleteIntent();
                        pendingSelectAllIntent = null;
                        pendingFullTableClear = null;
                        await runFullTableClear(table, sheetId);
                        return;
                    }

                    const shouldRunFullTableClear =
                        consumePendingFullTableClearFor(sheetId, table.id)
                        || (hasRecentSelectAllIntentFor(sheetId, table.id) && isClearMatrixPayload(cellValue))
                        || isFullTableClearMutation(table, resolvedRange, cellValue);

                    if (shouldRunFullTableClear) {
                        pendingSelectAllIntent = null;
                        await runFullTableClear(table);
                        return;
                    }

                    let rangeStartRow = -1, rangeEndRow = -1, rangeStartCol = -1, rangeEndCol = -1;
                    if (resolvedRange) {
                        rangeStartRow = resolvedRange.startRow;
                        rangeEndRow = resolvedRange.endRow;
                        rangeStartCol = resolvedRange.startColumn;
                        rangeEndCol = resolvedRange.endColumn;
                    }

                    if (cellValue && typeof cellValue === 'object') {
                        // Collect updates per row for batch processing
                        const rowUpdates = new Map<string, {
                            rowId: string;
                            rowData: Record<string, unknown>;
                            updates: Record<string, unknown>;
                        }>();
                        const newRowUpdates = new Map<string, { rowIndex: number; updates: Map<string, { colIndex: number; column: SheetColumn; value: unknown }> }>();
                        let processedRowEntryCount = 0;

                        for (const [rowStr, cols] of Object.entries(cellValue) as Array<[string, any]>) {
                            const rowIndex = parseInt(rowStr);
                            if (isNaN(rowIndex) || rowIndex < 0) {
                                continue;
                            }

                            // BLOCK saving header styles to Row 1
                            if (rowIndex === 1 && trigger === 'sheet.command.insert-row-by-range') {
                                continue;
                            }

                            if (rangeStartRow >= 0 && (rowIndex < rangeStartRow || rowIndex > rangeEndRow)) {
                                continue;
                            }

                            // Handle header row (process individually, no batching)
                            if (rowIndex === 0) {
                                if (cols && typeof cols === 'object') {
                                    Object.entries(cols).forEach(([colStr, cellData]: [string, any]) => {
                                        const colIndex = parseInt(colStr);
                                        if (isNaN(colIndex) || colIndex < 0) return;
                                        if (rangeStartCol >= 0 && (colIndex < rangeStartCol || colIndex > rangeEndCol)) return;
                                        if (colIndex >= table.columns.length) return;
                                        if (consumePendingNoOpEdit(sheetId, rowIndex, colIndex)) return;

                                        const column = table.columns[colIndex];
                                        if (!column) return;

                                        const valueToSave = cellData ?? null;
                                        if (valueToSave && typeof valueToSave === 'object') {
                                            let normalizedData = valueToSave;
                                            if (valueToSave.a && typeof valueToSave.a === 'object') {
                                                normalizedData = {
                                                    ...valueToSave,
                                                    a: {
                                                        ...valueToSave.a,
                                                        v: column.displayName || column.columnName
                                                    }
                                                };
                                            } else if (valueToSave.v !== undefined) {
                                                normalizedData = {
                                                    ...valueToSave,
                                                    v: column.displayName || column.columnName
                                                };
                                            }
                                            handleHeaderCellEdit(table.id, column.id, normalizedData);
                                        }
                                    });
                                }
                                processedRowEntryCount += 1;
                                if (processedRowEntryCount % PASTE_PROCESSING_YIELD_INTERVAL === 0) {
                                    await yieldToBrowser();
                                }
                                continue;
                            }

                            // Handle data rows - collect updates per row
                            const dataRowIndex = rowIndex;
                            if (dataRowIndex < 0) return;

                            const rowData = rowsByVisualIndex.get(dataRowIndex);

                            if (rowData) {
                                const rowId = (rowData as any).id;
                                if (rowId) {
                                    if (!rowUpdates.has(rowId)) {
                                        rowUpdates.set(rowId, {
                                            rowId,
                                            rowData,
                                            updates: {},
                                        });
                                    }

                                    if (cols && typeof cols === 'object') {
                                        Object.entries(cols).forEach(([colStr, cellData]: [string, any]) => {
                                            const colIndex = parseInt(colStr);
                                            if (isNaN(colIndex) || colIndex < 0) return;
                                            if (rangeStartCol >= 0 && (colIndex < rangeStartCol || colIndex > rangeEndCol)) return;
                                            if (colIndex >= table.columns.length) return;
                                            if (consumePendingNoOpEdit(sheetId, rowIndex, colIndex)) return;

                                            const column = table.columns[colIndex];
                                            if (!column) return;

                                            const currentValue = rowData[column.columnName];
                                            const valueToSave = mergeCellEditForPersistence(currentValue, cellData ?? null);
                                            if (!hasMeaningfulCellEdit(currentValue, valueToSave)) {
                                                return;
                                            }
                                            rowUpdates.get(rowId)!.updates[column.columnName] = valueToSave;
                                        });
                                    }
                                }
                            } else {
                                if (cols && typeof cols === 'object' && !matrixRowHasPersistableNewRowCell(cols as Record<string, unknown>)) {
                                    processedRowEntryCount += 1;
                                    if (processedRowEntryCount % PASTE_PROCESSING_YIELD_INTERVAL === 0) {
                                        await yieldToBrowser();
                                    }
                                    continue;
                                }

                                // Row doesn't exist yet - collect for creation
                                const promiseKey = `${table.id}_${dataRowIndex}`;
                                if (!newRowUpdates.has(promiseKey)) {
                                    newRowUpdates.set(promiseKey, {
                                        rowIndex: dataRowIndex,
                                        updates: new Map()
                                    });
                                }

                                if (cols && typeof cols === 'object') {
                                    Object.entries(cols).forEach(([colStr, cellData]: [string, any]) => {
                                        const colIndex = parseInt(colStr);
                                        if (isNaN(colIndex) || colIndex < 0) return;
                                        if (rangeStartCol >= 0 && (colIndex < rangeStartCol || colIndex > rangeEndCol)) return;
                                        if (colIndex >= table.columns.length) return;
                                        if (consumePendingNoOpEdit(sheetId, rowIndex, colIndex)) return;

                                        const column = table.columns[colIndex];
                                        if (!column) return;

                                        const valueToSave = mergeCellEditForPersistence(undefined, cellData ?? null);
                                        newRowUpdates.get(promiseKey)!.updates.set(column.columnName, {
                                            colIndex,
                                            column,
                                            value: valueToSave
                                        });
                                    });
                                }
                            }

                            processedRowEntryCount += 1;
                            if (processedRowEntryCount % PASTE_PROCESSING_YIELD_INTERVAL === 0) {
                                await yieldToBrowser();
                            }
                        }

                        const existingRowsToSave = Array.from(rowUpdates.values())
                            .filter(({ updates }) => Object.keys(updates).length > 0);

                        const applyLocalExistingRowUpdates = () => {
                            existingRowsToSave.forEach(({ rowData, updates }) => {
                                Object.entries(updates).forEach(([columnName, value]) => {
                                    rowData[columnName] = value;

                                    const nestedRowData = (rowData as any).data;
                                    if (nestedRowData && typeof nestedRowData === 'object') {
                                        nestedRowData[columnName] = value;
                                    }
                                });
                            });
                        };

                        const newRowsToCreate = Array.from(newRowUpdates.entries()).flatMap(([promiseKey, { rowIndex, updates }]) => {
                            if (updates.size === 0) return [];

                            // Null-only clears do not create rows, but style-only cells do.
                            const hasPersistableCell = Array.from(updates.values()).some(({ value }) => (
                                hasPersistableCellForNewRowCreation(value)
                            ));

                            if (!hasPersistableCell) {
                                return [];
                            }

                            const initialRowData: Record<string, unknown> = {};
                            Array.from(updates.entries()).forEach(([columnName, { value }]) => {
                                initialRowData[columnName] = value;
                            });

                            if (Object.keys(initialRowData).length === 0) {
                                return [];
                            }

                            return [{
                                promiseKey,
                                rowIndex,
                                data: initialRowData,
                            }];
                        });

                        const isStyleOnlyExistingRowWrite =
                            newRowsToCreate.length === 0
                            && existingRowsToSave.length > 0
                            && existingRowsToSave.every(({ rowData, updates }) => (
                                Object.entries(updates).every(([columnName, value]) => (
                                    hasStyleOnlyCellEdit(rowData[columnName], value)
                                ))
                            ));

                        if (isStyleOnlyExistingRowWrite) {
                            queueStyleOnlyRowUpdates(
                                table.id,
                                existingRowsToSave.map(({ rowId, rowData, updates }) => ({
                                    rowId,
                                    rowData,
                                    updates,
                                })),
                                getActivePasteWriteOptions(table.id)
                            );
                            return;
                        }

                        await flushPendingStyleWriteBatch(table.id);

                        const writeOptions = getActivePasteWriteOptions(table.id);
                        const totalPasteWriteCount = existingRowsToSave.length + newRowsToCreate.length;
                        const totalPasteCellCount = existingRowsToSave.reduce((count, row) => {
                            return count + Object.keys(row.updates).length;
                        }, 0) + newRowsToCreate.reduce((count, row) => {
                            return count + Object.keys(row.data).length;
                        }, 0);
                        const hasCollectedRangeWrites = existingRowsToSave.length > 0 || newRowsToCreate.length > 0;
                        const shouldUseBulkRangeWrite = totalPasteWriteCount > 1;
                        const shouldUseLargePasteImport = totalPasteWriteCount >= LARGE_PASTE_IMPORT_ROW_THRESHOLD
                            || totalPasteCellCount >= LARGE_PASTE_IMPORT_CELL_THRESHOLD;

                        if (existingRowsToSave.length > 0) {
                            applyLocalExistingRowUpdates();
                        }

                        if (hasCollectedRangeWrites && shouldUseBulkRangeWrite) {
                            trackPendingPasteWrites(totalPasteWriteCount);
                            const progressSession = writeOptions ? activePasteSession : null;
                            if (progressSession) {
                                progressSession.totalRowsQueued += totalPasteWriteCount;
                                syncPasteSessionProgress(progressSession);
                            } else {
                                startBulkWriteProgress(totalPasteWriteCount);
                            }
                            let reportedProcessedRows = 0;

                            const bulkPromise = trackPasteWritePromise(
                                (shouldUseLargePasteImport ? saveLargePasteImport : saveBulkPaste)(
                                    table.id,
                                    existingRowsToSave.map(({ rowId, updates }) => ({ rowId, updates })),
                                    newRowsToCreate.map(({ rowIndex, data }) => ({ rowIndex, data })),
                                    writeOptions,
                                    (progress) => {
                                        const deltaRows = progress.processedRows - reportedProcessedRows;
                                        if (deltaRows > 0) {
                                            releasePendingPasteWrites(deltaRows);
                                            reportedProcessedRows = progress.processedRows;

                                            if (progressSession) {
                                                progressSession.processedRows += deltaRows;
                                                syncPasteSessionProgress(progressSession);
                                            } else {
                                                updateBulkWriteProgress(progress);
                                            }
                                        }
                                    }
                                ).then((result) => {
                                    if (!result) {
                                        return null;
                                    }

                                    result.createdRows.forEach((row) => {
                                        const rowIndex = (row.data as Record<string, unknown>)._rowIndex;
                                        const normalizedRow = {
                                            id: row.id,
                                            ...row.data,
                                        };

                                        if (typeof rowIndex === 'number') {
                                            table.rows[rowIndex] = normalizedRow;
                                        } else {
                                            table.rows.push(normalizedRow);
                                        }
                                    });
                                    table.totalRows = Math.max(
                                        table.totalRows ?? 0,
                                        ...result.createdRows.map((row) => Number((row.data as Record<string, unknown>)._rowIndex ?? 0))
                                    );
                                    table.loadedRows = Math.max(
                                        table.loadedRows ?? 0,
                                        ...result.createdRows.map((row) => Number((row.data as Record<string, unknown>)._rowIndex ?? 0))
                                    );

                                    return result;
                                }),
                                table.id
                            );

                            newRowsToCreate.forEach(({ promiseKey }) => {
                                rowCreationPromisesRef.current.set(promiseKey, bulkPromise);
                            });

                            bulkPromise
                                .catch((error) => {
                                    console.error('Error bulk-saving range updates:', error);
                                    return null;
                                })
                                .finally(() => {
                                    if (reportedProcessedRows < totalPasteWriteCount) {
                                        releasePendingPasteWrites(totalPasteWriteCount - reportedProcessedRows);
                                    }

                                    newRowsToCreate.forEach(({ promiseKey }) => {
                                        if (rowCreationPromisesRef.current.get(promiseKey) === bulkPromise) {
                                            rowCreationPromisesRef.current.delete(promiseKey);
                                        }
                                    });

                                    if (!progressSession) {
                                        finishBulkWriteProgress();
                                    }
                                });
                        } else {
                            existingRowsToSave.forEach(({ rowId, updates }) => {
                                trackPendingPasteWrites(1);

                                saveBatchCellEdit(table.id, rowId, updates, rowEditPromisesRef.current)
                                    .catch((error) => {
                                        console.error('Error saving pasted row updates:', error);
                                    })
                                    .finally(() => {
                                        releasePendingPasteWrites(1);
                                    });
                            });

                            newRowsToCreate.forEach(({ promiseKey, rowIndex, data }) => {
                                let rowPromise = rowCreationPromisesRef.current.get(promiseKey);
                                let trackedPendingPasteWrite = false;
                                if (!rowPromise) {
                                    trackPendingPasteWrites(1);
                                    trackedPendingPasteWrite = true;
                                    rowPromise = createNewRow(table.id, data, rowIndex);
                                    rowCreationPromisesRef.current.set(promiseKey, rowPromise);
                                }

                                rowPromise
                                    .catch((error) => {
                                        console.error('Error creating pasted row:', error);
                                        return null;
                                    })
                                    .finally(() => {
                                        if (trackedPendingPasteWrite) {
                                            releasePendingPasteWrites(1);
                                        }

                                        if (rowCreationPromisesRef.current.get(promiseKey) === rowPromise) {
                                            rowCreationPromisesRef.current.delete(promiseKey);
                                        }
                                    });
                            });
                        }
                    }
                }

                // Handle column width changes
                if (command.id === 'sheet.mutation.set-worksheet-col-width') {
                    const params = command.params as any;
                    const subUnitId = params?.subUnitId;
                    const colWidth = params?.colWidth;
                    const ranges = params?.ranges;

                    if (subUnitId && typeof colWidth === 'number' && Array.isArray(ranges) && ranges.length > 0) {
                        const dbId = sheetIdMap.get(subUnitId) || subUnitId;
                        const table = sheetData.tables.find(t => t.id === dbId || t.id === subUnitId);

                        if (table) {
                            const columnWidths: Record<number, number> = {};

                            // Process all ranges (usually one, but could be multiple)
                            ranges.forEach((range: any) => {
                                const startCol = range?.startColumn;
                                const endCol = range?.endColumn ?? startCol;

                                // Apply width to all columns in the range
                                for (let col = startCol; col <= endCol; col++) {
                                    if (typeof col === 'number' && col >= 0) {
                                        columnWidths[col] = colWidth;
                                    }
                                }
                            });

                            if (Object.keys(columnWidths).length > 0) {
                                queueTableLayoutUpdate(table.id, { columnWidths });
                            }
                        }
                    }
                }

                // Handle row height changes
                if (command.id === 'sheet.mutation.set-worksheet-row-height') {
                    const params = command.params as any;
                    const subUnitId = params?.subUnitId;
                    const rowHeight = params?.rowHeight;
                    const ranges = params?.ranges;

                    if (subUnitId && typeof rowHeight === 'number' && Array.isArray(ranges) && ranges.length > 0) {
                        const dbId = sheetIdMap.get(subUnitId) || subUnitId;
                        const table = sheetData.tables.find(t => t.id === dbId || t.id === subUnitId);

                        if (table) {
                            const rowHeights: Record<number, number> = {};

                            // Process all ranges (usually one, but could be multiple)
                            ranges.forEach((range: any) => {
                                const startRow = range?.startRow;
                                const endRow = range?.endRow ?? startRow;

                                // Apply height to all rows in the range
                                for (let row = startRow; row <= endRow; row++) {
                                    if (typeof row === 'number' && row >= 0) {
                                        rowHeights[row] = rowHeight;
                                    }
                                }
                            });

                            if (Object.keys(rowHeights).length > 0) {
                                queueTableLayoutUpdate(table.id, { rowHeights });
                            }
                        }
                    }
                }

                // Handle clear operations (Clear Contents, Clear All)
                // These commands use set-range-values with null values, but we also catch the clear commands directly
                if (command.id === 'sheet.command.clear-selection-content' ||
                    command.id === 'sheet.command.clear-selection-all' ||
                    command.id === 'sheet.command.clear-selection-format') {

                    // Get the current selection to know which cells to clear
                    const workbook = univerInstance.univerAPI.getActiveWorkbook();
                    const sheet = workbook?.getActiveSheet();

                    if (sheet) {
                        const sheetId = sheet.getSheetId();
                        const dbId = sheetIdMap.get(sheetId) || sheetId;
                        const table = sheetData.tables.find(t => t.id === dbId || t.id === sheetId);

                        if (table) {
                            if (isFullTableClearMutationSuppressed(table.id)) {
                                return;
                            }

                            const range = getPrimarySheetSelectionRange(sheet, command.params);
                            if (range) {
                                const startRow = range.startRow;
                                const endRow = range.endRow;
                                const startColumn = range.startColumn;
                                const endColumn = range.endColumn;
                                const rowsByVisualIndex = buildRowsByVisualIndex(table.rows);

                                if (
                                    command.id === 'sheet.command.clear-selection-content'
                                    || command.id === 'sheet.command.clear-selection-all'
                                ) {
                                    const shouldDeleteAllPersistedRows =
                                        consumePendingFullTableClearFor(sheetId, table.id)
                                        || hasRecentSelectAllIntentFor(sheetId, table.id)
                                        || selectionCoversAllPersistedRows(table, range);

                                    if (shouldDeleteAllPersistedRows) {
                                        pendingSelectAllIntent = null;
                                        await runFullTableClear(table);
                                        return;
                                    }
                                }

                                const rowUpdates = new Map<string, {
                                    rowId: string;
                                    rowData: Record<string, unknown>;
                                    updates: Record<string, unknown>;
                                }>();

                                // Collect clear operations per row so large formatting/content clears
                                // can be persisted through the bulk row API instead of cell-by-cell writes.
                                for (let rowIndex = startRow; rowIndex <= endRow; rowIndex++) {
                                    // Skip header row
                                    if (rowIndex === 0) continue;

                                    const rowData = rowsByVisualIndex.get(rowIndex);
                                    if (!rowData) continue;

                                    const rowId = (rowData as any).id;
                                    if (!rowId) continue;

                                    if (!rowUpdates.has(rowId)) {
                                        rowUpdates.set(rowId, {
                                            rowId,
                                            rowData,
                                            updates: {},
                                        });
                                    }

                                    for (let colIndex = startColumn; colIndex <= endColumn; colIndex++) {
                                        if (colIndex >= table.columns.length) continue;

                                        const column = table.columns[colIndex];
                                        if (!column) continue;

                                        // For Clear Contents and Clear All, save null/empty value
                                        if (command.id === 'sheet.command.clear-selection-content' ||
                                            command.id === 'sheet.command.clear-selection-all') {
                                            rowUpdates.get(rowId)!.updates[column.columnName] = null;
                                        }

                                        // For Clear Format, we need to clear just the styling
                                        // The value stays but s (style) becomes null
                                        if (command.id === 'sheet.command.clear-selection-format') {
                                            // Get current cell value and save with null style
                                            const currentValue = rowData[column.columnName];
                                            if (currentValue && typeof currentValue === 'object') {
                                                const cleared = { ...(currentValue as any), s: null };
                                                if (hasMeaningfulCellEdit(currentValue, cleared)) {
                                                    rowUpdates.get(rowId)!.updates[column.columnName] = cleared;
                                                }
                                            }
                                        }
                                    }
                                }

                                const rowsToSave = Array.from(rowUpdates.values())
                                    .filter(({ updates }) => Object.keys(updates).length > 0);

                                if (rowsToSave.length === 0) {
                                    return;
                                }

                                if (command.id === 'sheet.command.clear-selection-format') {
                                    queueStyleOnlyRowUpdates(
                                        table.id,
                                        rowsToSave.map(({ rowId, rowData, updates }) => ({
                                            rowId,
                                            rowData,
                                            updates,
                                        }))
                                    );
                                    return;
                                }

                                await flushPendingStyleWriteBatch(table.id);

                                const applyLocalRowUpdates = () => {
                                    rowsToSave.forEach(({ rowData, updates }) => {
                                        Object.entries(updates).forEach(([columnName, value]) => {
                                            rowData[columnName] = value;

                                            const nestedRowData = (rowData as any).data;
                                            if (nestedRowData && typeof nestedRowData === 'object') {
                                                nestedRowData[columnName] = value;
                                            }
                                        });
                                    });
                                };

                                const totalClearCellCount = rowsToSave.reduce((count, row) => {
                                    return count + Object.keys(row.updates).length;
                                }, 0);
                                const shouldUseBulkClearWrite = rowsToSave.length > 1;
                                const shouldUseLargeClearImport = rowsToSave.length >= LARGE_PASTE_IMPORT_ROW_THRESHOLD
                                    || totalClearCellCount >= LARGE_PASTE_IMPORT_CELL_THRESHOLD;

                                if (shouldUseBulkClearWrite) {
                                    trackPendingPasteWrites(rowsToSave.length);
                                    startBulkWriteProgress(rowsToSave.length);
                                    let reportedProcessedRows = 0;

                                    (shouldUseLargeClearImport ? saveLargePasteImport : saveBulkPaste)(
                                        table.id,
                                        rowsToSave.map(({ rowId, updates }) => ({ rowId, updates })),
                                        [],
                                        undefined,
                                        (progress) => {
                                            const deltaRows = progress.processedRows - reportedProcessedRows;
                                            if (deltaRows > 0) {
                                                releasePendingPasteWrites(deltaRows);
                                                reportedProcessedRows = progress.processedRows;
                                                updateBulkWriteProgress(progress);
                                            }
                                        }
                                    )
                                        .then((result) => {
                                            if (!result) {
                                                return null;
                                            }

                                            applyLocalRowUpdates();
                                            return result;
                                        })
                                        .catch((error) => {
                                            console.error('Error bulk-clearing row updates:', error);
                                            return null;
                                        })
                                        .finally(() => {
                                            if (reportedProcessedRows < rowsToSave.length) {
                                                releasePendingPasteWrites(rowsToSave.length - reportedProcessedRows);
                                            }

                                            finishBulkWriteProgress();
                                        });
                                } else {
                                    const [rowToSave] = rowsToSave;
                                    trackPendingPasteWrites(1);

                                    saveBatchCellEdit(table.id, rowToSave.rowId, rowToSave.updates, rowEditPromisesRef.current)
                                        .then(() => {
                                            applyLocalRowUpdates();
                                        })
                                        .catch((error) => {
                                            console.error('Error clearing row updates:', error);
                                        })
                                        .finally(() => {
                                            releasePendingPasteWrites(1);
                                        });
                                }
                            }
                        }
                    }
                }
            });
        } catch (error) {
            console.error('❌ Setup failed:', error);
        }
    }, [
        createNewRow,
        createNewSheet,
        deleteSheet,
        finishBulkWriteProgress,
        flushPendingStyleWriteBatch,
        handleHeaderCellEdit,
        projectId,
        queueStyleOnlyRowUpdates,
        releasePendingPasteWrites,
        startBulkWriteProgress,
        trackPendingPasteWrites,
        updateBulkWriteProgress,
    ]);

    // Initialize Univer
    useEffect(() => {
        let isMounted = true;
        let dimensionCheckInterval: NodeJS.Timeout | null = null;
        let timeoutId: NodeJS.Timeout | null = null;
        let initialSheetActivationFrameId: number | null = null;
        let attachmentHydrationTimeoutId: number | null = null;
        const clearingTableIds = clearingTableIdsRef.current;
        const zeroBasedRowHeaderCounts = zeroBasedRowHeaderCountsRef.current;

        if (!containerRef.current) return;
        if (univerRef.current) return;

        const initializeSheet = async () => {
            setIsLoading(true);
            setError(null);

            // Wait for container to have positive dimensions
            // This prevents the "column width is less than 0" UniverJS error
            const waitForDimensions = (): Promise<boolean> => {
                return new Promise((resolve) => {
                    const checkDimensions = () => {
                        // Abort if component unmounted
                        if (!isMounted) {
                            if (dimensionCheckInterval) {
                                clearInterval(dimensionCheckInterval);
                                dimensionCheckInterval = null;
                            }
                            resolve(false);
                            return;
                        }

                        const container = containerRef.current;
                        if (container && container.isConnected) {
                            // Use clientWidth/Height for reliable content box size
                            // Require a minimum size so Univer does not compute invalid dimensions.
                            if (container.clientWidth >= CONTAINER_READY_DIMENSION_PX && container.clientHeight >= CONTAINER_READY_DIMENSION_PX) {
                                if (dimensionCheckInterval) {
                                    clearInterval(dimensionCheckInterval);
                                    dimensionCheckInterval = null;
                                }
                                resolve(true);
                                return;
                            }
                        }
                    };

                    // Check immediately
                    checkDimensions();

                    // If not ready, poll every 50ms
                    dimensionCheckInterval = setInterval(checkDimensions, 50);

                    // Timeout after 5 seconds to prevent infinite waiting
                    timeoutId = setTimeout(() => {
                        if (dimensionCheckInterval) {
                            clearInterval(dimensionCheckInterval);
                            dimensionCheckInterval = null;
                        }
                        // Only proceed if still mounted
                        resolve(isMounted);
                    }, 5000);
                });
            };

            try {
                clearBackgroundProgressHideTimeout();
                setBackgroundHydrationProgress(createEmptyHydrationProgress());
                const hasDimensions = await waitForDimensions();

                // Abort if unmounted during dimension wait
                if (!isMounted || !hasDimensions) {
                    return;
                }

                setStatus('Loading Project Data...');
                const [permissionBootstrap, initiallyLoadedData] = await Promise.all([
                    loadSheetPermissionBootstrap(projectId),
                    loadSheetData(),
                ]);
                let data = initiallyLoadedData;

                // A protected workbook must not hydrate a non-manager from an older,
                // unmasked browser snapshot. Permission and sheet requests run in
                // parallel, but cached data is never rendered until this check passes.
                if (
                    permissionBootstrap.hasProtection
                    && !permissionBootstrap.canManage
                    && restoredSheetCacheRef.current
                ) {
                    const freshDataPromise = freshSheetDataPromiseRef.current
                        ?? fetchFreshSheetData();
                    freshSheetDataPromiseRef.current = null;
                    clearCachedSheetSession(projectId);
                    const [, freshData] = await Promise.all([
                        deleteCachedWorkbook(projectId),
                        freshDataPromise,
                    ]);
                    data = freshData;
                    restoredSheetCacheRef.current = false;
                    if (data) {
                        setCachedSheetSession(projectId, data);
                    }
                }

                // Abort if unmounted during data load
                if (!isMounted) return;

                if (!data) {
                    setError('Failed to load spreadsheet data');
                    setIsLoading(false);
                    return;
                }

                if (data.projectId !== projectId || activeProjectIdRef.current !== projectId) {
                    return;
                }

                // Final check: verify container still exists, is connected, and has positive dimensions
                const container = containerRef.current;
                if (!container || !isMounted || !container.isConnected) {
                    return;
                }

                // Strict dimension check before passing to Univer
                if (container.clientWidth < CONTAINER_READY_DIMENSION_PX || container.clientHeight < CONTAINER_READY_DIMENSION_PX) {
                    return;
                }

                setStatus('Initializing Univer...');
                const workbookData = convertToWorkbook(data, projectId, permissionBootstrap.resources);
                const initialTableId = resolveInitialTableId(data.tables);
                const initialTable = data.tables.find(t => t.id === initialTableId) || data.tables[0] || null;

                if (initialTable) {
                    setCurrentTableId(initialTable.id);
                    setCurrentColumns(initialTable.columns);

                    // Save to localStorage for persistence across tab switches
                    if (typeof window !== 'undefined') {
                        const storageKey = `lastTableId_${projectId}`;
                        localStorage.setItem(storageKey, initialTable.id);
                    }
                }

                setAllTables(data.tables.map(t => ({ id: t.id, displayName: t.displayName })));

                // Final mount check before expensive Univer creation
                if (!isMounted) return;

                const { univerAPI, univer } = createUniver({
                    darkMode: isDarkTheme(),
                    locale: LocaleType.EN_US,
                    locales: {
                        [LocaleType.EN_US]: mergeLocales(
                            UniverPresetSheetsCoreEnUS,
                            UniverPresetSheetsConditionalFormattingEnUS,
                            UniverPresetSheetsDataValidationEnUS,
                            UniverPresetSheetsFilterEnUS,
                            UniverPresetSheetsFindReplaceEnUS,
                            UniverPresetSheetsSortEnUS,
                            UniverPresetSheetsHyperLinkEnUS
                        )
                    },
                    presets: [
                        UniverSheetsCorePreset({
                            container: container,
                            menu: getSheetMenuConfig(permissionBootstrap.canManage),
                            sheets: {
                                protectedRangeShadow: 'non-editable',
                            },
                        }),
                        UniverSheetsConditionalFormattingPreset(),
                        UniverSheetsDataValidationPreset(),
                        UniverSheetsFilterPreset(),
                        UniverSheetsFindReplacePreset(),
                        UniverSheetsSortPreset(),
                        UniverSheetsHyperLinkPreset({
                            urlHandler: {
                                navigateToOtherWebsite: (url) => {
                                    if (isImageUrl(url)) {
                                        setImagePreview({
                                            url,
                                            alt: extractAttachmentFileName(url),
                                        });
                                        return;
                                    }

                                    window.open(url, '_blank', 'noopener,noreferrer');
                                },
                            },
                        }),
                    ],
                    override: [
                        [IAuthzIoService, { useValue: new ProjectSheetAuthzService(projectId) }],
                    ],
                });

                // If unmounted during createUniver, dispose immediately
                if (!isMounted) {
                    try { univerAPI?.dispose(); } catch (e) { /* ignore */ }
                    return;
                }

                univerRef.current = { univerAPI, univer } as any;

                const injector = univer.__getInjector();

                const userManager = injector.get(UserManagerService);
                permissionBootstrap.users.forEach((permissionUser) => {
                    userManager.addUser({
                        userID: permissionUser.id,
                        name: permissionUser.name,
                        avatar: '',
                    });
                });
                userManager.setCurrentUser({
                    userID: permissionBootstrap.currentUser.id,
                    name: permissionBootstrap.currentUser.name,
                    avatar: '',
                });

                setStatus('Creating workbook...');
                univerAPI.createWorkbook(workbookData as any);

                // Sheets UI services are registered as part of workbook creation.
                // Resolving this service earlier causes Redi's missing-dependency error.
                const permissionUserManager = injector.get(SheetPermissionUserManagerService);
                permissionUserManager.setCanEditUserList(
                    permissionBootstrap.users.map(toUniverCollaborator)
                );

                // Columns are managed in the action builder, so the header row has no right-click
                // menu. This also keeps Univer's cell menu (paste, clear, delete) off the titles.
                try {
                    const hoverManagerService = injector.get(HoverManagerService);
                    const contextMenuService = injector.get(IContextMenuService);

                    headerPointerSubRef.current = hoverManagerService.currentPointerDownCell$.subscribe((cell) => {
                        if (!cell || cell.row !== 0 || cell.event?.button !== 2) return;

                        // Suppress Univer's menu for this click, whether its listener
                        // ran before this one (hide) or runs after it (disable).
                        contextMenuService.hideContextMenu();
                        contextMenuService.disable();
                        setTimeout(() => contextMenuService.enable(), 0);

                        // Keep the browser's own menu from opening in its place.
                        const suppressBrowserMenu = (event: MouseEvent) => event.preventDefault();
                        window.addEventListener('contextmenu', suppressBrowserMenu, { capture: true, once: true });
                        setTimeout(() => window.removeEventListener('contextmenu', suppressBrowserMenu, true), 500);
                    });
                } catch (err) {
                    console.error('Failed to set up header right-click handling:', err);
                }

                if (initialTableId) {
                    const activateInitialSheet = () => {
                        try {
                            const workbook = univerAPI.getActiveWorkbook();
                            if (workbook) {
                                const sheet = workbook.getSheetBySheetId(initialTableId);
                                if (sheet) {
                                    workbook.setActiveSheet(initialTableId);
                                }
                            }
                        } catch (err) {
                            console.error('Error activating sheet:', err);
                        }
                    };

                    activateInitialSheet();
                    if (typeof window !== 'undefined') {
                        initialSheetActivationFrameId = window.requestAnimationFrame(activateInitialSheet);
                    }
                }

                setStatus('Setting up auto-save...');
                setupAutoSave(univerRef.current!, data, permissionBootstrap.canManage);
                syncBackgroundHydrationProgress(data, initialTableId);

                if (restoredSheetCacheRef.current && freshSheetDataPromiseRef.current) {
                    const refreshPromise = freshSheetDataPromiseRef.current;
                    freshSheetDataPromiseRef.current = null;

                    void refreshPromise.then(async (freshData) => {
                        if (
                            !isMounted
                            || !freshData
                            || data.projectId !== projectId
                            || freshData.projectId !== projectId
                            || activeProjectIdRef.current !== projectId
                        ) {
                            return;
                        }

                        const refreshedInPlace = await applyFreshSheetDataInPlace(
                            univerAPI,
                            data,
                            freshData
                        );

                        if (!isMounted || activeProjectIdRef.current !== projectId) {
                            return;
                        }

                        if (!refreshedInPlace) {
                            // Structural changes need a clean workbook instance. The fresh
                            // payload is cached first, so the next paint still restores instantly.
                            await writeCachedWorkbook(projectId, freshData);
                            window.location.reload();
                            return;
                        }

                        await hydrateRemainingRowsInBackground(
                            univerAPI,
                            data,
                            currentTableIdRef.current
                        );
                    }).catch((refreshError) => {
                        console.error('Error applying refreshed sheet data:', refreshError);
                    });
                }

                // Hydrate visible-table attachment hyperlinks after the first paint.
                // skipHyperlinkSaveRef prevents the save handler from persisting the
                // rendered rich-text hyperlink back to the DB.
                if (initialTable && typeof window !== 'undefined') {
                    attachmentHydrationTimeoutId = window.setTimeout(() => {
                        if (!isMounted) {
                            return;
                        }

                        try {
                            queueAttachmentLinkHydration(univerAPI, initialTable, initialTable.rows, { priority: true });
                        } catch (err) {
                            console.error('Error applying attachment hyperlinks:', err);
                        }
                    }, 200);
                }

                if (isMounted) {
                    setStatus('Ready!');
                    setIsLoading(false);
                }
            } catch (err) {
                // Suppress errors if component was unmounted (expected during navigation)
                if (!isMounted) {
                    return;
                }
                console.error('Initialization error:', err);
                setError(err instanceof Error ? err.message : 'Failed to initialize');
                setIsLoading(false);
            }
        };

        void initializeSheet();
        return () => {
            isMounted = false;
            if (dimensionCheckInterval) {
                clearInterval(dimensionCheckInterval);
            }
            if (timeoutId) {
                clearTimeout(timeoutId);
            }
            if (initialSheetActivationFrameId !== null && typeof window !== 'undefined') {
                window.cancelAnimationFrame(initialSheetActivationFrameId);
            }
            if (attachmentHydrationTimeoutId !== null) {
                clearTimeout(attachmentHydrationTimeoutId);
            }
            clearBackgroundProgressHideTimeout();
            backgroundLoadAbortRef.current?.abort();
            backgroundLoadAbortRef.current = null;
            zeroBasedRowHeaderCounts.clear();
            clearAttachmentHydrationQueue();
            fullTableClearOverrideRef.current = null;
            keyboardSelectAllDeleteIntentRef.current = null;
            clearingTableIds.clear();
            if (headerPointerSubRef.current) {
                try { headerPointerSubRef.current.unsubscribe(); } catch (e) { /* ignore cleanup errors */ }
                headerPointerSubRef.current = null;
            }
            if (univerRef.current) {
                try { univerRef.current.univerAPI?.dispose(); } catch (e) { /* ignore cleanup errors */ }
                univerRef.current = null;
            }
        };
    }, [
        projectId,
        loadSheetData,
        fetchFreshSheetData,
        setupAutoSave,
        resolveInitialTableId,
        clearAttachmentHydrationQueue,
        clearBackgroundProgressHideTimeout,
        applyFreshSheetDataInPlace,
        applyZeroBasedRowHeaders,
        hydrateRemainingRowsInBackground,
        queueAttachmentLinkHydration,
        syncBackgroundHydrationProgress,
    ]);

    useEffect(() => {
        const univerAPI = univerRef.current?.univerAPI;
        const sheetData = sheetDataRef.current;

        if (
            !univerAPI
            || !sheetData
            || sheetData.projectId !== projectId
            || activeProjectIdRef.current !== projectId
            || !currentTableId
            || isLoading
        ) {
            return;
        }

        const activeWorkbook = univerAPI.getActiveWorkbook?.();
        const activeSheet = activeWorkbook?.getSheetBySheetId(currentTableId)
            ?? activeWorkbook?.getActiveSheet?.();
        let rowHeaderRetryFrameId: number | null = null;
        let rowHeaderRetryCount = 0;
        const applyRowHeadersWhenReady = () => {
            if (applyZeroBasedRowHeaders(activeSheet) || rowHeaderRetryCount >= 10) {
                return;
            }

            rowHeaderRetryCount += 1;
            rowHeaderRetryFrameId = window.requestAnimationFrame(applyRowHeadersWhenReady);
        };

        applyRowHeadersWhenReady();
        void hydrateRemainingRowsInBackground(univerAPI, sheetData, currentTableId);

        return () => {
            if (rowHeaderRetryFrameId !== null) {
                window.cancelAnimationFrame(rowHeaderRetryFrameId);
            }
        };
    }, [applyZeroBasedRowHeaders, currentTableId, hydrateRemainingRowsInBackground, isLoading, projectId]);

    useEffect(() => {
        if (isLoading) {
            return;
        }

        syncBackgroundHydrationProgress(sheetDataRef.current, currentTableId);
    }, [currentTableId, isLoading, syncBackgroundHydrationProgress]);

    useEffect(() => {
        const container = containerRef.current;
        const doc = container?.ownerDocument;

        if (!container || !doc) {
            return;
        }

        const isEventInsideSheet = (target: EventTarget | null): boolean => {
            if (target instanceof Node && container.contains(target)) {
                return true;
            }

            const activeElement = doc.activeElement;
            return activeElement instanceof Node && container.contains(activeElement);
        };

        const isEditableTarget = (target: EventTarget | null): boolean => {
            if (!(target instanceof HTMLElement)) {
                return false;
            }

            const tagName = target.tagName;
            return target.isContentEditable || tagName === 'INPUT' || tagName === 'TEXTAREA';
        };

        const clearExpiredKeyboardIntent = (): void => {
            const intent = keyboardSelectAllDeleteIntentRef.current;
            if (intent && intent.expiresAt <= Date.now()) {
                keyboardSelectAllDeleteIntentRef.current = null;
            }
        };

        const handleKeyDown = (event: KeyboardEvent): void => {
            if (!isEventInsideSheet(event.target)) {
                return;
            }

            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && !isEditableTarget(event.target)) {
                keyboardSelectAllDeleteIntentRef.current = {
                    expiresAt: Date.now() + KEYBOARD_SELECT_ALL_DELETE_WINDOW_MS,
                };
                return;
            }

            clearExpiredKeyboardIntent();

            const isDeleteKey = event.key === 'Delete' || event.key === 'Backspace';
            if (!isDeleteKey || !keyboardSelectAllDeleteIntentRef.current || isEditableTarget(event.target)) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            keyboardSelectAllDeleteIntentRef.current = null;

            const runFullTableClear = fullTableClearOverrideRef.current;
            if (runFullTableClear) {
                void runFullTableClear();
            }
        };

        doc.addEventListener('keydown', handleKeyDown, true);

        return () => {
            doc.removeEventListener('keydown', handleKeyDown, true);
        };
    }, [isLoading]);

    if (error) {
        return <ErrorDisplay error={error} onRetry={() => window.location.reload()} />;
    }

    const totalPendingSaveCount = pendingCellEditCount + pendingBulkClearCount + pendingPasteWriteCount + pendingStyleWriteCount;
    const isBulkClearPending = pendingBulkClearCount > 0;
    const activeBulkWriteProgress = bulkWriteProgress && bulkWriteProgress.totalRows > 0
        ? bulkWriteProgress
        : null;
    const isBulkWritePending = activeBulkWriteProgress !== null;
    const bulkWriteProgressPercent = activeBulkWriteProgress
        ? Math.max(0, Math.min(100, (activeBulkWriteProgress.processedRows / activeBulkWriteProgress.totalRows) * 100))
        : 0;
    const genericPendingRequestCount = pendingCellEditCount + pendingBulkClearCount + pendingStyleWriteCount;
    const shouldRenderPendingIndicator = showPendingCellEditIndicator && (totalPendingSaveCount > 0 || isBulkWritePending) && !isLoading;

    return (
        <div className="relative w-full h-full overflow-hidden">
            {/* Univer Container - Always rendered with full dimensions */}
            <div
                ref={containerRef}
                className="absolute inset-0 h-full w-full transition-opacity ease-out"
                style={{
                    opacity: isLoading ? 0 : 1,
                    transitionDuration: `${SHEET_REVEAL_DURATION_MS}ms`,
                    transitionTimingFunction: SHEET_REVEAL_EASING,
                    // Ensure container is in the layout flow even when invisible
                    visibility: 'visible',
                    pointerEvents: isLoading ? 'none' : 'auto',
                    willChange: 'opacity',
                }}
            />

            {/* Loading Skeleton Overlay - Smooth dissolve out */}
            {renderSkeleton && (
                <div
                    className={`absolute inset-0 z-40 transition-opacity ease-out ${isLoading ? 'opacity-100' : 'opacity-0'}`}
                    style={{
                        pointerEvents: isLoading ? 'auto' : 'none',
                        transitionDuration: `${SKELETON_FADE_DURATION_MS}ms`,
                        transitionTimingFunction: SHEET_REVEAL_EASING,
                    }}
                >
                    <TableSkeleton />
                </div>
            )}

            {error && <ErrorOverlay error={error} onRetry={loadSheetData} />}

            {backgroundHydrationProgress.visible && !isLoading && (
                <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
                    <SheetLoadProgress
                        progress={backgroundHydrationProgress.progress}
                    />
                </div>
            )}

            {shouldRenderPendingIndicator && (
                <div key={pendingCellEditIndicatorCycle} className="pointer-events-none absolute right-4 top-4 z-30">
                    <div className="min-w-[220px] rounded-xl border border-amber-200 bg-card/95 px-4 py-3 shadow-lg shadow-amber-100/60 backdrop-blur-sm">
                        <div className="flex items-center gap-3">
                            <div className="h-4 w-4 animate-spin rounded-full border-2 border-amber-500 border-t-transparent" />
                            <div className="min-w-0">
                                <div className="text-sm font-semibold text-gray-900">
                                    Writing in progress
                                </div>
                                {isBulkWritePending ? (
                                    <div className="space-y-1.5 pt-1">
                                        <div className="text-xs text-gray-600">
                                            {formatProgressCount(activeBulkWriteProgress.processedRows)} of {formatProgressCount(activeBulkWriteProgress.totalRows)} rows
                                        </div>
                                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-amber-100">
                                            <div
                                                className="h-full rounded-full bg-amber-500 transition-[width] duration-200 ease-out"
                                                style={{ width: `${bulkWriteProgressPercent}%` }}
                                            />
                                        </div>
                                    </div>
                                ) : (
                                    <div className="text-xs text-gray-600">
                                        {isBulkClearPending
                                            ? 'Resetting saved sheet rows...'
                                            : 'Writing in progress...'}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {imagePreview && (
                <ImageViewModal
                    open={true}
                    onOpenChange={(open) => {
                        if (!open) setImagePreview(null);
                    }}
                    imageUrl={imagePreview.url}
                    alt={imagePreview.alt}
                />
            )}
        </div>
    );
};

export default UniverSheet;
