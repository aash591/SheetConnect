import { getDrizzleDB } from '@/lib/drizzle/db';
import { sheetCells, tableRows } from '@/lib/drizzle/schema';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
    runWorkflowTriggersForFieldChanged,
    runWorkflowTriggersForRowCreated,
    cancelTasksForClearedFields,
    cancelTasksForSubmittedWorkflows,
    determineWorkflowSubmissionStatus,
    syncTaskDueDatesForChangedFields,
} from '@/lib/services/workflow-trigger-service';
import { touchTable } from '@/lib/services/table-version-service';
import {
    buildSheetRowShell,
    FALLBACK_SHEET_ROW_INDEX,
    getTableColumnMappings,
    getHydratedTableRowById,
    hydrateRowsAcrossTablesFromSparseCells,
    lockTableRowPositions,
    syncSheetCellsForRowData,
    syncSheetCellsForRowsData,
    syncSheetCellsForRowsPartialData,
    syncTableRowProjectionFields,
    syncTableRowProjectionFieldsInBulk,
} from '@/lib/services/sheet-row-storage';

const SAVE_DATA_AS_RAW_ENV = 'SAVE_DATA_AS_RAW';
const WORKFLOW_EFFECT_QUEUE_CONCURRENCY = 1;

type QueuedWorkflowEffectJob =
    | {
        type: 'update';
        params: {
            tableId: string;
            rowId: string;
            beforeData: Record<string, unknown>;
            afterData: Record<string, unknown>;
            userId?: string;
        };
    }
    | {
        type: 'create';
        params: {
            tableId: string;
            rowId: string;
            rowData: Record<string, unknown>;
            userId?: string;
        };
    };

interface WorkflowEffectQueueState {
    queue: QueuedWorkflowEffectJob[];
    activeCount: number;
    scheduled: boolean;
}

declare global {
    var __sheetconnectWorkflowEffectQueueState: WorkflowEffectQueueState | undefined;
}

function getWorkflowEffectQueueState(): WorkflowEffectQueueState {
    if (!globalThis.__sheetconnectWorkflowEffectQueueState) {
        globalThis.__sheetconnectWorkflowEffectQueueState = {
            queue: [],
            activeCount: 0,
            scheduled: false,
        };
    }

    return globalThis.__sheetconnectWorkflowEffectQueueState;
}

function scheduleWorkflowEffectQueuePump(): void {
    const state = getWorkflowEffectQueueState();
    if (state.scheduled) {
        return;
    }

    state.scheduled = true;

    setTimeout(() => {
        state.scheduled = false;
        void pumpWorkflowEffectQueue();
    }, 0);
}

function shouldSaveRawRowData(): boolean {
    const rawValue = process.env[SAVE_DATA_AS_RAW_ENV];
    if (typeof rawValue !== 'string' || rawValue.trim() === '') {
        return true;
    }

    return rawValue.trim().toLowerCase() !== 'false';
}

function sanitizeCellDataForStorage(cellData: unknown): unknown {
    if (cellData === null || cellData === undefined) return cellData;
    if (Array.isArray(cellData)) {
        return cellData.map((item) => sanitizeCellDataForStorage(item));
    }

    if (typeof cellData !== 'object') {
        return cellData;
    }

    const record = cellData as Record<string, unknown>;
    return Object.fromEntries(
        Object.entries(record).map(([key, value]) => [key, sanitizeCellDataForStorage(value)])
    );
}

function normalizeRowDataForStorage(data: Record<string, unknown>): Record<string, unknown> {
    if (shouldSaveRawRowData()) {
        return data;
    }

    const normalized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data)) {
        normalized[key] = key.startsWith('_') ? value : sanitizeCellDataForStorage(value);
    }

    return normalized;
}

export function extractCellValue(cellData: unknown): unknown {
    if (cellData === null || cellData === undefined) return null;
    if (typeof cellData !== 'object') return cellData;

    const obj = cellData as Record<string, unknown>;

    if (obj.a && typeof obj.a === 'object') {
        const a = obj.a as Record<string, unknown>;
        return a.v !== undefined ? a.v : null;
    }

    if ('v' in obj) return obj.v;

    const styleOnlyKeys = new Set(['s', 'p', 'f', 't', 'si', 'ref', 'xf', 'custom']);
    const hasOnlyStyleKeys = Object.keys(obj).every(k => styleOnlyKeys.has(k));
    if (hasOnlyStyleKeys) return null;

    return cellData;
}

function isRealValueChange(oldCellData: unknown, newCellData: unknown): boolean {
    const oldValue = extractCellValue(oldCellData);
    const newValue = extractCellValue(newCellData);
    const fastDecision = getFastChangeDecision(oldValue, newValue);

    if (fastDecision !== null) {
        return fastDecision;
    }

    return JSON.stringify(oldValue) !== JSON.stringify(newValue);
}

function getFastChangeDecision(oldValue: unknown, newValue: unknown): boolean | null {
    if (Object.is(oldValue, newValue)) {
        return false;
    }

    if ((oldValue === null || oldValue === undefined) && (newValue === null || newValue === undefined)) {
        return false;
    }

    if (oldValue === null || oldValue === undefined || newValue === null || newValue === undefined) {
        return true;
    }

    const oldType = typeof oldValue;
    const newType = typeof newValue;

    if (oldType !== newType) {
        return true;
    }

    if (oldType !== 'object') {
        return !Object.is(oldValue, newValue);
    }

    if (Array.isArray(oldValue) !== Array.isArray(newValue)) {
        return true;
    }

    return null;
}

