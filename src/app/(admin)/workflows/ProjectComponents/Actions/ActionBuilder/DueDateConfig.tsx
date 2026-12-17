'use client';

import { CalendarClock, ChevronDown, Check, Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/Label';
import { HelpGuide, HelpSection, HelpTip } from '@/components/ui/HelpGuide';

export type DueDateOffsetUnit = 'days' | 'weeks' | 'months';

export interface DueDateConfig {
    /** Date column carrying the due date, usually filled in on the previous stage's form. */
    sourceColumnId: string;
    offset?: {
        value: number;
        unit: DueDateOffsetUnit;
        direction: 'before' | 'after';
    };
    /** 'HH:mm' applied to date-only values so cards don't come due at midnight. */
    timeOfDay?: string;
}

interface Column {
    id: string;
    columnName: string;
    displayName?: string | null;
    dataType: string;
}

interface DueDateConfigSectionProps {
    tableColumns: Column[];
    config: DueDateConfig | null;
    onChange: (config: DueDateConfig | null) => void;
    className?: string;
}

const DATE_COLUMN_TYPES = new Set(['date', 'datetime', 'created_at', 'createdAt', 'updated_at', 'updatedAt']);

const offsetUnits: Array<{ id: DueDateOffsetUnit; label: string }> = [
    { id: 'days', label: 'day(s)' },
    { id: 'weeks', label: 'week(s)' },
    { id: 'months', label: 'month(s)' },
];

const timeOptions = [
    '08:00', '09:00', '10:00', '11:00', '12:00',
    '14:00', '15:00', '16:00', '17:00', '18:00',
];

const formatTimeLabel = (time: string) => {
    const [hourString, minute] = time.split(':');
    const hour = Number(hourString);
    const period = hour >= 12 ? 'PM' : 'AM';
    const displayHour = hour % 12 === 0 ? 12 : hour % 12;
    return `${displayHour}:${minute} ${period}`;
};

const getColumnLabel = (column: Column) => column.displayName || column.columnName;

/**
 * Build the "if they pick X, the card is due Y" preview using a sample date, so
 * the offset direction is unambiguous before anything is saved.
 */
const buildPreview = (config: DueDateConfig, columnLabel: string) => {
    const sample = new Date();
    sample.setDate(sample.getDate() + 30);

    const due = new Date(sample.getTime());
    const offset = config.offset;
    if (offset && offset.value) {
        const signed = offset.direction === 'before' ? -offset.value : offset.value;
        if (offset.unit === 'weeks') due.setDate(due.getDate() + signed * 7);
        else if (offset.unit === 'months') due.setMonth(due.getMonth() + signed);
        else due.setDate(due.getDate() + signed);
    }

    const fmt = (date: Date) =>
        date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

    return {
        source: `${columnLabel} = ${fmt(sample)}`,
        result: `Card becomes due ${fmt(due)}${config.timeOfDay ? `, ${formatTimeLabel(config.timeOfDay)}` : ''}`,
    };
};

export function DueDateConfigSection({
    tableColumns,
    config,
    onChange,
    className,
}: DueDateConfigSectionProps) {
    const dateColumns = tableColumns.filter((column) => DATE_COLUMN_TYPES.has(column.dataType));
    const isEnabled = Boolean(config?.sourceColumnId);
    const selectedColumn = dateColumns.find((column) => column.id === config?.sourceColumnId);

    const updateConfig = (patch: Partial<DueDateConfig>) => {
        if (!config) return;
        onChange({ ...config, ...patch });
    };

    const handleToggle = () => {
        if (isEnabled) {
            onChange(null);
            return;
        }
        onChange({
            sourceColumnId: dateColumns[0]?.id || '',
            offset: { value: 0, unit: 'days', direction: 'before' },
            timeOfDay: '10:00',
        });
    };

    const offset = config?.offset || { value: 0, unit: 'days' as DueDateOffsetUnit, direction: 'before' as const };
    const preview = config?.sourceColumnId && selectedColumn
        ? buildPreview(config, getColumnLabel(selectedColumn))
        : null;

    return (
        <div className={cn('space-y-3', className)}>
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <div className="flex items-center justify-center w-6 h-6 rounded-full bg-amber-500 text-white">
                        <CalendarClock className="h-3.5 w-3.5" />
                    </div>
                    <Label className="popup-label !mb-0 text-sm font-semibold">
                        When is it due?{' '}
                        <span className="font-normal text-slate-400">(optional)</span>
                    </Label>
                </div>
                <HelpGuide title="Due Date" description="Card is created now, due later">
                    <HelpSection title="How it works">
                        The card still appears as soon as its trigger fires, and staff can
                        work on it straight away. The due date only decides when it moves
                        into the “Due” column and starts showing a reminder chip.
                    </HelpSection>
                    <HelpSection title="Example">
                        • Home Visit form has a “Next Follow-up Date” field<br />
                        • Staff fills in 15 Jan while submitting<br />
                        • The follow-up card appears now, and turns due on 15 Jan
                    </HelpSection>
                    <HelpTip>
                        Change the date later — in the form or the sheet — and the card
                        re-dates itself automatically.
                    </HelpTip>
                </HelpGuide>
            </div>

            {dateColumns.length === 0 ? (
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                    This table has no date columns yet. Add one (e.g. “Next Follow-up Date”)
                    to give these cards a due date.
                </p>
            ) : (
                <>
                    <button
                        type="button"
                        onClick={handleToggle}
                        className={cn(
                            'flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all duration-200',
                            isEnabled
                                ? 'border-amber-300 bg-amber-50/60'
                                : 'border-slate-200 bg-card hover:border-slate-300 hover:bg-slate-50',
                        )}
                    >
                        <div
                            className={cn(
                                'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors',
                                isEnabled
                                    ? 'border-amber-500 bg-amber-500 text-white'
                                    : 'border-slate-300 bg-card',
                            )}
                        >
                            {isEnabled && <Check className="h-3.5 w-3.5" />}
                        </div>
                        <div className="min-w-0">
                            <span className="block text-sm font-semibold text-slate-900">
                                Give this card a due date
                            </span>
                            <span className="block text-[11px] text-slate-500">
                                Taken from a date field someone fills in
                            </span>
                        </div>
                    </button>

                    {isEnabled && config && (
                        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/30 p-3 animate-in fade-in slide-in-from-top-2 duration-300">
                            <div className="space-y-1.5">
                                <Label className="text-xs font-medium text-slate-600">
                                    Due date comes from
                                </Label>
                                <CustomDropdown
                                    matchWidth
                                    className="w-full"
                                    trigger={
                                        <button
                                            type="button"
                                            className="flex h-10 w-full items-center justify-between rounded-lg border border-slate-200 bg-card px-3 text-left text-sm hover:border-amber-300"
                                        >
                                            <span className={cn('truncate', selectedColumn ? 'font-medium text-slate-900' : 'text-slate-400')}>
                                                {selectedColumn ? getColumnLabel(selectedColumn) : 'Select a date column'}
                                            </span>
                                            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                                        </button>
                                    }
                                >
                                    <CustomDropdownContent className="max-h-60 w-full overflow-y-auto overscroll-contain p-1">
                                        {dateColumns.map((column) => (
                                            <CustomDropdownItem
                                                key={column.id}
                                                onClick={() => updateConfig({ sourceColumnId: column.id })}
                                                className="flex items-center gap-2 py-2"
                                            >
                                                <CalendarClock className="h-3.5 w-3.5 shrink-0 text-status-amber" />
                                                <span className="flex-1 truncate text-sm">{getColumnLabel(column)}</span>
                                                {config.sourceColumnId === column.id && (
                                                    <Check className="h-4 w-4 shrink-0 text-status-amber" />
                                                )}
                                            </CustomDropdownItem>
                                        ))}
                                    </CustomDropdownContent>
                                </CustomDropdown>
                            </div>

                            <div className="space-y-1.5">
                                <Label className="text-xs font-medium text-slate-600">
                                    Due on that date, or earlier
                                </Label>
                                <div className="flex flex-wrap items-center gap-2">
                                    <input
                                        type="number"
                                        min={0}
                                        value={offset.value}
                                        onChange={(event) => updateConfig({
                                            offset: { ...offset, value: Math.max(0, Number(event.target.value) || 0) },
                                        })}
                                        className="h-10 w-16 rounded-lg border border-slate-200 bg-card px-2 text-center text-sm font-medium focus:border-amber-400 focus:outline-none"
                                    />

                                    <CustomDropdown
                                        trigger={
                                            <button
                                                type="button"
                                                className="flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-card px-3 text-sm hover:border-amber-300"
                                            >
                                                {offsetUnits.find((unit) => unit.id === offset.unit)?.label || 'day(s)'}
                                                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                                            </button>
                                        }
                                    >
                                        <CustomDropdownContent className="p-1">
                                            {offsetUnits.map((unit) => (
                                                <CustomDropdownItem
                                                    key={unit.id}
                                                    onClick={() => updateConfig({ offset: { ...offset, unit: unit.id } })}
                                                    className="py-2 text-sm"
                                                >
                                                    {unit.label}
                                                </CustomDropdownItem>
                                            ))}
                                        </CustomDropdownContent>
                                    </CustomDropdown>

                                    <CustomDropdown
                                        trigger={
                                            <button
                                                type="button"
                                                className="flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-card px-3 text-sm hover:border-amber-300"
                                            >
                                                {offset.direction === 'before' ? 'before' : 'after'}
                                                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                                            </button>
                                        }
                                    >
                                        <CustomDropdownContent className="p-1">
                                            {(['before', 'after'] as const).map((direction) => (
                                                <CustomDropdownItem
                                                    key={direction}
                                                    onClick={() => updateConfig({ offset: { ...offset, direction } })}
                                                    className="py-2 text-sm"
                                                >
                                                    {direction}
                                                </CustomDropdownItem>
                                            ))}
                                        </CustomDropdownContent>
                                    </CustomDropdown>

                                    <span className="text-sm text-slate-500">at</span>

                                    <CustomDropdown
                                        trigger={
                                            <button
                                                type="button"
                                                className="flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-card px-3 text-sm hover:border-amber-300"
                                            >
                                                {formatTimeLabel(config.timeOfDay || '10:00')}
                                                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                                            </button>
                                        }
                                    >
                                        <CustomDropdownContent className="max-h-56 overflow-y-auto p-1">
                                            {timeOptions.map((time) => (
                                                <CustomDropdownItem
                                                    key={time}
                                                    onClick={() => updateConfig({ timeOfDay: time })}
                                                    className="py-2 text-sm"
                                                >
                                                    {formatTimeLabel(time)}
                                                </CustomDropdownItem>
                                            ))}
                                        </CustomDropdownContent>
                                    </CustomDropdown>
                                </div>
                                <p className="text-[11px] text-slate-500">
                                    Leave at 0 to make the card due on the exact date picked.
                                </p>
                            </div>

                            {preview && (
                                <div className="rounded-lg border border-amber-200 bg-card px-3 py-2">
                                    <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-status-amber">
                                        <Info className="h-3 w-3" />
                                        Preview
                                    </div>
                                    <p className="text-[11px] text-slate-600">{preview.source}</p>
                                    <p className="text-[11px] font-semibold text-slate-900">→ {preview.result}</p>
                                </div>
                            )}

                            <p className="text-[11px] leading-relaxed text-slate-500">
                                The card is still created by the trigger above and can be
                                completed at any time — the due date only controls when it
                                appears in the <span className="font-semibold text-status-amber">Due</span> column.
                            </p>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
