/**
 * Shared condition vocabulary.
 *
 * Step 1 (trigger: "run this workflow when a field changes") and the form
 * builder's per-field visibility rules ("only show this question when...") ask
 * the same question of a column, so they share operators, labels and matching
 * semantics from here.
 *
 * The runtime matcher for triggers lives server-side in
 * src/lib/services/workflow-trigger-service.ts (matchesFieldChangeCondition);
 * evaluateCondition below mirrors it for values typed into a form.
 */
import {
    Equal,
    List,
    Calculator,
    Zap,
    Filter,
    CircleSlash,
    CircleDot,
    Columns,
    Hash,
    Type,
    Calendar as CalendarIcon,
    AtSign,
    Link,
    Clock,
    User,
    ChevronRight,
    ChevronLeft,
    ChevronsRight,
    ChevronsLeft,
} from 'lucide-react';

export type ComparisonType = 'greater_than' | 'less_than' | 'greater_than_equal' | 'less_than_equal';

/** Every operator either surface can offer. */
export type ConditionOperator =
    | 'equals'
    | 'not_equals'
    | 'equals_any'
    | 'not_equals_any'
    | 'mathematical'
    | 'any_change'
    | 'is_empty'
    | 'not_empty';

/** The name Step 1 already used for its subset. */
export type ValueOperator = ConditionOperator;

/**
 * Where the operator list is being shown.
 * - 'trigger'    — Step 1. A change just happened, so "any change" is meaningful.
 * - 'visibility' — form field rules. Nothing changes; we only read the current
 *                  answer, so "any change" is replaced by the empty/not-empty pair.
 */
export type ConditionContext = 'trigger' | 'visibility';

export const comparisonTypes: ComparisonType[] = [
    'greater_than',
    'less_than',
    'greater_than_equal',
    'less_than_equal',
];

// Context-aware labels: "Before / After" for dates, "Mathematical" for numbers
export const getOperatorLabel = (op: string, isDate: boolean) => {
    const labels: Record<string, string> = {
        equals: 'Equals specific value',
        not_equals: 'Not equal to',
        equals_any: 'Equals any of these',
        not_equals_any: 'Not equal to any of these',
        mathematical: isDate ? 'Before / After' : 'Mathematical comparison',
        any_change: 'Any change',
        not_empty: 'Has any answer',
        is_empty: 'Is left empty',
    };
    return labels[op] || op;
};

export const getOperatorSubtitle = (
    op: string,
    isDate: boolean,
    context: ConditionContext = 'trigger'
) => {
    // Step 1 talks about the workflow running; a form field talks about showing.
    const verb = context === 'trigger' ? 'Runs' : 'Shows';
    const subtitles: Record<string, string> = {
        equals: verb + ' when the value matches exactly',
        not_equals: verb + ' when the value does not match',
        equals_any: verb + ' when value matches any selected option',
        not_equals_any: verb + ' when value does not match any selected option',
        mathematical: isDate
            ? 'Compare with before, after, on or before, etc.'
            : 'Compare with greater than, less than, etc.',
        any_change: 'Runs on every update to this field',
        not_empty: verb + ' as soon as this field is filled in',
        is_empty: verb + ' only while this field is empty',
    };
    return subtitles[op] || '';
};

// Date-aware comparison labels
export const getComparisonLabel = (ct: ComparisonType, isDate: boolean) => {
    if (isDate) {
        const dateLabels: Record<ComparisonType, string> = {
            greater_than: 'After',
            less_than: 'Before',
            greater_than_equal: 'On or after',
            less_than_equal: 'On or before',
        };
        return dateLabels[ct];
    }
    const numLabels: Record<ComparisonType, string> = {
        greater_than: 'Greater than',
        less_than: 'Less than',
        greater_than_equal: 'Greater than or equal to',
        less_than_equal: 'Less than or equal to',
    };
    return numLabels[ct];
};

