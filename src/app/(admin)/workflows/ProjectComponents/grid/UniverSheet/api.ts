// API functions for UniverSheet

import type { SheetData, SheetColumn } from './types';
import { API_TIMEOUT } from './constants';
import { cleanDuplicateHeaderRows } from './utils';

export interface SheetWriteRequestOptions {
    pasteSessionId?: string;
    deferWorkflowActions?: boolean;
}

export interface LoadSheetDataOptions {
    initialRowLimit?: number;
    preferredTableId?: string | null;
    signal?: AbortSignal;
}

export interface BulkPasteRowUpdate {
    rowId: string;
    updates: Record<string, unknown>;
}

export interface BulkPasteNewRow {
    rowIndex: number;
    data: Record<string, unknown>;
}

export interface BulkPasteResult {
    updatedRowIds: string[];
    createdRows: Array<{
        id: string;
        data: Record<string, unknown>;
    }>;
}

export interface BulkPasteProgress {
    processedRows: number;
    totalRows: number;
    processedCells: number;
    totalCells: number;
    completedChunks: number;
    totalChunks: number;
}

export interface SheetRowPageResponse {
    data: Record<string, unknown>[];
    pagination: {
        limit: number;
        nextCursor: number | null;
        hasMore: boolean;
        loadedRows: number;
        totalRows: number;
        progress: number;
    };
}

const MAX_CONCURRENT_CELL_EDIT_REQUESTS = 8;
const MAX_CONCURRENT_LARGE_PASTE_REQUESTS = 2;
const pendingCellEditRequests: Array<() => void> = [];
let activeCellEditRequests = 0;
const cellEditQueueListeners = new Set<(pendingCount: number) => void>();
const MAX_CONCURRENT_ROW_CREATE_REQUESTS = 4;
const pendingRowCreateRequests: Array<() => void> = [];
let activeRowCreateRequests = 0;
const MAX_BULK_PASTE_ROWS_PER_REQUEST = 150;
const MAX_BULK_PASTE_CELLS_PER_REQUEST = 2500;
const MAX_LARGE_PASTE_ROWS_PER_REQUEST = 1000;
const MAX_LARGE_PASTE_CELLS_PER_REQUEST = 25000;
const pendingLargePasteRequests: Array<() => void> = [];
let activeLargePasteRequests = 0;

function getPendingCellEditRequestCount(): number {
    return activeCellEditRequests + pendingCellEditRequests.length;
}

function emitPendingCellEditRequestCount(): void {
    const pendingCount = getPendingCellEditRequestCount();
    cellEditQueueListeners.forEach((listener) => listener(pendingCount));
}

export function subscribeToPendingCellEditRequests(
    listener: (pendingCount: number) => void
): () => void {
    cellEditQueueListeners.add(listener);
    listener(getPendingCellEditRequestCount());

    return () => {
        cellEditQueueListeners.delete(listener);
    };
}

function pumpCellEditRequestQueue(): void {
    while (
        activeCellEditRequests < MAX_CONCURRENT_CELL_EDIT_REQUESTS
        && pendingCellEditRequests.length > 0
    ) {
        const nextRequest = pendingCellEditRequests.shift();
        if (!nextRequest) {
            return;
        }

        activeCellEditRequests += 1;
        emitPendingCellEditRequestCount();
        nextRequest();
    }
}

function enqueueCellEditRequest<T>(request: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        pendingCellEditRequests.push(() => {
            Promise.resolve()
                .then(request)
                .then(resolve)
                .catch(reject)
                .finally(() => {
                    activeCellEditRequests -= 1;
                    emitPendingCellEditRequestCount();
                    pumpCellEditRequestQueue();
                });
        });

        emitPendingCellEditRequestCount();
        pumpCellEditRequestQueue();
    });
}

function pumpLargePasteRequestQueue(): void {
    while (
        activeLargePasteRequests < MAX_CONCURRENT_LARGE_PASTE_REQUESTS
        && pendingLargePasteRequests.length > 0
    ) {
        const nextRequest = pendingLargePasteRequests.shift();
        if (!nextRequest) {
            return;
        }

        activeLargePasteRequests += 1;
        nextRequest();
    }
}

function enqueueLargePasteRequest<T>(request: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        pendingLargePasteRequests.push(() => {
            Promise.resolve()
                .then(request)
                .then(resolve)
                .catch(reject)
                .finally(() => {
                    activeLargePasteRequests -= 1;
                    pumpLargePasteRequestQueue();
                });
        });

        pumpLargePasteRequestQueue();
    });
}

