import { sql, type SQLWrapper } from 'drizzle-orm';

export type SearchDateRange = {
    start: string;
    end: string;
} | { month: number };

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'];

/** Parse once per request; ambiguous numeric dates use day/month/year. */
export function parseSearchDateRange(term: string): SearchDateRange | null {
    const value = term.trim().toLowerCase();
    const standaloneMonth = MONTHS.findIndex(name => value === name || value === name.slice(0, 3));
    if (standaloneMonth >= 0) return { month: standaloneMonth + 1 };
    let year: number;
    let month = 1;
    let day = 1;
    let precision: 'year' | 'month' | 'day' = 'day';
    let match: RegExpMatchArray | null;

    if ((match = value.match(/^(\d{4})(?:[-/](\d{1,2})(?:[-/](\d{1,2}))?)?$/))) {
        year = Number(match[1]);
        month = Number(match[2] || 1);
        day = Number(match[3] || 1);
        precision = match[3] ? 'day' : match[2] ? 'month' : 'year';
    } else if ((match = value.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) {
        year = Number(match[3]);
        month = Number(match[2]);
        day = Number(match[1]);
    } else {
        const parts = value.replace(/[,./-]+/g, ' ').split(/\s+/);
        const monthIndex = MONTHS.findIndex(name => parts.some(part => part === name || part === name.slice(0, 3)));
        if (monthIndex < 0 || parts.length < 2 || parts.length > 3) return null;
        month = monthIndex + 1;
        const numeric = parts.filter(part => /^\d+$/.test(part));
        const yearPart = numeric.find(part => /^\d{4}$/.test(part));
        if (!yearPart || numeric.length !== parts.length - 1) return null;
        year = Number(yearPart);
        const dayPart = numeric.find(part => part !== yearPart);
        day = Number(dayPart || 1);
        precision = dayPart ? 'day' : 'month';
    }

    if (year < 1000 || year > 9998) return null;
    const start = new Date(Date.UTC(year, month - 1, day));
    if (start.getUTCFullYear() !== year || start.getUTCMonth() !== month - 1 || start.getUTCDate() !== day) return null;
    const end = new Date(start);
    if (precision === 'year') end.setUTCFullYear(year + 1);
    else if (precision === 'month') end.setUTCMonth(month);
    else end.setUTCDate(day + 1);
    return { start: start.toISOString(), end: end.toISOString() };
}

export function searchTimeZone(value: string | null): string {
    if (value) {
        try {
            new Intl.DateTimeFormat('en', { timeZone: value });
            return value;
        } catch { /* Use UTC for invalid or missing zones. */ }
    }
    return 'UTC';
}

/** Dated searches use indexable ranges; yearless months need calendar extraction. */
export function buildSearchDateCondition(column: SQLWrapper, range: SearchDateRange, timeZone = 'UTC') {
    if ('month' in range) {
        return sql`EXTRACT(MONTH FROM (${column} AT TIME ZONE ${timeZone})) = ${range.month}`;
    }
    const start = range.start.slice(0, 10);
    const end = range.end.slice(0, 10);
    return sql`(${column} >= (${start}::timestamp AT TIME ZONE ${timeZone})
        AND ${column} < (${end}::timestamp AT TIME ZONE ${timeZone}))`;
}