function normalizeCellDataForChangeDetection(cellData: unknown): unknown {
    if (Array.isArray(cellData)) {
        return cellData.map((item) => normalizeCellDataForChangeDetection(item));
    }

    if (!cellData || typeof cellData !== 'object') {
        return cellData;
    }

    const record = cellData as Record<string, unknown>;
    const normalized: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
        if (key === 't') continue;

        const value = normalizeCellDataForChangeDetection(record[key]);
        if (value !== undefined) {
            normalized[key] = value;
        }
    }

    return normalized;
}

function hasMeaningfulCellChange(oldCellData: unknown, newCellData: unknown): boolean {
    const fastDecision = getFastChangeDecision(oldCellData, newCellData);

    if (fastDecision !== null) {
        return fastDecision;
    }

    return JSON.stringify(normalizeCellDataForChangeDetection(oldCellData))
        !== JSON.stringify(normalizeCellDataForChangeDetection(newCellData));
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

    if (typeof value === 'object') {
        return Object.keys(value as Record<string, unknown>).length > 0;
    }

    return true;
}

function shouldCollapseIncomingCellUpdateToNull(incoming: Record<string, unknown>): boolean {
    const candidate = incoming.a && typeof incoming.a === 'object'
        ? incoming.a as Record<string, unknown>
        : incoming;

    if (!('v' in candidate)) {
        return false;
    }

    if (candidate.v !== null && candidate.v !== undefined && candidate.v !== '') {
        return false;
    }

    return !['p', 'f', 'si', 'ref', 'xf'].some((key) => (
        key in candidate && hasMeaningfulCellPayloadValue(candidate[key])
    ));
}

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
    const result = { ...target };
    for (const key in source) {
        if (
            source[key] &&
            typeof source[key] === 'object' &&
            !Array.isArray(source[key]) &&
            target[key] &&
            typeof target[key] === 'object' &&
            !Array.isArray(target[key])
        ) {
            result[key] = deepMerge(target[key] as Record<string, unknown>, source[key] as Record<string, unknown>);
        } else {
            result[key] = source[key];
        }
    }
    return result;
}

function mergeCellData(existing: unknown, incoming: unknown): unknown {
    if (incoming === null) return null;
    if (incoming === undefined) return existing;

    let existingObj: Record<string, unknown> = {};
    if (existing !== null && existing !== undefined) {
        if (typeof existing === 'object') {
            existingObj = existing as Record<string, unknown>;
        } else {
            existingObj = { v: existing };
        }
    }

    let incomingObj: Record<string, unknown> = {};
    if (typeof incoming === 'object') {
        incomingObj = incoming as Record<string, unknown>;
    } else {
        incomingObj = { v: incoming };
    }

    if (shouldCollapseIncomingCellUpdateToNull(incomingObj)) {
        return null;
    }

    if (existingObj.a && incomingObj.a && typeof existingObj.a === 'object' && typeof incomingObj.a === 'object') {
        const existingA = existingObj.a as Record<string, unknown>;
        const incomingA = incomingObj.a as Record<string, unknown>;
        const shouldDropNestedType = ('v' in incomingA) && !('t' in incomingA);

        const mergedA = {
            ...existingA,
            ...incomingA,
            ...(shouldDropNestedType ? { t: undefined } : {}),
            v: 'v' in incomingA ? incomingA.v : existingA.v,
            s: ('s' in incomingA)
                ? (existingA.s && incomingA.s && typeof existingA.s === 'object' && typeof incomingA.s === 'object'
                    ? deepMerge(existingA.s as Record<string, unknown>, incomingA.s as Record<string, unknown>)
                    : incomingA.s)
                : existingA.s,
            f: 'f' in incomingA ? incomingA.f : existingA.f,
            p: 'p' in incomingA ? incomingA.p : existingA.p,
            si: 'si' in incomingA ? incomingA.si : existingA.si,
            ref: 'ref' in incomingA ? incomingA.ref : existingA.ref,
            xf: 'xf' in incomingA ? incomingA.xf : existingA.xf,
        };

        return {
            ...existingObj,
            ...incomingObj,
            a: mergedA
        };
    }

    const shouldDropType = ('v' in incomingObj) && !('t' in incomingObj);

    return {
        ...existingObj,
        ...incomingObj,
        ...(shouldDropType ? { t: undefined } : {}),
        v: 'v' in incomingObj ? incomingObj.v : existingObj.v,
        s: ('s' in incomingObj)
            ? (existingObj.s && incomingObj.s && typeof existingObj.s === 'object' && typeof incomingObj.s === 'object'
                ? deepMerge(existingObj.s as Record<string, unknown>, incomingObj.s as Record<string, unknown>)
                : incomingObj.s)
            : existingObj.s,
        f: 'f' in incomingObj ? incomingObj.f : existingObj.f,
        p: 'p' in incomingObj ? incomingObj.p : existingObj.p,
        si: 'si' in incomingObj ? incomingObj.si : existingObj.si,
        ref: 'ref' in incomingObj ? incomingObj.ref : existingObj.ref,
        xf: 'xf' in incomingObj ? incomingObj.xf : existingObj.xf,
    };
}