function pumpRowCreateRequestQueue(): void {
    while (
        activeRowCreateRequests < MAX_CONCURRENT_ROW_CREATE_REQUESTS
        && pendingRowCreateRequests.length > 0
    ) {
        const nextRequest = pendingRowCreateRequests.shift();
        if (!nextRequest) {
            return;
        }

        activeRowCreateRequests += 1;
        nextRequest();
    }
}

function enqueueRowCreateRequest<T>(request: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        pendingRowCreateRequests.push(() => {
            Promise.resolve()
                .then(request)
                .then(resolve)
                .catch(reject)
                .finally(() => {
                    activeRowCreateRequests -= 1;
                    pumpRowCreateRequestQueue();
                });
        });

        pumpRowCreateRequestQueue();
    });
}

/**
 * Load sheet data from the API
 */
export async function loadSheetData(
    projectId: string,
    setStatus: (status: string) => void,
    options: LoadSheetDataOptions = {}
): Promise<SheetData | null> {
    const controller = new AbortController();
    const forwardAbort = () => controller.abort(options.signal?.reason);
    if (options.signal?.aborted) {
        forwardAbort();
    } else {
        options.signal?.addEventListener('abort', forwardAbort, { once: true });
    }
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT);

    try {
        setStatus(`Fetching spreadsheet data for project...`);

        const params = new URLSearchParams();
        if (typeof options.initialRowLimit === 'number' && Number.isFinite(options.initialRowLimit) && options.initialRowLimit > 0) {
            params.set('initialRowLimit', String(options.initialRowLimit));
        }
        if (options.preferredTableId) {
            params.set('preferredTableId', options.preferredTableId);
        }

        const response = await fetch(`/api/admin/sheet/${projectId}${params.size > 0 ? `?${params.toString()}` : ''}`, {
            signal: controller.signal
        });

        setStatus('Parsing response...');

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const result = await response.json();

        if (!result.success) {
            throw new Error(result.error || 'Failed to load sheet data');
        }

        setStatus('Building spreadsheet...');
        const sheetData = result.data as SheetData;

        // Pre-process: Clean duplicate header rows from data
        cleanDuplicateHeaderRows(sheetData.tables);

        return sheetData;
    } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
            if (options.signal?.aborted) {
                throw err;
            }
            throw new Error('Connection timed out. Please check your network or try again.');
        }
        console.error('Error loading sheet data:', err);
        throw err;
    } finally {
        clearTimeout(timeoutId);
        options.signal?.removeEventListener('abort', forwardAbort);
    }
}

export async function loadTableRowsPage(
    projectId: string,
    tableId: string,
    options: {
        afterRowIndex?: number | null;
        limit?: number;
        loadedRows?: number;
        totalRows?: number;
        signal?: AbortSignal;
    } = {}
): Promise<SheetRowPageResponse> {
    const params = new URLSearchParams();
    params.set('limit', String(options.limit ?? 200));

    if (typeof options.afterRowIndex === 'number' && Number.isFinite(options.afterRowIndex)) {
        params.set('afterRowIndex', String(options.afterRowIndex));
    }
    if (typeof options.loadedRows === 'number' && Number.isFinite(options.loadedRows)) {
        params.set('loadedRows', String(Math.max(0, Math.floor(options.loadedRows))));
    }
    if (typeof options.totalRows === 'number' && Number.isFinite(options.totalRows)) {
        params.set('totalRows', String(Math.max(0, Math.floor(options.totalRows))));
    }

    const response = await fetch(
        `/api/admin/projects/${projectId}/tables/${tableId}/rows?${params.toString()}`,
        { signal: options.signal, cache: 'no-store' }
    );

    const result = await response.json().catch(() => null) as {
        success?: boolean;
        data?: Record<string, unknown>[];
        pagination?: {
            limit?: number;
            nextCursor?: number | null;
            hasMore?: boolean;
            loadedRows?: number;
            totalRows?: number;
            progress?: number;
        };
        error?: string;
    } | null;

    if (!response.ok || !result?.success) {
        throw new Error(result?.error || `Failed to load rows for table ${tableId} (HTTP ${response.status})`);
    }

    return {
        data: Array.isArray(result.data) ? result.data : [],
        pagination: {
            limit: Number(result.pagination?.limit ?? options.limit ?? 200),
            nextCursor: typeof result.pagination?.nextCursor === 'number'
                ? result.pagination.nextCursor
                : null,
            hasMore: result.pagination?.hasMore === true,
            loadedRows: Number(result.pagination?.loadedRows ?? 0),
            totalRows: Number(result.pagination?.totalRows ?? 0),
            progress: Number(result.pagination?.progress ?? 0),
        },
    };
}