export const getComparisonSubtitle = (ct: ComparisonType, isDate: boolean) => {
    if (isDate) {
        const dateSubs: Record<ComparisonType, string> = {
            greater_than: 'Triggers when the date is after the specified date',
            less_than: 'Triggers when the date is before the specified date',
            greater_than_equal: 'Triggers when the date is on or after',
            less_than_equal: 'Triggers when the date is on or before',
        };
        return dateSubs[ct];
    }
    const numSubs: Record<ComparisonType, string> = {
        greater_than: 'Triggers when value is above the threshold',
        less_than: 'Triggers when value is below the threshold',
        greater_than_equal: 'Triggers when value is at or above the threshold',
        less_than_equal: 'Triggers when value is at or below the threshold',
    };
    return numSubs[ct];
};

export const getComparisonIcon = (type: ComparisonType) => {
    switch (type) {
        case 'greater_than': return ChevronRight;
        case 'less_than': return ChevronLeft;
        case 'greater_than_equal': return ChevronsRight;
        case 'less_than_equal': return ChevronsLeft;
    }
};

export const getOperatorIcon = (operator: string) => {
    switch (operator) {
        case 'equals':
        case 'not_equals':
            return Equal;
        case 'equals_any':
        case 'not_equals_any':
            return List;
        case 'mathematical':
            return Calculator;
        case 'any_change':
            return Zap;
        case 'not_empty':
            return CircleDot;
        case 'is_empty':
            return CircleSlash;
        default:
            return Filter;
    }
};

export const getColumnIcon = (dataType: string = '') => {
    const type = dataType.toLowerCase();
    switch (type) {
        case 'text':
        case 'textarea':
            return Type;
        case 'number':
            return Hash;
        case 'select':
        case 'multiselect':
            return List;
        case 'date':
            return CalendarIcon;
        case 'email':
            return AtSign;
        case 'url':
            return Link;
        case 'attachment':
            return Columns;
        case 'created_at':
        case 'updated_at':
            return Clock;
        case 'who_did':
            return User;
        default:
            return Columns;
    }
};

export const isDateType = (dataType?: string) => {
    const t = (dataType || '').toLowerCase();
    return t === 'date' || t === 'created_at' || t === 'updated_at';
};

/**
 * Operators offered for a column, by type.
 *
 * 'visibility' swaps the trailing 'any_change' for the empty/not-empty pair,
 * because a form field has a current answer rather than a change.
 */
export const getAvailableOperators = (
    dataType: string | undefined,
    dateFormat?: string,
    context: ConditionContext = 'trigger'
): ConditionOperator[] => {
    const fallback: ConditionOperator[] = context === 'trigger'
        ? ['any_change']
        : ['not_empty', 'is_empty'];

    if (!dataType) return fallback;

    const withFallback = (ops: ConditionOperator[]): ConditionOperator[] => [...ops, ...fallback];
    const type = dataType.toLowerCase();
    const equalityOps: ConditionOperator[] = ['equals', 'not_equals', 'equals_any', 'not_equals_any'];

    switch (type) {
        case 'select':
        case 'multiselect':
            return withFallback(equalityOps);
        case 'number':
            return withFallback([...equalityOps, 'mathematical']);
        case 'date': {
            // month-only is cyclical (Jan, Feb...) — no before/after, just equals
            if ((dateFormat || 'full') === 'month-only') return withFallback(equalityOps);
            return withFallback([...equalityOps, 'mathematical']);
        }
        case 'created_at':
        case 'updated_at':
            return withFallback([...equalityOps, 'mathematical']);
        case 'who_did':
        case 'created_by':
        case 'updated_by':
            return withFallback(equalityOps);
        case 'text':
        case 'textarea':
        case 'email':
        case 'url':
            return withFallback(equalityOps);
        case 'attachment':
            return fallback;
        default:
            return fallback;
    }
};

/** Operators that need no value input. */
export const operatorTakesNoValue = (op?: ConditionOperator) =>
    op === 'is_empty' || op === 'not_empty' || op === 'any_change';

/** Operators whose value is a list. */
export const operatorTakesMultipleValues = (op?: ConditionOperator) =>
    op === 'equals_any' || op === 'not_equals_any';