async function getRowById(
    rowId: string,
    db = getDrizzleDB()
) {
    return getHydratedTableRowById(rowId, db);
}

interface DeferredPasteWorkflowWrite {
    tableId: string;
    rowId: string;
    beforeData: Record<string, unknown>;
    afterData: Record<string, unknown>;
    wasCreated: boolean;
}

interface DeferredPasteWorkflowSession {
    expiresAt: number;
    rows: Map<string, DeferredPasteWorkflowWrite>;
}

interface RowWorkflowDiffSummary {
    valueChanges: { columnName: string; oldValue: unknown; newValue: unknown }[];
    clearedColumns: string[];
    hasChartRelevantChange: boolean;
    hadRealDataBefore: boolean;
    hasRealDataNow: boolean;
}

interface BulkPasteRowUpdateInput {
    rowId: string;
    updates: Record<string, unknown>;
}

interface BulkPasteNewRowInput {
    rowIndex: number;
    data: Record<string, unknown>;
}

const DEFERRED_PASTE_WORKFLOW_SESSION_TTL_MS = 10 * 60 * 1000;

declare global {
    var __sheetconnectDeferredPasteWorkflowSessions: Map<string, DeferredPasteWorkflowSession> | undefined;
}

function getDeferredPasteWorkflowSessionStore(): Map<string, DeferredPasteWorkflowSession> {
    if (!globalThis.__sheetconnectDeferredPasteWorkflowSessions) {
        globalThis.__sheetconnectDeferredPasteWorkflowSessions = new Map<string, DeferredPasteWorkflowSession>();
    }

    return globalThis.__sheetconnectDeferredPasteWorkflowSessions;
}

function cleanupExpiredDeferredPasteWorkflowSessions(): void {
    const now = Date.now();
    const sessions = getDeferredPasteWorkflowSessionStore();

    Array.from(sessions.entries()).forEach(([sessionId, session]) => {
        if (session.expiresAt <= now) {
            sessions.delete(sessionId);
        }
    });
}

function cloneRowData(data: Record<string, unknown>): Record<string, unknown> {
    try {
        return structuredClone(data);
    } catch {
        try {
            return JSON.parse(JSON.stringify(data));
        } catch {
            return { ...data };
        }
    }
}

function hasRealRowData(data: Record<string, unknown>): boolean {
    return Object.entries(data).some(([key, val]) => {
        if (key.startsWith('_')) return false;
        const cellValue = extractCellValue(val);
        return cellValue !== null && cellValue !== undefined && cellValue !== '';
    });
}

function buildHasRealValueSheetCellSql() {
    return sql`(
        ${sheetCells.numberValue} IS NOT NULL
        OR ${sheetCells.dateValue} IS NOT NULL
        OR ${sheetCells.boolValue} IS NOT NULL
        OR NULLIF(BTRIM(COALESCE(${sheetCells.textValue}, '')), '') IS NOT NULL
    )`;
}

function summarizeRowWorkflowDiff(
    beforeData: Record<string, unknown>,
    afterData: Record<string, unknown>
): RowWorkflowDiffSummary {
    const valueChanges: { columnName: string; oldValue: unknown; newValue: unknown }[] = [];
    const clearedColumns: string[] = [];
    let hasChartRelevantChange = false;

    const keys = new Set<string>([
        ...Object.keys(beforeData),
        ...Object.keys(afterData),
    ]);

    for (const columnName of Array.from(keys)) {
        const previousCellData = beforeData[columnName];
        const nextCellData = afterData[columnName];

        if (!hasMeaningfulCellChange(previousCellData, nextCellData)) {
            continue;
        }

        if (!columnName.startsWith('_')) {
            hasChartRelevantChange = true;
        }

        if (!isRealValueChange(previousCellData, nextCellData)) {
            continue;
        }

        const newCellValue = extractCellValue(nextCellData);
        const oldCellValue = extractCellValue(previousCellData);

        if (newCellValue !== null && newCellValue !== undefined && newCellValue !== '') {
            valueChanges.push({
                columnName,
                oldValue: previousCellData,
                newValue: nextCellData,
            });
        } else if (oldCellValue !== null && oldCellValue !== undefined && oldCellValue !== '') {
            clearedColumns.push(columnName);
        }
    }

    return {
        valueChanges,
        clearedColumns,
        hasChartRelevantChange,
        hadRealDataBefore: hasRealRowData(beforeData),
        hasRealDataNow: hasRealRowData(afterData),
    };
}

function deferWorkflowEffectsForPaste(params: {
    pasteSessionId: string;
    tableId: string;
    rowId: string;
    beforeData: Record<string, unknown>;
    afterData: Record<string, unknown>;
    wasCreated: boolean;
}): void {
    cleanupExpiredDeferredPasteWorkflowSessions();

    const { pasteSessionId, tableId, rowId, beforeData, afterData, wasCreated } = params;
    const sessions = getDeferredPasteWorkflowSessionStore();
    const existingSession = sessions.get(pasteSessionId);
    const session = existingSession ?? {
        expiresAt: Date.now() + DEFERRED_PASTE_WORKFLOW_SESSION_TTL_MS,
        rows: new Map<string, DeferredPasteWorkflowWrite>(),
    };

    const existingRow = session.rows.get(rowId);
    if (existingRow) {
        existingRow.afterData = cloneRowData(afterData);
        existingRow.wasCreated = existingRow.wasCreated || wasCreated;
    } else {
        session.rows.set(rowId, {
            tableId,
            rowId,
            beforeData: cloneRowData(beforeData),
            afterData: cloneRowData(afterData),
            wasCreated,
        });
    }

    session.expiresAt = Date.now() + DEFERRED_PASTE_WORKFLOW_SESSION_TTL_MS;
    sessions.set(pasteSessionId, session);
}

