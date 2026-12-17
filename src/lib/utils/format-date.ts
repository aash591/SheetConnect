/**
 * Client-side date formatting utility.
 * 
 * Uses the browser's local timezone via Intl.DateTimeFormat().resolvedOptions().timeZone
 * to ensure dates are always displayed in the user's timezone, even when the page is
 * server-rendered (SSR) in a different timezone (e.g. UTC on Docker Alpine Linux).
 */

let cachedTimeZone: string | null = null;

function getBrowserTimeZone(): string {
    if (typeof window === 'undefined') return 'UTC';
    if (!cachedTimeZone) {
        cachedTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    }
    return cachedTimeZone;
}

export function formatDateTime(dateString: string): string {
    return new Date(dateString).toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: getBrowserTimeZone(),
    });
}

export function formatDateShort(dateString: string): string {
    return new Date(dateString).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: getBrowserTimeZone(),
    });
}