/**
 * Save batch cell edits to database (multiple cells in the same row)
 * Uses row-level serialization to prevent race conditions
 */
export async function saveBatchCellEdit(
    tableId: string,
    rowId: string,
    updates: Record<string, unknown>,
    rowEditPromises: Map<string, Promise<void>>,
    options?: SheetWriteRequestOptions
): Promise<void> {
    await waitForPendingRowEditPromises(tableId, [rowId], rowEditPromises);

    // Create new promise for this batch edit
    const editPromise = (async () => {
        try {
            const response = await enqueueCellEditRequest(() => fetch('/api/admin/sheet/cell', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tableId, rowId, updates, ...options })
            }));

            const result = await response.json().catch(() => null) as {
                success?: boolean;
                error?: string;
            } | null;

            if (!response.ok || !result?.success) {
                throw new Error(result?.error || `Failed to save batch cells (HTTP ${response.status})`);
            }
        } catch (err) {
            console.error('Error saving batch cells:', err);
            throw err;
        }
    })();

    registerRowEditPromise(tableId, [rowId], rowEditPromises, editPromise);

    return editPromise;
}

function getRowEditKeys(tableId: string, rowIds: string[]): string[] {
    return Array.from(new Set(
        rowIds
            .filter((rowId) => typeof rowId === 'string' && rowId.trim() !== '')
            .map((rowId) => `${tableId}_${rowId}`)
    ));
}

async function waitForPendingRowEditPromises(
    tableId: string,
    rowIds: string[],
    rowEditPromises: Map<string, Promise<void>>
): Promise<void> {
    const pendingEdits = getRowEditKeys(tableId, rowIds)
        .map((editKey) => rowEditPromises.get(editKey))
        .filter((promise): promise is Promise<void> => !!promise);

    if (pendingEdits.length === 0) {
        return;
    }

    await Promise.all(pendingEdits.map((promise) => promise.catch(() => { })));
}

function registerRowEditPromise(
    tableId: string,
    rowIds: string[],
    rowEditPromises: Map<string, Promise<void>>,
    promise: Promise<void>
): void {
    const editKeys = getRowEditKeys(tableId, rowIds);

    editKeys.forEach((editKey) => {
        rowEditPromises.set(editKey, promise);
    });

    const cleanup = () => {
        editKeys.forEach((editKey) => {
            if (rowEditPromises.get(editKey) === promise) {
                rowEditPromises.delete(editKey);
            }
        });
    };

    void promise.then(cleanup, cleanup);
}

export async function saveBulkStyleUpdates(
    tableId: string,
    existingRows: BulkPasteRowUpdate[],
    rowEditPromises: Map<string, Promise<void>>,
    options?: SheetWriteRequestOptions,
    onProgress?: (progress: BulkPasteProgress) => void
): Promise<void> {
    const filteredExistingRows = existingRows
        .filter((row) => row.rowId && Object.keys(row.updates).length > 0);

    if (filteredExistingRows.length === 0) {
        return;
    }

    const rowIds = filteredExistingRows.map((row) => row.rowId);
    await waitForPendingRowEditPromises(tableId, rowIds, rowEditPromises);

    const editPromise = (async () => {
        const result = await persistPasteChunks({
            endpoint: '/api/admin/sheet/style',
            tableId,
            existingRows: filteredExistingRows,
            newRows: [],
            options,
            maxRowsPerRequest: MAX_BULK_PASTE_ROWS_PER_REQUEST,
            maxCellsPerRequest: MAX_BULK_PASTE_CELLS_PER_REQUEST,
            enqueueRequest: enqueueCellEditRequest,
            onProgress,
            buildBody: (chunk) => ({
                tableId,
                styleUpdates: {
                    existingRows: chunk.existingRows,
                    ...options,
                },
            }),
        });

        if (!result) {
            throw new Error('Failed to save bulk style updates');
        }
    })();

    registerRowEditPromise(tableId, rowIds, rowEditPromises, editPromise);
    return editPromise;
}

function countBulkPasteCells(payload: Record<string, unknown>): number {
    return Object.keys(payload).length;
}

