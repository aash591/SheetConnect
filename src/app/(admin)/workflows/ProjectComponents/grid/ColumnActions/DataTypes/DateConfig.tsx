import { ModalField, ModalLabel } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import {
    CustomDropdown,
    CustomDropdownContent,
    CustomDropdownItem,
    CustomDropdownSeparator,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { Calendar, Clock, GripVertical, Plus, RefreshCcw, Settings2, Trash2, X, ChevronDown } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import {
    DndContext,
    closestCenter,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
    DragEndEvent,
} from '@dnd-kit/core';
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    verticalListSortingStrategy,
    useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

export type DateFormat = 'full' | 'month-year' | 'month-only' | 'year-only' | 'date-with-time' | 'time-only';

export interface DateValidationOptions {
    startYear?: number;
    endYear?: number;
}

/**
 * Get human-readable validation rules for date field
 * Used to display feedback below the date input
 */
export const getDateValidationRules = (options?: DateValidationOptions): string[] => {
    if (!options) return [];

    const rules: string[] = [];

    if (options.startYear !== undefined && options.endYear !== undefined) {
        rules.push(`Year range: ${options.startYear} - ${options.endYear}`);
    } else if (options.startYear !== undefined) {
        rules.push(`From year ${options.startYear} onwards`);
    } else if (options.endYear !== undefined) {
        rules.push(`Up to year ${options.endYear}`);
    }

    return rules;
};

/**
 * Get validation feedback for a selected date value
 * Returns color-coded messages based on whether the date is within the configured range
 */
export const getDateValidationFeedback = (
    dateValue: string | Date | undefined,
    options?: DateValidationOptions
): { text: string; color: string }[] => {
    if (!options || !dateValue) return [];

    const messages: { text: string; color: string }[] = [];

    let year: number | undefined;
    try {
        const date = typeof dateValue === 'string' ? new Date(dateValue) : dateValue;
        if (!isNaN(date.getTime())) {
            year = date.getFullYear();
        }
    } catch {
        return [];
    }

    if (year === undefined) return [];

    if (options.startYear !== undefined && year < options.startYear) {
        messages.push({
            text: `Year must be ${options.startYear} or above`,
            color: 'text-status-amber'
        });
    }

    if (options.endYear !== undefined && year > options.endYear) {
        messages.push({
            text: `Year must be ${options.endYear} or below`,
            color: 'text-status-red'
        });
    }

    return messages;
};

export const DATE_FORMAT_OPTIONS: { value: DateFormat; label: string; description: string }[] = [
    { value: 'full', label: 'Full Date', description: 'Day, Month, Year (e.g., 15 Jan 2025)' },
    { value: 'date-with-time', label: 'Date & Time', description: 'Date and Time (e.g., 15 Jan 2025 10:30 AM)' },
    { value: 'time-only', label: 'Time Only', description: 'Time with AM/PM (e.g., 10:30 AM)' },
    { value: 'month-year', label: 'Month & Year', description: 'Month and Year only (e.g., Jan 2025)' },
    { value: 'month-only', label: 'Month Only', description: 'Month only (e.g., January)' },
    { value: 'year-only', label: 'Year Only', description: 'Year only (e.g., 2025)' },
];

type DateSegmentType = 'day' | 'weekday' | 'month' | 'year' | 'hour' | 'minute' | 'period';

interface DateBuilderSegment {
    id: string;
    type: DateSegmentType;
    format: string;
    /** Legacy per-segment separator used only for reading old configs. */
    separator: string;
}

interface SegmentOption {
    value: string;
    label: string;
}

interface DateConfigProps {
    initialConfig?: Record<string, any>;
}

const PART_OPTIONS: Record<DateSegmentType, SegmentOption[]> = {
    day: [
        { value: 'd', label: '1 (Day)' },
        { value: 'dd', label: '01 (Day)' },
    ],
    weekday: [
        { value: 'EEE', label: 'Sun (Short Day)' },
        { value: 'EEEE', label: 'Sunday (Full Day)' },
    ],
    month: [
        { value: 'M', label: '9 (Month)' },
        { value: 'MM', label: '09 (Month)' },
        { value: 'MMM', label: 'Sep (Short Month)' },
        { value: 'MMMM', label: 'September (Full Month)' },
    ],
    year: [
        { value: 'yy', label: '96 (Short Year)' },
        { value: 'yyyy', label: '1996 (Full Year)' },
    ],
    hour: [
        { value: 'h', label: '1 (12h)' },
        { value: 'hh', label: '01 (12h)' },
        { value: 'H', label: '1 (24h)' },
        { value: 'HH', label: '01 (24h)' },
    ],
    minute: [
        { value: 'mm', label: '30 (Minute)' },
    ],
    period: [
        { value: 'a', label: 'AM/PM' },
    ],
};

const SEPARATOR_OPTIONS: SegmentOption[] = [
    { value: ' ', label: 'Space' },
    { value: '-', label: 'Dash ( - )' },
    { value: '/', label: 'Slash ( / )' },
    { value: '.', label: 'Dot ( . )' },
];
const DEFAULT_SEPARATOR = ' ';

const DEFAULT_FORMAT_FOR_TYPE: Record<DateSegmentType, string> = {
    day: 'dd',
    weekday: 'EEE',
    month: 'MMM',
    year: 'yyyy',
    hour: 'hh',
    minute: 'mm',
    period: 'a',
};

const TOKEN_TO_TYPE: Record<string, DateSegmentType> = {
    d: 'day',
    dd: 'day',
    EEE: 'weekday',
    EEEE: 'weekday',
    M: 'month',
    MM: 'month',
    MMM: 'month',
    MMMM: 'month',
    yy: 'year',
    yyyy: 'year',
    h: 'hour',
    hh: 'hour',
    H: 'hour',
    HH: 'hour',
    mm: 'minute',
    a: 'period',
};

const SORTED_TOKENS = Object.keys(TOKEN_TO_TYPE).sort((a, b) => b.length - a.length);
const SEGMENT_TYPE_OPTIONS: Array<{ type: DateSegmentType; label: string }> = [
    { type: 'day', label: 'Day' },
    { type: 'weekday', label: 'Weekday' },
    { type: 'month', label: 'Month' },
    { type: 'year', label: 'Year' },
    { type: 'hour', label: 'Hour' },
    { type: 'minute', label: 'Minute' },
    { type: 'period', label: 'AM/PM' },
];
const DATE_SEGMENT_TYPES: DateSegmentType[] = ['day', 'weekday', 'month', 'year'];
const TIME_SEGMENT_TYPES: DateSegmentType[] = ['hour', 'minute', 'period'];

interface PresetPatternItem {
    type: DateSegmentType;
    format: string;
}

const PRESET_PATTERNS: Array<{
    id: string;
    label: string;
    separator?: string;
    pattern: PresetPatternItem[];
}> = [
        {
            id: 'day-month-short',
            label: '15-Jan',
            separator: '-',
            pattern: [
                { type: 'day', format: 'dd' },
                { type: 'month', format: 'MMM' },
            ],
        },
        {
            id: 'day-month-slash',
            label: '15/Jan',
            separator: '/',
            pattern: [
                { type: 'day', format: 'dd' },
                { type: 'month', format: 'MMM' },
            ],
        },
        {
            id: 'day-month-space',
            label: '15 Jan',
            separator: ' ',
            pattern: [
                { type: 'day', format: 'dd' },
                { type: 'month', format: 'MMM' },
            ],
        },
        {
            id: 'month-day',
            label: 'Jan 15',
            separator: ' ',
            pattern: [
                { type: 'month', format: 'MMM' },
                { type: 'day', format: 'dd' },
            ],
        },
        {
            id: 'month-day-numeric',
            label: '01/15/1996',
            separator: '/',
            pattern: [
                { type: 'month', format: 'MM' },
                { type: 'day', format: 'dd' },
                { type: 'year', format: 'yyyy' },
            ],
        },
        {
            id: 'standard-eu',
            label: '15 Jan 2025',
            separator: ' ',
            pattern: [
                { type: 'day', format: 'dd' },
                { type: 'month', format: 'MMM' },
                { type: 'year', format: 'yyyy' },
            ],
        },
        {
            id: 'standard-iso',
            label: '1996-09-01',
            separator: '-',
            pattern: [
                { type: 'year', format: 'yyyy' },
                { type: 'month', format: 'MM' },
                { type: 'day', format: 'dd' },
            ],
        },
        {
            id: 'full-datetime',
            label: '15 Jan 2025, 10:30 AM',
            separator: ' ',
            pattern: [
                { type: 'day', format: 'dd' },
                { type: 'month', format: 'MMM' },
                { type: 'year', format: 'yyyy' },
                { type: 'hour', format: 'hh' },
                { type: 'minute', format: 'mm' },
                { type: 'period', format: 'a' },
            ],
        },
    ];

const createSegment = (type: DateSegmentType, format?: string, separator?: string): DateBuilderSegment => ({
    id: `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    format: format ?? DEFAULT_FORMAT_FOR_TYPE[type],
    separator: separator ?? DEFAULT_SEPARATOR,
});

const buildSegments = (pattern: PresetPatternItem[]): DateBuilderSegment[] => {
    return pattern.map((item) => createSegment(item.type, item.format));
};

const getSegmentsForLegacyFormat = (dateFormat?: string): DateBuilderSegment[] => {
    switch (dateFormat) {
        case 'month-year':
            return buildSegments([
                { type: 'month', format: 'MMM' },
                { type: 'year', format: 'yyyy' },
            ]);
        case 'month-only':
            return buildSegments([{ type: 'month', format: 'MMMM' }]);
        case 'year-only':
            return buildSegments([{ type: 'year', format: 'yyyy' }]);
        case 'time-only':
            return buildSegments([
                { type: 'hour', format: 'hh' },
                { type: 'minute', format: 'mm' },
                { type: 'period', format: 'a' },
            ]);
        case 'date-with-time':
            return buildSegments(PRESET_PATTERNS.find((preset) => preset.id === 'full-datetime')!.pattern);
        default:
            return buildSegments([
                { type: 'day', format: 'dd' },
                { type: 'month', format: 'MMM' },
                { type: 'year', format: 'yyyy' },
            ]);
    }
};

const isTimeSegmentType = (type: DateSegmentType): boolean => {
    return type === 'hour' || type === 'minute' || type === 'period';
};

const getSeparatorBetweenSegments = (
    segments: DateBuilderSegment[],
    index: number,
    separator: string
): string => {
    const current = segments[index];
    const next = segments[index + 1];

    if (!current || !next) return '';
    if (current.type === 'hour' && next.type === 'minute') return ':';
    if (next.type === 'period') return ' ';
    if (isTimeSegmentType(current.type) || isTimeSegmentType(next.type)) return ' ';
    return separator || DEFAULT_SEPARATOR;
};

const buildPatternFromSegments = (segments: DateBuilderSegment[], separator: string): string => {
    return segments
        .map((segment, index) => {
            const sep = getSeparatorBetweenSegments(segments, index, separator);
            return segment.format + sep;
        })
        .join('');
};

const serializeSegments = (segments: DateBuilderSegment[], separator: string): DateBuilderSegment[] => {
    return segments.map((segment, index) => ({
        ...segment,
        separator: getSeparatorBetweenSegments(segments, index, separator),
    }));
};

const parseCustomPattern = (pattern: string): DateBuilderSegment[] => {
    if (!pattern.trim()) return [];

    // First pass: extract tokens and literals in order
    const parts: Array<{ isToken: boolean; value: string; type?: DateSegmentType }> = [];
    let index = 0;

    while (index < pattern.length) {
        const token = SORTED_TOKENS.find((candidate) => pattern.startsWith(candidate, index));
        if (token) {
            parts.push({ isToken: true, value: token, type: TOKEN_TO_TYPE[token] });
            index += token.length;
            continue;
        }

        let literal = pattern[index];
        index += 1;

        while (index < pattern.length && !SORTED_TOKENS.some((candidate) => pattern.startsWith(candidate, index))) {
            literal += pattern[index];
            index += 1;
        }

        parts.push({ isToken: false, value: literal });
    }

    // Second pass: attach following literals as separators on their preceding token
    const segments: DateBuilderSegment[] = [];
    for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (!part.isToken || !part.type) continue;

        let separator = ' ';
        // If next part is a literal, use it as this segment's separator
        if (i + 1 < parts.length && !parts[i + 1].isToken) {
            separator = parts[i + 1].value;
            i++; // skip the literal
        }

        segments.push(createSegment(part.type, part.value, separator));
    }

    return segments;
};

const isValidSegmentType = (value: unknown): value is DateSegmentType => {
    return value === 'day' || value === 'weekday' || value === 'month' || value === 'year' || value === 'hour' || value === 'minute' || value === 'period';
};

const normalizeSegmentFromConfig = (raw: any): DateBuilderSegment | null => {
    if (!raw || typeof raw !== 'object') return null;

    const rawType = raw.type as unknown;

    if (!isValidSegmentType(rawType)) {
        return null;
    }

    const options = PART_OPTIONS[rawType];
    const hasToken = options.some((option: SegmentOption) => option.value === raw.format);
    const fallbackToken = DEFAULT_FORMAT_FOR_TYPE[rawType];
    const separator = typeof raw.separator === 'string' ? raw.separator : ' ';

    return createSegment(rawType, hasToken ? raw.format : fallbackToken, separator);
};

const resolveInitialSegments = (initialConfig: Record<string, any>): DateBuilderSegment[] => {
    if (Array.isArray(initialConfig.dateFormatBuilder)) {
        const fromBuilder = initialConfig.dateFormatBuilder
            .map((segment: any) => normalizeSegmentFromConfig(segment))
            .filter((segment: DateBuilderSegment | null): segment is DateBuilderSegment => segment !== null);

        if (fromBuilder.length > 0) {
            return fromBuilder;
        }
    }

    if (typeof initialConfig.customDateFormat === 'string' && initialConfig.customDateFormat.trim()) {
        const parsed = parseCustomPattern(initialConfig.customDateFormat.trim());
        if (parsed.length > 0) {
            return parsed;
        }
    }

    return getSegmentsForLegacyFormat(initialConfig.dateFormat);
};

const inferGlobalSeparator = (segments: DateBuilderSegment[]): string => {
    const candidates = segments
        .flatMap((segment, index) => {
            const next = segments[index + 1];
            if (!next) return [];
            if (isTimeSegmentType(segment.type) || isTimeSegmentType(next.type)) return [];
            return [segment.separator];
        })
        .filter((candidate): candidate is string => (
            typeof candidate === 'string'
            && SEPARATOR_OPTIONS.some((option) => option.value === candidate)
        ));

    if (candidates.length === 0) return DEFAULT_SEPARATOR;

    const counts = new Map<string, number>();
    for (const candidate of candidates) {
        counts.set(candidate, (counts.get(candidate) ?? 0) + 1);
    }

    return candidates.reduce((best, candidate) => (
        (counts.get(candidate) ?? 0) > (counts.get(best) ?? 0) ? candidate : best
    ), candidates[0]);
};

const resolveInitialSeparator = (
    initialConfig: Record<string, any>,
    segments: DateBuilderSegment[] = resolveInitialSegments(initialConfig)
): string => {
    if (
        typeof initialConfig.dateSeparator === 'string'
        && SEPARATOR_OPTIONS.some((option) => option.value === initialConfig.dateSeparator)
    ) {
        return initialConfig.dateSeparator;
    }

    return inferGlobalSeparator(segments);
};

const deriveLegacyDateFormat = (segments: DateBuilderSegment[]): DateFormat => {
    const types = new Set<DateSegmentType>(segments.map((segment) => segment.type));

    const hasDateParts = types.has('day') || types.has('month') || types.has('year');
    const hasTimeParts = types.has('hour') || types.has('minute') || types.has('period');

    if (hasTimeParts && !hasDateParts) return 'time-only';
    if (hasTimeParts && hasDateParts) return 'date-with-time';

    const hasDay = types.has('day');
    const hasMonth = types.has('month');
    const hasYear = types.has('year');

    if (hasMonth && hasYear && !hasDay) return 'month-year';
    if (hasMonth && !hasYear && !hasDay) return 'month-only';
    if (hasYear && !hasMonth && !hasDay) return 'year-only';

    return 'full';
};

// Helper to format 24h time to 12h format with AM/PM
const formatTime12h = (time24: string): string => {
    const [hours, minutes] = time24.split(':').map(Number);
    const period = hours >= 12 ? 'PM' : 'AM';
    const hour12 = hours === 0 ? 12 : hours > 12 ? hours - 12 : hours;
    return `${hour12}:${String(minutes).padStart(2, '0')} ${period}`;
};

const getInitialStartYear = (config: Record<string, any>): number | undefined => {
    return config.startYear ?? config.dateValidation?.startYear;
};

const getInitialEndYear = (config: Record<string, any>): number | undefined => {
    return config.endYear ?? config.dateValidation?.endYear;
};

const getInitialStartTime = (config: Record<string, any>): string | undefined => {
    return config.startTime ?? config.timeValidation?.startTime;
};

const getInitialEndTime = (config: Record<string, any>): string | undefined => {
    return config.endTime ?? config.timeValidation?.endTime;
};

interface SortableSegmentItemProps {
    segment: DateBuilderSegment;
    index: number;
    segmentsLength: number;
    availableTypeOptions: DateSegmentType[];
    updateSegmentType: (index: number, type: DateSegmentType) => void;
    updateSegmentFormat: (index: number, format: string) => void;
    removeSegment: (index: number) => void;
    getTypeIcon: (type: DateSegmentType) => React.ReactNode;
}

const SortableSegmentItem = ({
    segment,
    index,
    segmentsLength,
    availableTypeOptions,
    updateSegmentType,
    updateSegmentFormat,
    removeSegment,
    getTypeIcon,
}: SortableSegmentItemProps) => {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: segment.id });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        zIndex: isDragging ? 10 : 1,
        opacity: isDragging ? 0.8 : 1,
    };

    return (
        <div
            ref={setNodeRef}
            style={style}
            className={cn(
                "group bg-card rounded-lg border border-slate-200 shadow-sm p-2 flex items-center gap-2 transition-all hover:border-slate-300 hover:shadow-md",
                isDragging && "shadow-lg scale-[1.02] border-primary/50 relative z-50"
            )}
        >
            <div
                {...attributes}
                {...listeners}
                className="cursor-grab text-slate-300 hover:text-slate-500 hidden sm:block active:cursor-grabbing outline-none touch-none"
            >
                <GripVertical className="w-4 h-4" />
            </div>

            <div className="flex-1 min-w-0 flex items-center gap-2">
                {/* Type selector */}
                <div className="relative shrink-0 w-[100px] sm:w-[120px]" onPointerDown={(e) => e.stopPropagation()}>
                    <CustomDropdown
                        matchWidth={false}
                        className="w-full"
                        trigger={
                            <div className="w-full h-8 pl-8 pr-2 text-xs font-medium border border-slate-200 shadow-sm ring-0 focus:ring-0 bg-slate-50 hover:bg-slate-100 transition-colors flex items-center justify-between rounded-md cursor-pointer select-none">
                                <span className="capitalize">{segment.type}</span>
                                <div className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                                    {getTypeIcon(segment.type)}
                                </div>
                                <ChevronDown className="w-3 h-3 text-slate-400 opacity-50" />
                            </div>
                        }
                    >
                        <CustomDropdownContent className="w-[140px]">
                            {DATE_SEGMENT_TYPES
                                .filter((type) => availableTypeOptions.includes(type))
                                .map((type) => (
                                    <CustomDropdownItem key={type} onClick={() => updateSegmentType(index, type)}>
                                        {SEGMENT_TYPE_OPTIONS.find((option) => option.type === type)?.label || type}
                                    </CustomDropdownItem>
                                ))}
                            {DATE_SEGMENT_TYPES.some((type) => availableTypeOptions.includes(type))
                                && TIME_SEGMENT_TYPES.some((type) => availableTypeOptions.includes(type)) && (
                                    <CustomDropdownSeparator />
                                )}
                            {TIME_SEGMENT_TYPES
                                .filter((type) => availableTypeOptions.includes(type))
                                .map((type) => (
                                    <CustomDropdownItem key={type} onClick={() => updateSegmentType(index, type)}>
                                        {SEGMENT_TYPE_OPTIONS.find((option) => option.type === type)?.label || type}
                                    </CustomDropdownItem>
                                ))}
                        </CustomDropdownContent>
                    </CustomDropdown>
                </div>

                {/* Format selector */}
                <div className="relative flex-1 min-w-0" onPointerDown={(e) => e.stopPropagation()}>
                    <CustomDropdown
                        matchWidth={false}
                        className="w-full"
                        trigger={
                            <div className="w-full h-8 px-2 text-xs font-medium border border-slate-200 shadow-sm ring-0 focus:ring-0 bg-slate-50 hover:bg-slate-100 text-slate-700 font-mono text-left flex items-center justify-between cursor-pointer select-none rounded-md transition-colors">
                                <span className="truncate flex-1">
                                    {PART_OPTIONS[segment.type].find(o => o.value === segment.format)?.label || segment.format}
                                </span>
                                <ChevronDown className="w-3 h-3 text-slate-400 opacity-50 ml-1 flex-shrink-0" />
                            </div>
                        }
                    >
                        <CustomDropdownContent className="w-[180px]">
                            {PART_OPTIONS[segment.type].map((option) => (
                                <CustomDropdownItem
                                    key={`${segment.type}-${option.value}`}
                                    onClick={() => updateSegmentFormat(index, option.value)}
                                >
                                    {option.label}
                                </CustomDropdownItem>
                            ))}
                        </CustomDropdownContent>
                    </CustomDropdown>
                </div>

            </div>

            <div className="flex items-center gap-1 pl-1 border-l border-slate-100">
                <button
                    type="button"
                    onClick={() => removeSegment(index)}
                    disabled={segmentsLength <= 1}
                    className="p-1.5 text-slate-400 hover:text-status-red hover:bg-red-50 rounded-md transition-all disabled:opacity-30"
                >
                    <Trash2 className="w-3.5 h-3.5" />
                </button>
            </div>
        </div>
    );
};

export const DateConfig = forwardRef<{ getConfig: () => any }, DateConfigProps>(({ initialConfig = {} }, ref) => {
    const [segments, setSegments] = useState<DateBuilderSegment[]>(() => resolveInitialSegments(initialConfig));
    const [separator, setSeparator] = useState<string>(() => resolveInitialSeparator(initialConfig));
    const [startYear, setStartYear] = useState<number | undefined>(getInitialStartYear(initialConfig));
    const [endYear, setEndYear] = useState<number | undefined>(getInitialEndYear(initialConfig));
    const [startTime, setStartTime] = useState<string | undefined>(getInitialStartTime(initialConfig));
    const [endTime, setEndTime] = useState<string | undefined>(getInitialEndTime(initialConfig));
    const [isBuilderOpen, setIsBuilderOpen] = useState(false);

    const sensors = useSensors(
        useSensor(PointerSensor),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        })
    );

    // Use JSON comparison to avoid re-initializing state on every render
    // when parent creates a new object reference for the same config data
    const initialConfigJson = useMemo(() => JSON.stringify(initialConfig), [initialConfig]);

    const [appliedConfigJson, setAppliedConfigJson] = useState(initialConfigJson);

    // Re-initialize when the incoming config actually changes, during render rather than
    // in an effect so the reset lands in the same pass
    if (appliedConfigJson !== initialConfigJson) {
        const config = JSON.parse(initialConfigJson);
        const nextSegments = resolveInitialSegments(config);
        setAppliedConfigJson(initialConfigJson);
        setSegments(nextSegments);
        setSeparator(resolveInitialSeparator(config, nextSegments));
        setStartYear(getInitialStartYear(config));
        setEndYear(getInitialEndYear(config));
        setStartTime(getInitialStartTime(config));
        setEndTime(getInitialEndTime(config));
    }

    const formatPattern = useMemo(() => buildPatternFromSegments(segments, separator), [segments, separator]);
    const derivedDateFormat = useMemo<DateFormat>(() => deriveLegacyDateFormat(segments), [segments]);
    const usedSegmentTypes = useMemo(() => new Set<DateSegmentType>(segments.map((segment) => segment.type)), [segments]);
    const addableSegmentTypes = useMemo(
        () => SEGMENT_TYPE_OPTIONS.filter(({ type }) => !usedSegmentTypes.has(type)),
        [usedSegmentTypes]
    );

    const previewDate = useMemo(() => new Date(1996, 8, 1, 13, 30), []);

    const previewText = useMemo(() => {
        if (!formatPattern.trim()) {
            return 'Configuration incomplete';
        }

        try {
            return format(previewDate, formatPattern);
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
        } catch (e) {
            return 'Invalid format pattern';
        }
    }, [formatPattern, previewDate]);

    useImperativeHandle(ref, () => ({
        getConfig: () => ({
            dateFormat: derivedDateFormat,
            customDateFormat: formatPattern,
            dateFormatBuilder: serializeSegments(segments, separator).map(({ type, format, separator }) => ({ type, format, separator })),
            dateSeparator: separator,
            // Use flat keys to match the DB storage format.
            // The API route's buildConfigFromBody() flattens nested objects,
            // so storing them flat here avoids a round-trip mismatch.
            startYear,
            endYear,
            startTime,
            endTime,
        })
    }), [derivedDateFormat, formatPattern, segments, separator, startYear, endYear, startTime, endTime]);

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;

        if (over && active.id !== over.id) {
            setSegments((items) => {
                const oldIndex = items.findIndex((item) => item.id === active.id);
                const newIndex = items.findIndex((item) => item.id === over.id);
                return arrayMove(items, oldIndex, newIndex);
            });
        }
    };

    const addSegment = (type: DateSegmentType) => {
        setSegments((prev) => {
            if (prev.some((segment) => segment.type === type)) return prev;
            return [...prev, createSegment(type)];
        });
    };

    const removeSegment = (index: number) => {
        if (segments.length <= 1) return;
        setSegments((prev) => prev.filter((_, itemIndex) => itemIndex !== index));
    };

    const updateSegmentType = (index: number, type: DateSegmentType) => {
        setSegments((prev) => {
            if (prev.some((segment, itemIndex) => itemIndex !== index && segment.type === type)) {
                return prev;
            }

            return prev.map((segment, itemIndex) => {
                if (itemIndex !== index) return segment;
                return {
                    ...segment,
                    type,
                    format: DEFAULT_FORMAT_FOR_TYPE[type],
                };
            });
        });
    };

    const updateSegmentFormat = (index: number, nextFormat: string) => {
        setSegments((prev) => prev.map((segment, itemIndex) => {
            if (itemIndex !== index) return segment;
            return { ...segment, format: nextFormat };
        }));
    };

    const applyPreset = (presetId: string) => {
        const preset = PRESET_PATTERNS.find((item) => item.id === presetId);
        if (!preset) return;

        setSegments(buildSegments(preset.pattern));
        setSeparator(preset.separator ?? DEFAULT_SEPARATOR);
        // Auto-close builder if it was open to show the preset took effect
        if (isBuilderOpen) setIsBuilderOpen(false);
    };

    const showYearRange = derivedDateFormat !== 'month-only' && derivedDateFormat !== 'time-only';
    const showTimeRange = derivedDateFormat === 'time-only' || derivedDateFormat === 'date-with-time';

    const getTypeIcon = (type: DateSegmentType) => {
        switch (type) {
            case 'day': return <Calendar className="w-3.5 h-3.5" />;
            case 'weekday': return <Calendar className="w-3.5 h-3.5" />;
            case 'month': return <Calendar className="w-3.5 h-3.5" />;
            case 'year': return <Calendar className="w-3.5 h-3.5" />;
            case 'hour':
            case 'minute':
            case 'period': return <Clock className="w-3.5 h-3.5" />;
            default: return null;
        }
    };

    const showSeparatorSelector = segments.length > 1 && segments.some((segment) => !isTimeSegmentType(segment.type));

    // Build preset pattern string for comparison
    const getPresetPattern = (preset: typeof PRESET_PATTERNS[number]) => {
        return buildPatternFromSegments(
            buildSegments(preset.pattern),
            preset.separator ?? DEFAULT_SEPARATOR
        );
    };

    return (
        <div className="space-y-6">
            {/* Live Preview Card */}
            <div className="rounded-xl border border-slate-200 bg-gradient-to-br from-card to-slate-50 shadow-sm overflow-hidden">
                <div className="p-4 sm:p-5 flex flex-col items-center justify-center text-center space-y-1">
                    <span className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-1">Preview</span>
                    <div className="text-2xl sm:text-3xl font-bold text-slate-800 tracking-tight">
                        {previewText}
                    </div>
                    <div className="text-xs font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 mt-2">
                        {formatPattern || 'No format selected'}
                    </div>
                </div>
            </div>

            {/* Quick Presets */}
            <div className="space-y-3">
                <div className="flex items-center justify-between">
                    <ModalLabel>Quick Presets</ModalLabel>
                </div>
                <div className="flex flex-wrap gap-2">
                    {PRESET_PATTERNS.map((preset) => {
                        const presetPattern = getPresetPattern(preset);
                        const isActive = formatPattern === presetPattern;
                        // Use 01 Sep 1996 for preset examples as requested
                        const exampleDate = new Date(1996, 8, 1, 13, 30);

                        return (
                            <button
                                key={preset.id}
                                type="button"
                                onClick={() => applyPreset(preset.id)}
                                className={cn(
                                    "px-3 py-1.5 rounded-full border text-xs font-medium transition-all",
                                    isActive
                                        ? "bg-primary text-primary-foreground border-primary"
                                        : "bg-card text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                                )}
                            >
                                {format(exampleDate, presetPattern)}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Config Sections */}
            <div className="space-y-4">
                <div className="flex items-center justify-between border-t border-slate-100 pt-4">
                    <button
                        type="button"
                        onClick={() => setIsBuilderOpen(!isBuilderOpen)}
                        className="flex items-center gap-2 text-sm font-medium text-slate-700 hover:text-primary transition-colors"
                    >
                        <Settings2 className="w-4 h-4" />
                        {isBuilderOpen ? 'Hide Format Builder' : 'Customize Format'}
                    </button>

                    {!isBuilderOpen && (
                        <button
                            type="button"
                            onClick={() => {
                                setSegments(getSegmentsForLegacyFormat('full'));
                                setSeparator(DEFAULT_SEPARATOR);
                            }}
                            className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1"
                        >
                            <RefreshCcw className="w-3 h-3" />
                            Reset to Default
                        </button>
                    )}
                </div>

                <div
                    className={cn(
                        "grid transition-all duration-200 ease-in-out",
                        isBuilderOpen ? "grid-rows-[1fr] opacity-100 mt-4" : "grid-rows-[0fr] opacity-0 mt-0"
                    )}
                >
                    <div className="overflow-hidden min-h-0">
                        <div className="bg-slate-50/50 rounded-xl border border-slate-200 p-3 space-y-3">
                            <DndContext
                                sensors={sensors}
                                collisionDetection={closestCenter}
                                onDragEnd={handleDragEnd}
                            >
                                <SortableContext
                                    items={segments.map(s => s.id)}
                                    strategy={verticalListSortingStrategy}
                                >
                                    <div className="space-y-2">
                                        {segments.map((segment, index) => (
                                            <SortableSegmentItem
                                                key={segment.id}
                                                segment={segment}
                                                index={index}
                                                segmentsLength={segments.length}
                                                availableTypeOptions={SEGMENT_TYPE_OPTIONS
                                                    .map(({ type }) => type)
                                                    .filter((type) => type === segment.type || !segments.some((item, itemIndex) => itemIndex !== index && item.type === type))}
                                                updateSegmentType={updateSegmentType}
                                                updateSegmentFormat={updateSegmentFormat}
                                                removeSegment={removeSegment}
                                                getTypeIcon={getTypeIcon}
                                            />
                                        ))}
                                    </div>
                                </SortableContext>
                            </DndContext>

                            {showSeparatorSelector && (
                                <div className="rounded-lg border border-slate-200 bg-card/80 px-3 py-2.5 flex items-center justify-between gap-3">
                                    <div>
                                        <p className="text-sm font-medium text-slate-700">Separator</p>
                                        <p className="text-xs text-slate-500">
                                            Applied between date parts. Time stays in standard format.
                                        </p>
                                    </div>

                                    <div className="shrink-0 w-[140px]" onPointerDown={(e) => e.stopPropagation()}>
                                        <CustomDropdown
                                            matchWidth={false}
                                            className="w-full"
                                            trigger={
                                                <div className="w-full h-9 px-3 text-sm font-medium border border-slate-200 shadow-sm ring-0 focus:ring-0 bg-slate-50 hover:bg-slate-100 transition-colors flex items-center justify-between rounded-md cursor-pointer select-none">
                                                    <span>{SEPARATOR_OPTIONS.find((option) => option.value === separator)?.label || separator}</span>
                                                    <ChevronDown className="w-3 h-3 text-slate-400 opacity-50" />
                                                </div>
                                            }
                                        >
                                            <CustomDropdownContent className="w-[150px]">
                                                {SEPARATOR_OPTIONS.map((option) => (
                                                    <CustomDropdownItem
                                                        key={option.value}
                                                        onClick={() => setSeparator(option.value)}
                                                    >
                                                        {option.label}
                                                    </CustomDropdownItem>
                                                ))}
                                            </CustomDropdownContent>
                                        </CustomDropdown>
                                    </div>
                                </div>
                            )}

                            <div className="flex flex-wrap gap-2 pt-2">
                                {addableSegmentTypes.map(({ type, label }) => (
                                    <button
                                        key={type}
                                        type="button"
                                        onClick={() => addSegment(type)}
                                        className="px-3 py-1.5 rounded-md bg-card border border-slate-200 text-xs font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50 transition-all shadow-sm"
                                    >
                                        {`+ ${label}`}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {showYearRange && (
                <ModalField>
                    <ModalLabel>Year Range (Optional)</ModalLabel>
                    <div className="grid grid-cols-2 gap-3">
                        <Input
                            type="number"
                            value={startYear ?? ''}
                            onChange={(e) => {
                                const value = e.target.value;
                                setStartYear(value ? parseInt(value, 10) : undefined);
                            }}
                            placeholder="Start year"
                            className="h-9"
                        />
                        <Input
                            type="number"
                            value={endYear ?? ''}
                            onChange={(e) => {
                                const value = e.target.value;
                                setEndYear(value ? parseInt(value, 10) : undefined);
                            }}
                            placeholder="End year"
                            className="h-9"
                        />
                    </div>
                    {(startYear !== undefined || endYear !== undefined) && (
                        <p className="text-xs text-primary/80 mt-2 font-medium">
                            {startYear !== undefined && endYear !== undefined
                                ? `Only dates from ${startYear} to ${endYear} will be accepted`
                                : startYear !== undefined
                                    ? `Only dates from ${startYear} onwards will be accepted`
                                    : `Only dates up to ${endYear} will be accepted`
                            }
                        </p>
                    )}
                </ModalField>
            )}

            {showTimeRange && (
                <ModalField>
                    <ModalLabel>Time Range (Optional)</ModalLabel>
                    <div className="grid grid-cols-2 gap-3">
                        <Input
                            type="time"
                            value={startTime ?? ''}
                            onChange={(e) => setStartTime(e.target.value || undefined)}
                            className="h-9"
                        />
                        <Input
                            type="time"
                            value={endTime ?? ''}
                            onChange={(e) => setEndTime(e.target.value || undefined)}
                            className="h-9"
                        />
                    </div>
                    {(startTime || endTime) && (
                        <p className="text-xs text-primary/80 mt-2 font-medium">
                            {startTime && endTime
                                ? `Only times between ${formatTime12h(startTime)} and ${formatTime12h(endTime)} will be accepted`
                                : startTime
                                    ? `Only times after ${formatTime12h(startTime)} will be accepted`
                                    : `Only times before ${formatTime12h(endTime!)} will be accepted`
                            }
                        </p>
                    )}
                </ModalField>
            )}
        </div>
    );
});

DateConfig.displayName = 'DateConfig';