async function handlePostPersistedRowUpdateEffects(params: {
    tableId: string;
    rowId: string;
    beforeData: Record<string, unknown>;
    afterData: Record<string, unknown>;
    userId?: string;
}): Promise<void> {
    const { tableId, rowId, beforeData, afterData, userId } = params;
    const {
        valueChanges,
        clearedColumns,
        hasChartRelevantChange,
        hadRealDataBefore,
        hasRealDataNow,
    } = summarizeRowWorkflowDiff(beforeData, afterData);

    let workingData = cloneRowData(afterData);
    let submittedWorkflowIdsAfterSheetEdit: string[] = [];

    if (userId && (valueChanges.length > 0 || clearedColumns.length > 0)) {
        try {
            const isFirstDataEntry = !hadRealDataBefore && hasRealDataNow;
            const { submittedWorkflowIds } = await determineWorkflowSubmissionStatus({
                tableId,
                rowData: workingData,
            });
            submittedWorkflowIdsAfterSheetEdit = submittedWorkflowIds;

            const currentSubmittedIds = Array.isArray(beforeData._submittedWorkflowIds)
                ? (beforeData._submittedWorkflowIds as unknown[]).map((id) => String(id))
                : [];

            const newlySubmitted = submittedWorkflowIds.filter((id) => !currentSubmittedIds.includes(id));
            const removedSubmissions = currentSubmittedIds.filter((id) => !submittedWorkflowIds.includes(id));

            let metadataChanged = false;

            if (newlySubmitted.length > 0 || removedSubmissions.length > 0) {
                const submittedAt = newlySubmitted.length > 0
                    ? new Date().toISOString()
                    : undefined;
                const updatedIds = currentSubmittedIds
                    .filter((id) => !removedSubmissions.includes(id))
                    .concat(newlySubmitted);

                if (updatedIds.length > 0) {
                    workingData._submittedWorkflowIds = updatedIds;
                    if (newlySubmitted.length > 0 && submittedAt) {
                        workingData._submittedBy = userId;
                        workingData._submittedAt = submittedAt;
                    }
                } else {
                    delete workingData._submittedWorkflowIds;
                    delete workingData._submittedBy;
                    delete workingData._submittedAt;
                }

                metadataChanged = true;
            }

            if (metadataChanged) {
                const db = getDrizzleDB();
                const persistedWorkingData = normalizeRowDataForStorage(workingData);
                await db.transaction(async (tx) => {
                    const hydratedRow = await getHydratedTableRowById(rowId, tx);

                    if (hydratedRow) {
                        const updatedAt = new Date();
                        await syncTableRowProjectionFields({
                            db: tx,
                            rowId,
                            rowData: persistedWorkingData,
                            createdAt: hydratedRow.createdAt,
                            updatedAt,
                        });
                    }

                    if (!hasChartRelevantChange) {
                        await touchTable(tableId, tx);
                    }
                });
            }

            if (newlySubmitted.length > 0) {
                await cancelTasksForSubmittedWorkflows({
                    rowId,
                    workflowIds: newlySubmitted,
                    resolvedVia: 'sheet',
                });
            }

            if (isFirstDataEntry) {
                await runWorkflowTriggersForRowCreated({
                    tableId,
                    rowId,
                    excludeWorkflowIds: [...submittedWorkflowIds],
                    includeNoneTriggers: true,
                });
            }
        } catch (err) {
            console.error('Auto-submission detection failed (cell save was not affected):', err);
        }
    }

    if (valueChanges.length > 0) {
        await runWorkflowTriggersForFieldChanged({
            tableId,
            rowId,
            changes: valueChanges,
            excludeWorkflowIds: userId ? submittedWorkflowIdsAfterSheetEdit : undefined,
        });

        // Re-date open tasks whose due date is driven by a column that just changed.
        // Runs after the triggers so tasks created by this same edit are included.
        await syncTaskDueDatesForChangedFields({
            tableId,
            rowId,
            changes: valueChanges,
        });
    }

    if (clearedColumns.length > 0) {
        await cancelTasksForClearedFields({
            tableId,
            rowId,
            clearedColumns,
        });
    }
}