function buildBulkPasteChunks(
    existingRows: BulkPasteRowUpdate[],
    newRows: BulkPasteNewRow[],
    options: {
        maxRowsPerRequest: number;
        maxCellsPerRequest: number;
    } = {
        maxRowsPerRequest: MAX_BULK_PASTE_ROWS_PER_REQUEST,
        maxCellsPerRequest: MAX_BULK_PASTE_CELLS_PER_REQUEST,
    }
): Array<{
    existingRows: BulkPasteRowUpdate[];
    newRows: BulkPasteNewRow[];
}> {
    const chunks: Array<{
        existingRows: BulkPasteRowUpdate[];
        newRows: BulkPasteNewRow[];
    }> = [];

    let currentChunk = {
        existingRows: [] as BulkPasteRowUpdate[],
        newRows: [] as BulkPasteNewRow[],
    };
    let currentRowCount = 0;
    let currentCellCount = 0;

    const pushChunk = () => {
        if (currentChunk.existingRows.length === 0 && currentChunk.newRows.length === 0) {
            return;
        }

        chunks.push(currentChunk);
        currentChunk = {
            existingRows: [],
            newRows: [],
        };
        currentRowCount = 0;
        currentCellCount = 0;
    };

    const appendEntry = (
        entryType: 'existing' | 'new',
        entry: BulkPasteRowUpdate | BulkPasteNewRow,
        cellCount: number
    ) => {
        const nextRowCount = currentRowCount + 1;
        const nextCellCount = currentCellCount + cellCount;

        if (
            currentRowCount > 0 &&
            (nextRowCount > options.maxRowsPerRequest || nextCellCount > options.maxCellsPerRequest)
        ) {
            pushChunk();
        }

        if (entryType === 'existing') {
            currentChunk.existingRows.push(entry as BulkPasteRowUpdate);
        } else {
            currentChunk.newRows.push(entry as BulkPasteNewRow);
        }

        currentRowCount += 1;
        currentCellCount += cellCount;
    };

    existingRows.forEach((row) => {
        appendEntry('existing', row, countBulkPasteCells(row.updates));
    });

    newRows.forEach((row) => {
        appendEntry('new', row, countBulkPasteCells(row.data));
    });

    pushChunk();

    return chunks;
}

async function persistPasteChunks(params: {
    endpoint: string;
    tableId: string;
    existingRows: BulkPasteRowUpdate[];
    newRows: BulkPasteNewRow[];
    options?: SheetWriteRequestOptions;
    maxRowsPerRequest: number;
    maxCellsPerRequest: number;
    enqueueRequest: <T>(request: () => Promise<T>) => Promise<T>;
    maxConcurrentRequests?: number;
    buildBody: (chunk: { existingRows: BulkPasteRowUpdate[]; newRows: BulkPasteNewRow[] }) => Record<string, unknown>;
    onProgress?: (progress: BulkPasteProgress) => void;
}): Promise<BulkPasteResult | null> {
    const filteredExistingRows = params.existingRows
        .filter((row) => row.rowId && Object.keys(row.updates).length > 0);
    const filteredNewRows = params.newRows
        .filter((row) => typeof row.rowIndex === 'number' && Object.keys(row.data).length > 0);

    if (filteredExistingRows.length === 0 && filteredNewRows.length === 0) {
        return {
            updatedRowIds: [],
            createdRows: [],
        };
    }

    const chunks = buildBulkPasteChunks(filteredExistingRows, filteredNewRows, {
        maxRowsPerRequest: params.maxRowsPerRequest,
        maxCellsPerRequest: params.maxCellsPerRequest,
    });
    const totalRows = filteredExistingRows.length + filteredNewRows.length;
    const totalCells = filteredExistingRows.reduce((count, row) => {
        return count + countBulkPasteCells(row.updates);
    }, 0) + filteredNewRows.reduce((count, row) => {
        return count + countBulkPasteCells(row.data);
    }, 0);
    const aggregateResult: BulkPasteResult = {
        updatedRowIds: [],
        createdRows: [],
    };
    let processedRows = 0;
    let processedCells = 0;
    let completedChunks = 0;
    let nextChunkIndex = 0;
    let failed = false;

    const processChunk = async (chunk: { existingRows: BulkPasteRowUpdate[]; newRows: BulkPasteNewRow[] }): Promise<void> => {
        try {
            const response = await params.enqueueRequest(() => fetch(params.endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(params.buildBody(chunk)),
            }));

            const result = await response.json().catch(() => null) as {
                success?: boolean;
                error?: string;
                data?: BulkPasteResult;
            } | null;

            if (!response.ok) {
                console.error('Failed to save pasted rows: HTTP', response.status, result?.error);
                failed = true;
                return;
            }

            if (!result?.success || !result.data) {
                console.error('Failed to save pasted rows:', result?.error);
                failed = true;
                return;
            }

            aggregateResult.updatedRowIds.push(...result.data.updatedRowIds);
            aggregateResult.createdRows.push(...result.data.createdRows);
            processedRows += chunk.existingRows.length + chunk.newRows.length;
            processedCells += chunk.existingRows.reduce((count, row) => {
                return count + countBulkPasteCells(row.updates);
            }, 0) + chunk.newRows.reduce((count, row) => {
                return count + countBulkPasteCells(row.data);
            }, 0);
            completedChunks += 1;
            params.onProgress?.({
                processedRows,
                totalRows,
                processedCells,
                totalCells,
                completedChunks,
                totalChunks: chunks.length,
            });
        } catch (err) {
            console.error('Error saving pasted rows:', err);
            failed = true;
        }
    };

    const workerCount = Math.min(
        Math.max(1, Math.floor(params.maxConcurrentRequests ?? 1)),
        chunks.length
    );

    await Promise.all(Array.from({ length: workerCount }, async () => {
        while (!failed) {
            const chunkIndex = nextChunkIndex;
            nextChunkIndex += 1;

            if (chunkIndex >= chunks.length) {
                return;
            }

            await processChunk(chunks[chunkIndex]);
        }
    }));

    if (failed) {
        return null;
    }

    return aggregateResult;
}

