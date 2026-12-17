const STORAGE_PATH_PREFIX = '/storage/v1/object/';

function normalizeAbsoluteUrl(value: string): URL | null {
    try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

function getConfiguredStorageOrigin(): string | null {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    if (!supabaseUrl) {
        return null;
    }

    const parsed = normalizeAbsoluteUrl(supabaseUrl);
    return parsed?.origin ?? null;
}

export function isAbsoluteHttpUrl(value: string): boolean {
    return normalizeAbsoluteUrl(value) !== null;
}

export function isTrustedStorageImageUrl(value: string): boolean {
    const parsed = normalizeAbsoluteUrl(value);
    if (!parsed) {
        return false;
    }

    const configuredOrigin = getConfiguredStorageOrigin();
    if (!configuredOrigin || parsed.origin !== configuredOrigin) {
        return false;
    }

    return parsed.pathname.startsWith(STORAGE_PATH_PREFIX);
}

export function getSafeDisplayImageUrl(value: string): string {
    if (!value) return value;
    if (value.startsWith('blob:')) return value;
    if (value.startsWith('/api/file/')) return value;
    if (value.startsWith('/api/proxy/image?')) return value;

    return isTrustedStorageImageUrl(value)
        ? `/api/proxy/image?url=${encodeURIComponent(value)}`
        : value;
}