async function handlePostPersistedRowCreateEffects(params: {
    tableId: string;
    rowId: string;
    rowData: Record<string, unknown>;
    userId?: string;
}): Promise<void> {
    const { tableId, rowId, rowData, userId } = params;

    if (!hasRealRowData(rowData)) {
        return;
    }

    const db = getDrizzleDB();
    const workingData = cloneRowData(rowData);

    if (userId && !workingData._submittedWorkflowIds) {
        try {
            const { submittedWorkflowIds } = await determineWorkflowSubmissionStatus({
                tableId,
                rowData: workingData,
            });

            if (submittedWorkflowIds.length > 0) {
                const submittedAt = new Date().toISOString();
                workingData._submittedWorkflowIds = submittedWorkflowIds;
                workingData._submittedBy = userId;
                workingData._submittedAt = submittedAt;

                const persistedWorkingData = normalizeRowDataForStorage(workingData);
                const hydratedRow = await getHydratedTableRowById(rowId, db);
                if (hydratedRow) {
                    const updatedAt = new Date();
                    await syncTableRowProjectionFields({
                        db,
                        rowId,
                        rowData: persistedWorkingData,
                        createdAt: hydratedRow.createdAt,
                        updatedAt,
                    });
                }
            }

            await runWorkflowTriggersForRowCreated({
                tableId,
                rowId,
                excludeWorkflowIds: submittedWorkflowIds,
                includeNoneTriggers: true,
            });
            return;
        } catch (err) {
            console.error('createRow auto-submission detection failed, falling back to normal triggers:', err);
        }
    }

    await runWorkflowTriggersForRowCreated({
        tableId,
        rowId,
    });
}

async function runQueuedWorkflowEffect(job: QueuedWorkflowEffectJob): Promise<void> {
    if (job.type === 'update') {
        await handlePostPersistedRowUpdateEffects(job.params);
        return;
    }

    await handlePostPersistedRowCreateEffects(job.params);
}

async function pumpWorkflowEffectQueue(): Promise<void> {
    const state = getWorkflowEffectQueueState();

    while (
        state.activeCount < WORKFLOW_EFFECT_QUEUE_CONCURRENCY
        && state.queue.length > 0
    ) {
        const nextJob = state.queue.shift();
        if (!nextJob) {
            return;
        }

        state.activeCount += 1;

        Promise.resolve()
            .then(async () => {
                await runQueuedWorkflowEffect(nextJob);
            })
            .catch((error) => {
                console.error('Queued workflow effect failed:', error);
            })
            .finally(() => {
                state.activeCount = Math.max(0, state.activeCount - 1);
                scheduleWorkflowEffectQueuePump();
            });
    }
}

function enqueueWorkflowEffect(job: QueuedWorkflowEffectJob): void {
    const state = getWorkflowEffectQueueState();
    state.queue.push(job);
    scheduleWorkflowEffectQueuePump();
}

function enqueueRowUpdateEffects(params: {
    tableId: string;
    rowId: string;
    beforeData: Record<string, unknown>;
    afterData: Record<string, unknown>;
    userId?: string;
}): void {
    enqueueWorkflowEffect({
        type: 'update',
        params: {
            tableId: params.tableId,
            rowId: params.rowId,
            beforeData: cloneRowData(params.beforeData),
            afterData: cloneRowData(params.afterData),
            userId: params.userId,
        },
    });
}

function enqueueRowCreateEffects(params: {
    tableId: string;
    rowId: string;
    rowData: Record<string, unknown>;
    userId?: string;
}): void {
    enqueueWorkflowEffect({
        type: 'create',
        params: {
            tableId: params.tableId,
            rowId: params.rowId,
            rowData: cloneRowData(params.rowData),
            userId: params.userId,
        },
    });
}

export async function flushDeferredPasteWorkflowEffects(params: {
    tableId: string;
    pasteSessionId: string;
    userId?: string;
}): Promise<{ processedRows: number }> {
    cleanupExpiredDeferredPasteWorkflowSessions();

    const { tableId, pasteSessionId, userId } = params;
    const sessions = getDeferredPasteWorkflowSessionStore();
    const session = sessions.get(pasteSessionId);

    if (!session) {
        return { processedRows: 0 };
    }

    sessions.delete(pasteSessionId);

    let processedRows = 0;
    for (const write of Array.from(session.rows.values())) {
        if (write.tableId !== tableId) {
            continue;
        }

        if (write.wasCreated) {
            enqueueRowCreateEffects({
                tableId: write.tableId,
                rowId: write.rowId,
                rowData: write.afterData,
                userId,
            });
        } else {
            enqueueRowUpdateEffects({
                tableId: write.tableId,
                rowId: write.rowId,
                beforeData: write.beforeData,
                afterData: write.afterData,
                userId,
            });
        }

        processedRows += 1;
    }

    return { processedRows };
}