export async function saveBulkPaste(
    tableId: string,
    existingRows: BulkPasteRowUpdate[],
    newRows: BulkPasteNewRow[],
    options?: SheetWriteRequestOptions,
    onProgress?: (progress: BulkPasteProgress) => void
): Promise<BulkPasteResult | null> {
    return persistPasteChunks({
        endpoint: '/api/admin/sheet/cell',
        tableId,
        existingRows,
        newRows,
        options,
        maxRowsPerRequest: MAX_BULK_PASTE_ROWS_PER_REQUEST,
        maxCellsPerRequest: MAX_BULK_PASTE_CELLS_PER_REQUEST,
        enqueueRequest: enqueueCellEditRequest,
        onProgress,
        buildBody: (chunk) => ({
            tableId,
            bulkPaste: {
                existingRows: chunk.existingRows,
                newRows: chunk.newRows,
                ...options,
            },
        }),
    });
}

export async function saveLargePasteImport(
    tableId: string,
    existingRows: BulkPasteRowUpdate[],
    newRows: BulkPasteNewRow[],
    options?: SheetWriteRequestOptions,
    onProgress?: (progress: BulkPasteProgress) => void
): Promise<BulkPasteResult | null> {
    return persistPasteChunks({
        endpoint: '/api/admin/sheet/import',
        tableId,
        existingRows,
        newRows,
        options,
        maxRowsPerRequest: MAX_LARGE_PASTE_ROWS_PER_REQUEST,
        maxCellsPerRequest: MAX_LARGE_PASTE_CELLS_PER_REQUEST,
        enqueueRequest: enqueueLargePasteRequest,
        maxConcurrentRequests: MAX_CONCURRENT_LARGE_PASTE_REQUESTS,
        onProgress,
        buildBody: (chunk) => ({
            tableId,
            existingRows: chunk.existingRows,
            newRows: chunk.newRows,
            ...options,
        }),
    });
}

/**
 * Save cell edit to database
 * Uses row-level serialization to prevent race conditions
 * @deprecated Use saveBatchCellEdit for better performance when updating multiple cells
 */
export async function saveCellEdit(
    tableId: string,
    rowId: string,
    columnName: string,
    value: unknown,
    rowEditPromises: Map<string, Promise<void>>,
    options?: SheetWriteRequestOptions
): Promise<void> {
    // Use batch update for single cell (backward compatible)
    return saveBatchCellEdit(tableId, rowId, { [columnName]: value }, rowEditPromises, options);
}

/**
 * Save header cell edit to database
 */