/** Univer cells arrive as { v } / { m }; unwrap to something comparable. */
export const normalizeConditionValue = (raw: unknown): string | null => {
    if (raw === null || raw === undefined) return null;
    if (Array.isArray(raw)) {
        return raw.length ? raw.map(v => String(normalizeConditionValue(v) ?? '')).join(', ') : null;
    }
    if (typeof raw === 'object') {
        const cell = raw as Record<string, unknown>;
        if ('v' in cell || 'm' in cell) {
            const inner = cell.v ?? cell.m;
            return inner === null || inner === undefined ? null : String(inner);
        }
        return null;
    }
    const str = String(raw);
    return str === '' ? null : str;
};

export interface ConditionLike {
    operator?: ConditionOperator;
    comparisonType?: ComparisonType;
    value?: any;
}

/**
 * Mirrors matchesFieldChangeCondition in workflow-trigger-service.ts, but reads
 * the answer currently in the form instead of the new value of a change.
 * An absent operator means 'equals' — that is what the original two-field
 * { fieldId, value } shape meant.
 */
export const evaluateCondition = (condition: ConditionLike, rawActual: unknown): boolean => {
    const actual = normalizeConditionValue(rawActual);
    const operator = condition.operator || 'equals';

    switch (operator) {
        case 'equals':
            return String(actual ?? '') === String(condition.value ?? '');
        case 'not_equals':
            return String(actual ?? '') !== String(condition.value ?? '');
        case 'equals_any': {
            if (!Array.isArray(condition.value) || condition.value.length === 0) return false;
            const normalized = String(actual ?? '');
            return condition.value.some((v: any) => String(v ?? '') === normalized);
        }
        case 'not_equals_any': {
            if (!Array.isArray(condition.value) || condition.value.length === 0) return true;
            const normalized = String(actual ?? '');
            return !condition.value.some((v: any) => String(v ?? '') === normalized);
        }
        case 'not_empty':
            return actual !== null && actual !== '';
        case 'is_empty':
            return actual === null || actual === '';
        case 'any_change':
            // Meaningless for a form answer; treat as "answered at all".
            return actual !== null && actual !== '';
        case 'mathematical': {
            if (condition.value === undefined || condition.value === null || actual === null) return false;
            const ct = condition.comparisonType || 'greater_than';

            // Try date comparison first, exactly as the trigger matcher does.
            const actualDate = new Date(String(actual));
            const targetDate = new Date(String(condition.value));
            if (!isNaN(actualDate.getTime()) && !isNaN(targetDate.getTime())) {
                switch (ct) {
                    case 'greater_than': return actualDate.getTime() > targetDate.getTime();
                    case 'less_than': return actualDate.getTime() < targetDate.getTime();
                    case 'greater_than_equal': return actualDate.getTime() >= targetDate.getTime();
                    case 'less_than_equal': return actualDate.getTime() <= targetDate.getTime();
                }
            }

            const numActual = Number(actual);
            const numTarget = Number(condition.value);
            if (isNaN(numActual) || isNaN(numTarget)) return false;
            switch (ct) {
                case 'greater_than': return numActual > numTarget;
                case 'less_than': return numActual < numTarget;
                case 'greater_than_equal': return numActual >= numTarget;
                case 'less_than_equal': return numActual <= numTarget;
                default: return false;
            }
        }
        default:
            return false;
    }
};

/** Short phrasing for the rule chip: `is Yes`, `is any of A, B`, `is after 2026-01-01`. */
export const describeCondition = (condition: ConditionLike, isDate = false): string => {
    const operator = condition.operator || 'equals';
    const list = Array.isArray(condition.value) ? condition.value.join(', ') : String(condition.value ?? '');

    switch (operator) {
        case 'equals': return 'is ' + (list || '...');
        case 'not_equals': return 'is not ' + (list || '...');
        case 'equals_any': return 'is any of ' + (list || '...');
        case 'not_equals_any': return 'is none of ' + (list || '...');
        case 'is_empty': return 'is empty';
        case 'not_empty': return 'has any answer';
        case 'any_change': return 'has any answer';
        case 'mathematical': {
            const ct = condition.comparisonType || 'greater_than';
            return 'is ' + getComparisonLabel(ct, isDate).toLowerCase() + ' ' + (list || '...');
        }
        default: return '';
    }
};