export async function bulkWriteRows(params: {
    tableId: string;
    existingRows: BulkPasteRowUpdateInput[];
    newRows: BulkPasteNewRowInput[];
    userId?: string;
    pasteSessionId?: string;
    deferWorkflowActions?: boolean;
}): Promise<{
    updatedRowIds: string[];
    createdRows: Array<{ id: string; data: Record<string, unknown> }>;
}> {
    const {
        tableId,
        existingRows,
        newRows,
        userId,
        pasteSessionId,
        deferWorkflowActions,
    } = params;

    const existingRowsById = new Map<string, BulkPasteRowUpdateInput>();
    existingRows.forEach((row) => {
        if (!row.rowId || !row.updates || Object.keys(row.updates).length === 0) {
            return;
        }
        const existing = existingRowsById.get(row.rowId);
        existingRowsById.set(row.rowId, {
            rowId: row.rowId,
            updates: {
                ...(existing?.updates ?? {}),
                ...row.updates,
            },
        });
    });
    const normalizedExistingRows = Array.from(existingRowsById.values());

    const newRowsByIndex = new Map<number, BulkPasteNewRowInput>();
    newRows.forEach((row) => {
        if (!Number.isFinite(row.rowIndex) || row.rowIndex <= 0 || !row.data || Object.keys(row.data).length === 0) {
            return;
        }
        const existing = newRowsByIndex.get(row.rowIndex);
        newRowsByIndex.set(row.rowIndex, {
            rowIndex: row.rowIndex,
            data: {
                ...(existing?.data ?? {}),
                ...row.data,
            },
        });
    });
    const normalizedNewRows = Array.from(newRowsByIndex.values());

    if (normalizedExistingRows.length === 0 && normalizedNewRows.length === 0) {
        return {
            updatedRowIds: [],
            createdRows: [],
        };
    }

    const db = getDrizzleDB();
    const rowIds = normalizedExistingRows.map((row) => row.rowId);
    const existingDbRows = rowIds.length > 0
        ? await db
            .select({
                id: tableRows.id,
                tableId: tableRows.tableId,
                sortKey: tableRows.sortKey,
                submittedWorkflowIds: tableRows.submittedWorkflowIds,
                submittedAtLatest: tableRows.submittedAtLatest,
                submittedByLatest: tableRows.submittedByLatest,
                createdAt: tableRows.createdAt,
                updatedAt: tableRows.updatedAt,
                createdBy: tableRows.createdBy,
                assignedTo: tableRows.assignedTo,
            })
            .from(tableRows)
            .where(and(
                eq(tableRows.tableId, tableId),
                inArray(tableRows.id, rowIds),
            ))
        : [];
    if (existingDbRows.length !== rowIds.length) {
        throw new Error('One or more rows do not belong to the target table');
    }
    const hydratedExistingRows = rowIds.length > 0
        ? await hydrateRowsAcrossTablesFromSparseCells({
            db,
            rows: existingDbRows.map((row) => ({
                tableId: row.tableId,
                ...buildSheetRowShell({
                    id: row.id,
                    sortKey: row.sortKey,
                    submittedWorkflowIds: row.submittedWorkflowIds,
                    submittedAtLatest: row.submittedAtLatest,
                    submittedByLatest: row.submittedByLatest,
                }),
            })),
        })
        : new Map<string, Record<string, unknown>>();
    const existingRowMap = new Map(existingDbRows.map((row) => [
        row.id,
        {
            ...row,
            data: hydratedExistingRows.get(row.id) ?? {},
        },
    ]));

    const preparedUpdates: Array<{
        rowId: string;
        beforeData: Record<string, unknown>;
        afterData: Record<string, unknown>;
        changedCells: Record<string, unknown>;
        hasChartRelevantChange: boolean;
    }> = [];
    let shouldTouchTable = normalizedNewRows.length > 0;

    normalizedExistingRows.forEach(({ rowId, updates }) => {
        const existingRow = existingRowMap.get(rowId);
        if (!existingRow) {
            return;
        }

        const currentData = (existingRow.data as Record<string, unknown>) || {};
        const newData: Record<string, unknown> = { ...currentData };
        const changedCells: Record<string, unknown> = {};
        let hasPersistedChange = false;
        let hasChartRelevantChange = false;

        Object.entries(updates).forEach(([columnName, value]) => {
            const existingCellData = currentData[columnName];
            const mergedValue = normalizeRowDataForStorage({
                [columnName]: mergeCellData(existingCellData, value),
            })[columnName];

            if (hasMeaningfulCellChange(existingCellData, mergedValue)) {
                hasPersistedChange = true;
                newData[columnName] = mergedValue;
                changedCells[columnName] = mergedValue;

                if (!columnName.startsWith('_')) {
                    hasChartRelevantChange = true;
                }
            } else {
                newData[columnName] = existingCellData;
            }
        });

        if (!hasPersistedChange) {
            return;
        }

        preparedUpdates.push({
            rowId,
            beforeData: currentData,
            afterData: newData,
            changedCells,
            hasChartRelevantChange,
        });

        if (hasChartRelevantChange) {
            shouldTouchTable = true;
        }
    });

    const rowsToInsert = normalizedNewRows.map(({ rowIndex, data }) => {
        const fullData = normalizeRowDataForStorage({
            ...data,
            _rowIndex: rowIndex,
        });

        return {
            tableId,
            sortKey: rowIndex,
            fullData,
        };
    });

    const { createdRows, updatedRowIds } = await db.transaction(async (tx) => {
        const nextUpdatedRowIds: string[] = [];
        const batchUpdatedAt = new Date();

        if (preparedUpdates.length > 0) {
            await tx
                .update(tableRows)
                .set({
                    updatedAt: batchUpdatedAt,
                })
                .where(inArray(tableRows.id, preparedUpdates.map((update) => update.rowId)));

            nextUpdatedRowIds.push(...preparedUpdates.map((update) => update.rowId));
        }

        const insertedRows = rowsToInsert.length > 0
            ? await tx
                .insert(tableRows)
                .values(rowsToInsert.map(({ tableId: targetTableId, sortKey }) => ({
                    tableId: targetTableId,
                    sortKey,
                })))
                .returning()
            : [];

        const createdRowsWithData = insertedRows.map((row, index) => ({
            ...row,
            data: rowsToInsert[index]?.fullData ?? {},
        }));
        const columns = (preparedUpdates.length > 0 || createdRowsWithData.length > 0)
            ? await getTableColumnMappings(tableId, tx)
            : [];

        if (preparedUpdates.length > 0) {
            await syncSheetCellsForRowsPartialData({
                db: tx,
                tableId,
                rows: preparedUpdates.map((update) => ({
                    rowId: update.rowId,
                    rowData: update.changedCells,
                })),
                columns,
            });
        }

        if (createdRowsWithData.length > 0) {
            await syncSheetCellsForRowsData({
                db: tx,
                tableId,
                rows: createdRowsWithData.map((row) => ({
                    rowId: row.id,
                    rowData: (row.data as Record<string, unknown>) || {},
                })),
                columns,
            });
        }

        const projectionRows = preparedUpdates
            .map((update) => {
                const existingRow = existingRowMap.get(update.rowId);
                if (!existingRow) {
                    return null;
                }

                return {
                    rowId: update.rowId,
                    rowData: update.afterData,
                    createdAt: existingRow.createdAt,
                    updatedAt: batchUpdatedAt,
                };
            })
            .filter((row): row is NonNullable<typeof row> => !!row)
            .concat(createdRowsWithData.map((row) => ({
                rowId: row.id,
                rowData: row.data as Record<string, unknown>,
                createdAt: row.createdAt,
                updatedAt: new Date(),
            })));

        if (projectionRows.length > 0) {
            await syncTableRowProjectionFieldsInBulk({
                db: tx,
                rows: projectionRows,
            });
        }

        if (shouldTouchTable || preparedUpdates.length > 0 || insertedRows.length > 0) {
            await touchTable(tableId, tx);
        }

        return {
            createdRows: createdRowsWithData,
            updatedRowIds: nextUpdatedRowIds,
        };
    });

    if (deferWorkflowActions && pasteSessionId) {
        preparedUpdates.forEach((update) => {
            deferWorkflowEffectsForPaste({
                pasteSessionId,
                tableId,
                rowId: update.rowId,
                beforeData: update.beforeData,
                afterData: update.afterData,
                wasCreated: false,
            });
        });

        createdRows.forEach((row) => {
            deferWorkflowEffectsForPaste({
                pasteSessionId,
                tableId,
                rowId: row.id,
                beforeData: {},
                afterData: (row.data as Record<string, unknown>) || {},
                wasCreated: true,
            });
        });
    } else {
        for (const update of preparedUpdates) {
            enqueueRowUpdateEffects({
                tableId,
                rowId: update.rowId,
                beforeData: update.beforeData,
                afterData: update.afterData,
                userId,
            });
        }

        for (const row of createdRows) {
            enqueueRowCreateEffects({
                tableId,
                rowId: row.id,
                rowData: (row.data as Record<string, unknown>) || {},
                userId,
            });
        }
    }

    return {
        updatedRowIds,
        createdRows: createdRows.map((row) => ({
            id: row.id,
            data: ((row.data as Record<string, unknown>) || {}),
        })),
    };
}