export async function saveHeaderCellEdit(
    tableId: string,
    columnId: string,
    cellData: unknown
): Promise<void> {
    try {
        const response = await fetch('/api/admin/sheet/column-header', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tableId, columnId, data: cellData })
        });

        if (!response.ok) {
            console.error('Failed to save header cell: HTTP', response.status);
            return;
        }

        const result = await response.json();
        if (!result.success) {
            console.error('Failed to save header cell:', result.error);
        }
    } catch (err) {
        console.error('Error saving header cell:', err);
    }
}

/**
 * Create a new row in the database
 */
export async function createRow(
    tableId: string,
    rowData: Record<string, unknown>,
    rowIndex: number,
    options?: SheetWriteRequestOptions
): Promise<{ id: string } | null> {
    try {
        const response = await enqueueRowCreateRequest(() => fetch('/api/admin/sheet/cell', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tableId,
                data: {
                    ...rowData,
                    _rowIndex: rowIndex
                },
                ...options,
            })
        }));

        const result = await response.json();
        if (result.success) {
            return result.data;
        } else {
            console.error('Failed to create row:', result.error);
            return null;
        }
    } catch (err) {
        console.error('Error creating row:', err);
        return null;
    }
}

/**
 * Insert empty rows at a specific position
 * This will create new rows and shift existing row indices
 */
export async function insertRows(
    tableId: string,
    startRowIndex: number,
    count: number,
    ids?: Array<string | null>
): Promise<Array<{ id: string; sortKey: number }> | null> {
    try {
        const response = await fetch('/api/admin/sheet/cell', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tableId,
                insertRows: {
                    startIndex: startRowIndex,
                    count: count,
                    ids: ids
                }
            })
        });

        const result = await response.json();
        if (result.success) {
            return result.data?.insertedRows || [];
        } else {
            console.error('Failed to insert rows:', result.error);
            return null;
        }
    } catch (err) {
        console.error('Error inserting rows:', err);
        return null;
    }
}

/**
 * Create a row with data at a specific row index
 * This will automatically shift existing rows down if needed
 * 
 * @param tableId - The table ID
 * @param rowData - Object mapping column names to values
 * @param rowIndex - Desired row index (1-based, where 0 is header)
 * @returns The created row with its ID
 * 
 * @example
 * // Insert a row at index 5 with data
 * await createRowAtIndex(tableId, {
 *   'name': 'John Doe',
 *   'email': 'john@example.com',
 *   'phone': '123-456-7890'
 * }, 5);
 */
export async function createRowAtIndex(
    tableId: string,
    rowData: Record<string, unknown>,
    rowIndex: number
): Promise<{ id: string } | null> {
    try {
        // First, insert an empty row at the desired position (this shifts existing rows)
        const insertedRows = await insertRows(tableId, rowIndex, 1);

        if (!insertedRows || insertedRows.length === 0) {
            console.error('Failed to insert row at index');
            return null;
        }

        const newRowId = insertedRows[0].id;

        // Then, update the row with the provided data
        // Note: _rowIndex is already set by insertRows, so we don't need to include it
        const updates: Record<string, unknown> = { ...rowData };

        const response = await fetch('/api/admin/sheet/cell', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tableId,
                rowId: newRowId,
                updates
            })
        });

        const result = await response.json();
        if (result.success) {
            return { id: newRowId };
        } else {
            console.error('Failed to update row with data:', result.error);
            return null;
        }
    } catch (err) {
        console.error('Error creating row at index:', err);
        return null;
    }
}

/**
 * Delete rows at a specific position
 * This will delete rows and shift remaining row indices UP
 */
export async function deleteRows(
    tableId: string,
    startRowIndex: number,
    count: number
): Promise<boolean> {
    try {
        const response = await fetch('/api/admin/sheet/cell', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tableId,
                deleteRows: {
                    startIndex: startRowIndex,
                    count: count
                }
            })
        });

        const result = await response.json();
        if (result.success) {
            return true;
        } else {
            console.error('Failed to delete rows:', result.error);
            return false;
        }
    } catch (err) {
        console.error('Error deleting rows:', err);
        return false;
    }
}

/**
 * Delete every persisted row for a table.
 */
export async function deleteAllRows(
    tableId: string
): Promise<boolean> {
    try {
        const response = await fetch('/api/admin/sheet/cell', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tableId,
                deleteAllRows: true,
            }),
        });

        const result = await response.json().catch(() => null) as {
            success?: boolean;
            error?: string;
        } | null;

        if (!response.ok || !result?.success) {
            console.error('Failed to delete all rows:', result?.error);
            return false;
        }

        return true;
    } catch (err) {
        console.error('Error deleting all rows:', err);
        return false;
    }
}

