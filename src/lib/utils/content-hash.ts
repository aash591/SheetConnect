import { createHash } from 'node:crypto';

export function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function deepSortValue(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map((item) => deepSortValue(item));
    }

    if (!isRecord(value)) {
        return value ?? null;
    }

    return Object.fromEntries(
        Object.keys(value)
            .sort((left, right) => left.localeCompare(right))
            .map((key) => [key, deepSortValue(value[key])])
    );
}

export function buildContentHash(value: unknown): string {
    return createHash('sha256')
        .update(JSON.stringify(deepSortValue(value)))
        .digest('hex');
}
