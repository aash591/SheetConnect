import { eq, sql } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { markTableHot } from '@/lib/charts/chart-hot-state';
import { tables } from '@/lib/drizzle/schema/tables';

type TableVersionReader = Pick<ReturnType<typeof getDrizzleDB>, 'select'>;
type TableVersionWriter = Pick<ReturnType<typeof getDrizzleDB>, 'update'>;
interface TableVersionCacheEntry {
    value: number | null;
    expiresAt: number;
    generation: number;
}
interface TableVersionInFlightEntry {
    generation: number;
    promise: Promise<number | null>;
}

const TABLE_DATA_VERSION_CACHE_TTL_MS = 2_000;

declare global {
    var __sheetconnectTableDataVersionCache: Map<string, TableVersionCacheEntry> | undefined;
    var __sheetconnectTableDataVersionInFlight: Map<string, TableVersionInFlightEntry> | undefined;
    var __sheetconnectTableDataVersionGeneration: Map<string, number> | undefined;
}

function getTableDataVersionCacheStore(): Map<string, TableVersionCacheEntry> {
    if (!globalThis.__sheetconnectTableDataVersionCache) {
        globalThis.__sheetconnectTableDataVersionCache = new Map<string, TableVersionCacheEntry>();
    }

    return globalThis.__sheetconnectTableDataVersionCache;
}

function getTableDataVersionInFlightStore(): Map<string, TableVersionInFlightEntry> {
    if (!globalThis.__sheetconnectTableDataVersionInFlight) {
        globalThis.__sheetconnectTableDataVersionInFlight = new Map<string, TableVersionInFlightEntry>();
    }

    return globalThis.__sheetconnectTableDataVersionInFlight;
}

function getTableDataVersionGenerationStore(): Map<string, number> {
    if (!globalThis.__sheetconnectTableDataVersionGeneration) {
        globalThis.__sheetconnectTableDataVersionGeneration = new Map<string, number>();
    }

    return globalThis.__sheetconnectTableDataVersionGeneration;
}

function getTableDataVersionGeneration(tableId: string): number {
    return getTableDataVersionGenerationStore().get(tableId) ?? 0;
}

function bumpTableDataVersionGeneration(tableId: string): number {
    const generations = getTableDataVersionGenerationStore();
    const nextGeneration = (generations.get(tableId) ?? 0) + 1;
    generations.set(tableId, nextGeneration);
    return nextGeneration;
}

function cacheTableDataVersion(
    tableId: string,
    value: number | null,
    generation = getTableDataVersionGeneration(tableId)
): number | null {
    getTableDataVersionCacheStore().set(tableId, {
        value,
        expiresAt: Date.now() + TABLE_DATA_VERSION_CACHE_TTL_MS,
        generation,
    });
    return value;
}

export async function getTableDataVersion(
    tableId: string,
    db: TableVersionReader = getDrizzleDB()
): Promise<number | null> {
    const now = Date.now();
    const generation = getTableDataVersionGeneration(tableId);
    const cache = getTableDataVersionCacheStore();
    const cached = cache.get(tableId);
    if (cached && cached.generation === generation && cached.expiresAt > now) {
        return cached.value;
    }
    if (cached && cached.generation === generation) {
        cache.delete(tableId);
    }

    const inFlightStore = getTableDataVersionInFlightStore();
    const inFlight = inFlightStore.get(tableId);
    if (inFlight && inFlight.generation === generation) {
        return inFlight.promise;
    }

    const query = db
        .select({ dataVersion: tables.dataVersion })
        .from(tables)
        .where(eq(tables.id, tableId))
        .limit(1)
        .then(([table]) => {
            const value = table?.dataVersion ?? null;
            if (getTableDataVersionGeneration(tableId) === generation) {
                cacheTableDataVersion(tableId, value, generation);
            }
            return value;
        })
        .finally(() => {
            const currentInFlight = inFlightStore.get(tableId);
            if (currentInFlight?.generation === generation) {
                inFlightStore.delete(tableId);
            }
        });

    inFlightStore.set(tableId, {
        generation,
        promise: query,
    });

    return query;
}

export async function touchTable(
    tableId: string,
    db: TableVersionWriter = getDrizzleDB()
): Promise<void> {
    await db
        .update(tables)
        .set({
            dataVersion: sql`${tables.dataVersion} + 1`,
            updatedAt: new Date(),
        })
        .where(eq(tables.id, tableId));

    const previousGeneration = getTableDataVersionGeneration(tableId);
    const nextGeneration = bumpTableDataVersionGeneration(tableId);
    const cache = getTableDataVersionCacheStore();
    const cached = cache.get(tableId);
    if (
        cached
        && cached.generation === previousGeneration
        && cached.expiresAt > Date.now()
        && cached.value !== null
    ) {
        cacheTableDataVersion(tableId, cached.value + 1, nextGeneration);
    } else {
        cache.delete(tableId);
    }
    getTableDataVersionInFlightStore().delete(tableId);
    markTableHot(tableId);
}