export async function finalizeDeferredPasteActions(
    tableId: string,
    pasteSessionId: string
): Promise<boolean> {
    try {
        const response = await fetch('/api/admin/sheet/cell', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tableId,
                finalizePasteActions: {
                    pasteSessionId,
                },
            }),
        });

        const result = await response.json().catch(() => null) as {
            success?: boolean;
            error?: string;
        } | null;

        if (!response.ok) {
            console.error('Failed to finalize pasted workflow actions: HTTP', response.status, result?.error);
            return false;
        }

        if (!result?.success) {
            console.error('Failed to finalize pasted workflow actions:', result?.error);
            return false;
        }

        return true;
    } catch (err) {
        console.error('Error finalizing pasted workflow actions:', err);
        return false;
    }
}

/**
 * Rename a sheet/table
 */
export async function renameSheet(
    projectId: string,
    tableId: string,
    newName: string
): Promise<boolean> {
    try {
        // Sanitize the new name to create a table_name
        const { sanitizeTableName } = await import('@/lib/utils');
        const tableName = sanitizeTableName(newName);

        const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ displayName: newName, tableName })
        });

        const result = await response.json();
        if (result.success) {
            return true;
        } else {
            console.error('❌ Failed to rename sheet:', result.error);
            return false;
        }
    } catch (error) {
        console.error('❌ Error renaming sheet:', error);
        return false;
    }
}

/**
 * Create a new sheet/table
 */
export async function createSheet(
    projectId: string,
    sheetName: string,
    univerSheetId: string
): Promise<{ id: string } | null> {
    try {
        const { sanitizeTableName } = await import('@/lib/utils');
        const tableName = sanitizeTableName(sheetName, {
            uniqueSuffix: Date.now().toString(36),
        });

        const response = await fetch(`/api/admin/projects/${projectId}/tables`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tableName,
                displayName: sheetName,
                description: `Created from spreadsheet: ${sheetName}`
            })
        });

        const result = await response.json();
        if (result.success) {
            return result.data;
        } else {
            console.error('❌ Failed to create table:', result.error);
            return null;
        }
    } catch (error) {
        console.error('❌ Error creating table:', error);
        return null;
    }
}

/**
 * Delete a sheet/table
 */
export async function deleteSheet(
    projectId: string,
    tableId: string
): Promise<boolean> {
    try {
        const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}`, {
            method: 'DELETE'
        });

        const result = await response.json();
        if (result.success) {
            return true;
        } else {
            console.error('❌ Failed to delete table:', result.error);
            return false;
        }
    } catch (error) {
        console.error('❌ Error deleting sheet:', error);
        return false;
    }
}

/**
 * Add a new column to a table
 * Uses generic data spreading - any type-specific config is passed through unchanged
 */
export async function addColumn(
    projectId: string,
    tableId: string,
    data: {
        columnName: string;
        dataType: string;
        relationTableId?: string;
        isRequired?: boolean;
        // All other type-specific fields are passed through via spread
        [key: string]: unknown;
    }
): Promise<SheetColumn | null> {
    // Extract isRequired and convert to isNullable, spread everything else
    const { isRequired, ...rest } = data;

    const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}/columns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            ...rest,
            isNullable: isRequired !== undefined ? !isRequired : undefined,
        })
    });

    const result = await response.json();
    if (!result.success) {
        throw new Error(result.error || 'Failed to create column');
    }

    return {
        id: result.data.id,
        columnName: result.data.columnName,
        displayName: result.data.displayName,
        dataType: result.data.dataType,
        order: result.data.order,
        isNullable: result.data.isNullable ?? true,
        relationTableId: result.data.relationTableId || null,
        relationColumnName: result.data.relationColumnName || null,
        data: result.data.data || null,
    };
}

/**
 * Delete a column from a table
 */
export async function deleteColumn(
    projectId: string,
    tableId: string,
    columnId: string
): Promise<boolean> {
    try {
        const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}/columns/${columnId}`, {
            method: 'DELETE'
        });

        const result = await response.json();
        if (result.success) {
            return true;
        } else {
            console.error('❌ Failed to delete column:', result.error);
            return false;
        }
    } catch (error) {
        console.error('❌ Error deleting column:', error);
        return false;
    }
}

/**
 * Update a column (supports all properties)
 * Uses generic data spreading - any type-specific config is passed through unchanged
 */