export async function updateRowCells(params: {
    tableId: string;
    rowId: string;
    updates: Record<string, unknown>;
    userId?: string;
    pasteSessionId?: string;
    deferWorkflowActions?: boolean;
}) {
    const {
        tableId,
        rowId,
        updates,
        userId,
        pasteSessionId,
        deferWorkflowActions,
    } = params;
    const db = getDrizzleDB();

    const existingRow = await getHydratedTableRowById(rowId, db);

    if (!existingRow || existingRow.tableId !== tableId) return null;

    const currentData = existingRow.data || {};
    const newData: Record<string, unknown> = { ...currentData };
    const changedCells: Record<string, unknown> = {};
    let hasPersistedChange = false;
    let hasChartRelevantChange = false;

    for (const [columnName, value] of Object.entries(updates)) {
        const existingCellData = currentData[columnName];
        const mergedValue = normalizeRowDataForStorage({
            [columnName]: mergeCellData(existingCellData, value),
        })[columnName];

        if (hasMeaningfulCellChange(existingCellData, mergedValue)) {
            hasPersistedChange = true;
            newData[columnName] = mergedValue;
            changedCells[columnName] = mergedValue;

            if (!columnName.startsWith('_')) {
                hasChartRelevantChange = true;
            }
        } else {
            newData[columnName] = existingCellData;
        }
    }

    if (!hasPersistedChange) {
        return existingRow;
    }

    const updatedRow = await db.transaction(async (tx) => {
        const updatedAt = new Date();
        const [persistedRow] = await tx
            .update(tableRows)
            .set({
                updatedAt,
            })
            .where(eq(tableRows.id, rowId))
            .returning();

        await syncSheetCellsForRowsPartialData({
            db: tx,
            tableId,
            rows: [{
                rowId,
                rowData: changedCells,
            }],
        });

        await syncTableRowProjectionFields({
            db: tx,
            rowId,
            rowData: newData,
            createdAt: existingRow.createdAt,
            updatedAt,
        });

        if (hasChartRelevantChange) {
            await touchTable(tableId, tx);
        }

        return persistedRow ?? null;
    });

    if (deferWorkflowActions && pasteSessionId) {
        deferWorkflowEffectsForPaste({
            pasteSessionId,
            tableId,
            rowId,
            beforeData: currentData,
            afterData: newData,
            wasCreated: false,
        });
    } else {
        enqueueRowUpdateEffects({
            tableId,
            rowId,
            beforeData: currentData,
            afterData: newData,
            userId,
        });
    }

    const finalRow = updatedRow?.id
        ? await getRowById(updatedRow.id, db)
        : null;

    return finalRow ?? {
        ...existingRow,
        data: newData,
        updatedAt: updatedRow?.updatedAt ?? existingRow.updatedAt,
    };
}

