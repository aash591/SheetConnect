const HOT_TABLE_WINDOW_ENV = 'CHARTS_TABLE_HOT_WINDOW_MS';
const DEFAULT_HOT_TABLE_WINDOW_MS = 3_000;
const MAX_TRACKED_HOT_TABLES = 1_000;

declare global {
    var __sheetconnectHotTables: Map<string, number> | undefined;
}

function getHotTableStore(): Map<string, number> {
    if (!globalThis.__sheetconnectHotTables) {
        globalThis.__sheetconnectHotTables = new Map<string, number>();
    }

    return globalThis.__sheetconnectHotTables;
}

function getHotTableWindowMs(): number {
    const rawValue = process.env[HOT_TABLE_WINDOW_ENV];
    if (typeof rawValue !== 'string' || rawValue.trim().length === 0) {
        return DEFAULT_HOT_TABLE_WINDOW_MS;
    }

    const parsed = Number.parseInt(rawValue, 10);
    if (!Number.isFinite(parsed)) {
        return DEFAULT_HOT_TABLE_WINDOW_MS;
    }

    return Math.max(0, parsed);
}

function pruneExpiredHotTables(store: Map<string, number>, now: number): void {
    store.forEach((expiresAt, tableId) => {
        if (expiresAt <= now) {
            store.delete(tableId);
        }
    });
}

export function markTableHot(tableId: string): void {
    if (!tableId) return;

    const windowMs = getHotTableWindowMs();
    if (windowMs <= 0) return;

    const now = Date.now();
    const store = getHotTableStore();
    pruneExpiredHotTables(store, now);

    if (store.has(tableId)) {
        store.delete(tableId);
    }

    store.set(tableId, now + windowMs);

    while (store.size > MAX_TRACKED_HOT_TABLES) {
        const oldestKey = store.keys().next().value;
        if (typeof oldestKey !== 'string') break;
        store.delete(oldestKey);
    }
}

export function isTableHot(tableId: string): boolean {
    if (!tableId) return false;

    const windowMs = getHotTableWindowMs();
    if (windowMs <= 0) return false;

    const now = Date.now();
    const store = getHotTableStore();
    const expiresAt = store.get(tableId);
    if (!expiresAt) return false;

    if (expiresAt <= now) {
        store.delete(tableId);
        return false;
    }

    return true;
}