export async function updateColumn(
    projectId: string,
    tableId: string,
    columnId: string,
    data: {
        columnName: string;
        dataType: string;
        relationTableId?: string;
        isRequired?: boolean;
        // All other type-specific fields are passed through via spread
        [key: string]: unknown;
    }
): Promise<SheetColumn | null> {
    try {
        // Extract isRequired and convert to isNullable, spread everything else
        // columnName is the key row values are stored under, so a rename only changes displayName.
        const { isRequired, columnName, ...rest } = data;

        const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}/columns/${columnId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ...rest,
                displayName: columnName,
                isNullable: isRequired !== undefined ? !isRequired : undefined,
            })
        });

        const result = await response.json();
        if (!result.success) {
            throw new Error(result.error || 'Failed to update column');
        }

        return {
            id: result.data.id,
            columnName: result.data.columnName,
            displayName: result.data.displayName,
            dataType: result.data.dataType,
            order: result.data.order,
            isNullable: result.data.isNullable ?? true,
            relationTableId: result.data.relationTableId || null,
            relationColumnName: result.data.relationColumnName || null,
            data: result.data.data || null,
        };
    } catch (err) {
        console.error('Error updating column:', err);
        throw err;
    }
}

/**
 * Rename a column (legacy - use updateColumn instead)
 */
export async function renameColumn(
    projectId: string,
    tableId: string,
    columnId: string,
    newName: string
): Promise<boolean> {
    try {
        const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}/columns/${columnId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ displayName: newName })
        });

        const result = await response.json();
        if (result.success) {
            return true;
        } else {
            console.error('❌ Failed to update column:', result.error);
            return false;
        }
    } catch (error) {
        console.error('❌ Error updating column:', error);
        return false;
    }
}

export async function reorderColumns(
    projectId: string,
    tableId: string,
    orderedColumnIds: string[]
): Promise<SheetColumn[] | null> {
    try {
        const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}/columns`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderedColumnIds }),
        });

        const result = await response.json();
        if (!result.success) {
            throw new Error(result.error || 'Failed to reorder columns');
        }

        return result.data.map((column: any) => ({
            id: column.id,
            columnName: column.columnName,
            displayName: column.displayName,
            dataType: column.dataType,
            order: column.order,
            isNullable: column.isNullable ?? true,
            relationTableId: column.relationTableId || null,
            relationColumnName: column.relationColumnName || null,
            data: column.data || null,
        }));
    } catch (error) {
        console.error('❌ Error reordering columns:', error);
        return null;
    }
}

/**
 * Duplicate a table
 */
/**
 * Save table layout (column widths and row heights)
 */
export async function saveTableLayout(
    tableId: string,
    layout: {
        columnWidths?: Record<number, number>;
        rowHeights?: Record<number, number>;
    },
    options?: {
        replaceColumnWidths?: boolean;
        replaceRowHeights?: boolean;
    }
): Promise<boolean> {
    // Skip saving for temporary Univer-generated sheet IDs (not UUIDs)
    // This happens when a new sheet is created but the DB registration hasn't completed yet
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(tableId)) {
        return false;
    }

    try {
        const response = await fetch('/api/admin/sheet/table-layout', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tableId,
                layout,
                replaceColumnWidths: options?.replaceColumnWidths,
                replaceRowHeights: options?.replaceRowHeights,
            })
        });

        const result = await response.json();
        if (result.success) {
            return true;
        } else {
            console.error('❌ Failed to save table layout:', result.error);
            return false;
        }
    } catch (error) {
        console.error('❌ Error saving table layout:', error);
        return false;
    }
}

export async function duplicateTable(
    projectId: string,
    tableId: string
): Promise<{ id: string } | null> {
    try {
        const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}/duplicate`, {
            method: 'POST'
        });

        const result = await response.json();
        if (result.success) {
            return result.data;
        } else {
            console.error('❌ Failed to duplicate table:', result.error);
            return null;
        }
    } catch (error) {
        console.error('❌ Error duplicating table:', error);
        return null;
    }
}

/**
 * Update tab color for a table
 */
export async function updateTabColor(
    projectId: string,
    tableId: string,
    color: string | null
): Promise<boolean> {
    try {
        const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tabColor: color })
        });

        const result = await response.json();
        if (result.success) {
            return true;
        } else {
            console.error('❌ Failed to update tab color:', result.error);
            return false;
        }
    } catch (error) {
        console.error('❌ Error updating tab color:', error);
        return false;
    }
}