export async function createRowWithPlacement(params: {
    tableId: string;
    data: Record<string, unknown>;
    userId?: string;
    pasteSessionId?: string;
    deferWorkflowActions?: boolean;
}) {
    const {
        tableId,
        userId,
        pasteSessionId,
        deferWorkflowActions,
    } = params;
    const db = getDrizzleDB();
    const { finalData, resultRow } = await db.transaction(async (tx) => {
        let sanitizedData = normalizeRowDataForStorage(params.data || {});
        let nextResultRow: any;
        let isReusedRow = false;

        await lockTableRowPositions(tx, tableId);

        if (sanitizedData._rowIndex === undefined || sanitizedData._rowIndex === null) {
            const [clearedRow] = await tx
                .select({
                    id: tableRows.id,
                    sortKey: tableRows.sortKey,
                    createdAt: tableRows.createdAt,
                })
                .from(tableRows)
                .where(and(
                    eq(tableRows.tableId, tableId),
                    sql`NOT EXISTS (
                        SELECT 1
                        FROM ${sheetCells}
                        WHERE ${sheetCells.tableId} = ${tableRows.tableId}
                          AND ${sheetCells.rowId} = ${tableRows.id}
                          AND ${buildHasRealValueSheetCellSql()}
                    )`,
                ))
                .orderBy(tableRows.sortKey, tableRows.createdAt, tableRows.id)
                .limit(1);

            if (clearedRow) {
                const hydratedClearedRow = await getHydratedTableRowById(clearedRow.id, tx);
                const existingData = hydratedClearedRow?.data || {};
                const reusedRowIndex = typeof existingData._rowIndex === 'number'
                    ? existingData._rowIndex
                    : (typeof clearedRow.sortKey === 'number' && Number.isFinite(clearedRow.sortKey) && clearedRow.sortKey > 0
                        ? clearedRow.sortKey
                        : FALLBACK_SHEET_ROW_INDEX);
                const mergedData = normalizeRowDataForStorage({ ...existingData, ...sanitizedData });
                mergedData._rowIndex = reusedRowIndex;
                const updatedAt = new Date();

                const [updatedRow] = await tx
                    .update(tableRows)
                    .set({
                        sortKey: reusedRowIndex,
                        updatedAt,
                    })
                    .where(eq(tableRows.id, clearedRow.id))
                    .returning();

                await syncSheetCellsForRowData({
                    db: tx,
                    tableId,
                    rowId: clearedRow.id,
                    rowData: mergedData,
                });
                await syncTableRowProjectionFields({
                    db: tx,
                    rowId: clearedRow.id,
                    rowData: mergedData,
                    createdAt: hydratedClearedRow?.createdAt ?? clearedRow.createdAt,
                    updatedAt,
                });

                nextResultRow = {
                    ...updatedRow,
                    data: mergedData,
                };
                sanitizedData = mergedData;
                isReusedRow = true;
            } else {
                const [maxRow] = await tx
                    .select({
                        // PostgreSQL returns MAX(bigint) as a string through postgres-js.
                        maxSortKey: sql<string | number>`COALESCE(MAX(${tableRows.sortKey}), 0)`,
                    })
                    .from(tableRows)
                    .where(eq(tableRows.tableId, tableId));
                const maxRowIndex = Number(maxRow?.maxSortKey ?? 0);
                if (!Number.isSafeInteger(maxRowIndex) || maxRowIndex < 0) {
                    throw new Error(`Invalid maximum row position for table ${tableId}`);
                }
                sanitizedData = normalizeRowDataForStorage({ ...sanitizedData, _rowIndex: maxRowIndex + 1 });
            }
        }

        if (!isReusedRow) {
            const [newRow] = await tx
                .insert(tableRows)
                .values({
                    tableId,
                    sortKey: Number(sanitizedData._rowIndex),
                })
                .returning();
            const updatedAt = new Date();

            await syncSheetCellsForRowData({
                db: tx,
                tableId,
                rowId: newRow.id,
                rowData: sanitizedData,
            });
            await syncTableRowProjectionFields({
                db: tx,
                rowId: newRow.id,
                rowData: sanitizedData,
                createdAt: newRow.createdAt,
                updatedAt,
            });

            nextResultRow = {
                ...newRow,
                data: sanitizedData,
            };
        }

        await touchTable(tableId, tx);

        return {
            resultRow: nextResultRow,
            finalData: sanitizedData,
        };
    });

    if (deferWorkflowActions && pasteSessionId) {
        deferWorkflowEffectsForPaste({
            pasteSessionId,
            tableId,
            rowId: resultRow.id,
            beforeData: {},
            afterData: finalData,
            wasCreated: true,
        });
    } else {
        enqueueRowCreateEffects({
            tableId,
            rowId: resultRow.id,
            rowData: finalData,
            userId,
        });
    }

    const finalRow = resultRow?.id
        ? await getRowById(resultRow.id, db)
        : null;

    return finalRow ?? resultRow;
}
