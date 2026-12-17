import type { SheetData } from './types';

const CACHE_DB_NAME = 'sheetconnect-univer-cache';
const CACHE_DB_VERSION = 1;
const CACHE_STORE_NAME = 'workbooks';
const CACHE_RECORD_VERSION = 1;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const ADMIN_USER_SESSION_KEY = 'sheetconnect.admin-user-id';

interface CachedWorkbookRecord {
    key: string;
    version: number;
    cachedAt: number;
    data: SheetData;
}

function getScopedCacheKey(projectId: string): string | null {
    if (typeof window === 'undefined') {
        return null;
    }

    const userId = window.sessionStorage.getItem(ADMIN_USER_SESSION_KEY)?.trim();
    return userId ? `${userId}:${projectId}` : null;
}

function openCacheDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = window.indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);

        request.onupgradeneeded = () => {
            const database = request.result;
            if (!database.objectStoreNames.contains(CACHE_STORE_NAME)) {
                database.createObjectStore(CACHE_STORE_NAME, { keyPath: 'key' });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Unable to open workbook cache'));
    });
}

function runCacheRequest<T>(
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
    return openCacheDatabase().then((database) => new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(CACHE_STORE_NAME, mode);
        const request = operation(transaction.objectStore(CACHE_STORE_NAME));

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Workbook cache request failed'));
        transaction.oncomplete = () => database.close();
        transaction.onerror = () => database.close();
        transaction.onabort = () => database.close();
    }));
}

export async function readCachedWorkbook(projectId: string): Promise<SheetData | null> {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
        return null;
    }

    const key = getScopedCacheKey(projectId);
    if (!key) {
        return null;
    }

    try {
        const record = await runCacheRequest<CachedWorkbookRecord | undefined>(
            'readonly',
            (store) => store.get(key)
        );

        const isValid = record?.version === CACHE_RECORD_VERSION
            && record.data?.projectId === projectId
            && Array.isArray(record.data?.tables)
            && Date.now() - record.cachedAt <= CACHE_TTL_MS;

        if (!isValid) {
            if (record) {
                void deleteCachedWorkbook(projectId);
            }
            return null;
        }

        return record.data;
    } catch (error) {
        console.warn('Unable to restore the cached workbook:', error);
        return null;
    }
}

export async function writeCachedWorkbook(projectId: string, data: SheetData): Promise<void> {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
        return;
    }

    const key = getScopedCacheKey(projectId);
    if (!key) {
        return;
    }

    try {
        await runCacheRequest<IDBValidKey>('readwrite', (store) => store.put({
            key,
            version: CACHE_RECORD_VERSION,
            cachedAt: Date.now(),
            data,
        } satisfies CachedWorkbookRecord));
    } catch (error) {
        console.warn('Unable to update the cached workbook:', error);
    }
}

export async function deleteCachedWorkbook(projectId: string): Promise<void> {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
        return;
    }

    const key = getScopedCacheKey(projectId);
    if (!key) {
        return;
    }

    try {
        await runCacheRequest<undefined>('readwrite', (store) => store.delete(key));
    } catch {
        // Cache removal is best-effort.
    }
}
