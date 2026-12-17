/**
 * Task due-date presentation helpers.
 *
 * A due date never gates a task: the card is created by its workflow trigger and
 * is visible and actionable from that moment, so staff can work ahead. The due
 * date only decides how the card reads and whether it also surfaces in the
 * cross-workflow "Due" lane.
 *
 * Buckets are day-granular on purpose -- follow-ups are planned by day, and a
 * card due at 10:00 should read as "due today" from the start of the day rather
 * than flipping at mid-morning.
 */

export type TaskDueState = 'none' | 'upcoming' | 'due_today' | 'overdue';

export interface TaskDueInfo {
    state: TaskDueState;
    /** Short chip label, e.g. "Due today", "3d overdue", "Due 15 Feb". */
    label: string;
    /** Full human date for tooltips, e.g. "15 Feb 2027". */
    fullLabel: string;
    /** Whole days from today: negative = overdue, 0 = today, positive = upcoming. */
    daysFromToday: number;
    date: Date | null;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const NONE: TaskDueInfo = {
    state: 'none',
    label: '',
    fullLabel: '',
    daysFromToday: 0,
    date: null,
};

const startOfDay = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate());

const formatShortDate = (date: Date, includeYear: boolean) =>
    date.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        ...(includeYear ? { year: 'numeric' } : {}),
    });

/**
 * Classify a task's due date relative to now.
 * Accepts the ISO string the tasks API returns, or null when unset.
 */
export function getTaskDueInfo(
    dueDate: string | Date | null | undefined,
    nowMs: number = Date.now(),
): TaskDueInfo {
    if (!dueDate) return NONE;

    const date = dueDate instanceof Date ? dueDate : new Date(dueDate);
    if (Number.isNaN(date.getTime())) return NONE;

    const now = new Date(nowMs);
    const daysFromToday = Math.round(
        (startOfDay(date).getTime() - startOfDay(now).getTime()) / MS_PER_DAY,
    );
    const showYear = date.getFullYear() !== now.getFullYear();
    const fullLabel = formatShortDate(date, true);

    if (daysFromToday < 0) {
        const overdueDays = Math.abs(daysFromToday);
        return {
            state: 'overdue',
            label: overdueDays === 1 ? '1 day overdue' : `${overdueDays} days overdue`,
            fullLabel,
            daysFromToday,
            date,
        };
    }

    if (daysFromToday === 0) {
        return { state: 'due_today', label: 'Due today', fullLabel, daysFromToday, date };
    }

    if (daysFromToday === 1) {
        return { state: 'upcoming', label: 'Due tomorrow', fullLabel, daysFromToday, date };
    }

    // Inside a week the countdown is more useful than the date; beyond that the
    // date itself is what people recognise.
    const label = daysFromToday <= 7
        ? `Due in ${daysFromToday}d`
        : `Due ${formatShortDate(date, showYear)}`;

    return { state: 'upcoming', label, fullLabel, daysFromToday, date };
}

/** True when a task belongs in the "Due" lane (due today or already overdue). */
export function isTaskDue(
    dueDate: string | Date | null | undefined,
    nowMs: number = Date.now(),
): boolean {
    const state = getTaskDueInfo(dueDate, nowMs).state;
    return state === 'due_today' || state === 'overdue';
}

/** Sort comparator: soonest due first, tasks without a due date last. */
export function compareByDueDate(
    left: { dueDate: string | null },
    right: { dueDate: string | null },
): number {
    const leftTime = left.dueDate ? new Date(left.dueDate).getTime() : Number.NaN;
    const rightTime = right.dueDate ? new Date(right.dueDate).getTime() : Number.NaN;
    const leftMissing = Number.isNaN(leftTime);
    const rightMissing = Number.isNaN(rightTime);

    if (leftMissing && rightMissing) return 0;
    if (leftMissing) return 1;
    if (rightMissing) return -1;
    return leftTime - rightTime;
}
