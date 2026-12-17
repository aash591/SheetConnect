interface ChartResponseCacheEntry {
    body: unknown;
}

const CHART_RESPONSE_CACHE_MAX_ENTRIES = 200;

declare global {
    var __sheetconnectChartResponseCache: Map<string, ChartResponseCacheEntry> | undefined;
}

function getChartResponseCacheStore(): Map<string, ChartResponseCacheEntry> {
    if (!globalThis.__sheetconnectChartResponseCache) {
        globalThis.__sheetconnectChartResponseCache = new Map<string, ChartResponseCacheEntry>();
    }

    return globalThis.__sheetconnectChartResponseCache;
}

export function getChartResponseCache(key: string): unknown | null {
    const cache = getChartResponseCacheStore();
    const entry = cache.get(key);
    if (!entry) return null;

    cache.delete(key);
    cache.set(key, entry);
    return entry.body;
}

export function setChartResponseCache(key: string, body: unknown): void {
    const cache = getChartResponseCacheStore();

    if (cache.has(key)) {
        cache.delete(key);
    }

    cache.set(key, {
        body,
    });

    while (cache.size > CHART_RESPONSE_CACHE_MAX_ENTRIES) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey === undefined) {
            break;
        }
        cache.delete(oldestKey);
    }
}
