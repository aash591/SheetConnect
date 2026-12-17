'use client';

import React, { useState } from 'react';
import { Check, ChevronDown, X, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/Input';
import {
    comparisonTypes,
    describeCondition,
    getAvailableOperators,
    getColumnIcon,
    getComparisonIcon,
    getComparisonLabel,
    getComparisonSubtitle,
    getOperatorIcon,
    getOperatorLabel,
    getOperatorSubtitle,
    isDateType,
    operatorTakesMultipleValues,
    operatorTakesNoValue,
} from '../conditionOperators';
import type { ComparisonType, ConditionOperator } from '../conditionOperators';
import type { FormField } from '../../FormFields/types';

/** The parts of a sheet column the rule editor reads. */
export interface RuleColumn {
    id: string;
    name: string;
    dataType: string;
    options?: string[];
    config?: any;
}

export type FieldRule = NonNullable<FormField['showIf']>;

interface FieldRuleEditorProps {
    /** Current rule on the field being edited, if any. */
    rule?: FieldRule;
    /** Fields that may gate this one (every other editable field). */
    candidates: FormField[];
    columns: RuleColumn[];
    onChange: (rule: FieldRule | undefined) => void;
    onClose: () => void;
}

const labelForField = (field: FormField, columns: RuleColumn[]) =>
    field.label || columns.find(c => c.id === field.columnId)?.name || field.columnName || 'Untitled';

export function FieldRuleEditor({ rule, candidates, columns, onChange, onClose }: FieldRuleEditorProps) {
    const [chipDraft, setChipDraft] = useState('');

    const triggerField = rule ? candidates.find(f => f.columnId === rule.fieldId) : undefined;
    const triggerColumn = rule ? columns.find(c => c.id === rule.fieldId) : undefined;
    const triggerType = triggerColumn?.dataType || triggerField?.dataType;
    const isDate = isDateType(triggerType);
    const options = triggerColumn?.options || triggerField?.options || [];
    const hasFixedOptions = options.length > 0;

    const operators = getAvailableOperators(triggerType, triggerColumn?.config?.dateFormat, 'visibility');
    const operator = (rule?.operator || 'equals') as ConditionOperator;
    const multi = operatorTakesMultipleValues(operator);
    const noValue = operatorTakesNoValue(operator);

    const selectTrigger = (fieldId: string) => {
        const column = columns.find(c => c.id === fieldId);
        const candidate = candidates.find(f => f.columnId === fieldId);
        const nextOperators = getAvailableOperators(
            column?.dataType || candidate?.dataType,
            column?.config?.dateFormat,
            'visibility'
        );
        // Deliberately leaves the value unset — picking a field must never
        // silently commit to whichever option happens to be first.
        onChange({ fieldId, operator: nextOperators[0], value: undefined });
    };

    const selectOperator = (nextOperator: ConditionOperator) => {
        if (!rule) return;
        onChange({
            fieldId: rule.fieldId,
            operator: nextOperator,
            comparisonType: nextOperator === 'mathematical' ? (rule.comparisonType || 'greater_than') : undefined,
            value: operatorTakesNoValue(nextOperator)
                ? undefined
                : operatorTakesMultipleValues(nextOperator)
                    ? (Array.isArray(rule.value) ? rule.value : rule.value ? [rule.value] : [])
                    : (Array.isArray(rule.value) ? rule.value[0] : rule.value),
        });
    };

    const setValue = (value: any) => {
        if (!rule) return;
        onChange({ ...rule, value });
    };

    const toggleListValue = (option: string) => {
        const current: string[] = Array.isArray(rule?.value) ? rule!.value : [];
        setValue(current.includes(option) ? current.filter(v => v !== option) : [...current, option]);
    };

    const addChip = () => {
        const draft = chipDraft.trim();
        if (!draft) return;
        const current: string[] = Array.isArray(rule?.value) ? rule!.value : [];
        if (!current.includes(draft)) setValue([...current, draft]);
        setChipDraft('');
    };

    const valueIsIncomplete = !!rule && !noValue && (
        multi ? !(Array.isArray(rule.value) && rule.value.length > 0)
            : rule.value === undefined || rule.value === null || rule.value === ''
    );

    const inputType = triggerType === 'number' ? 'number' : isDate ? 'date' : 'text';

    return (
        <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Show this field when</span>
                <button
                    type="button"
                    onClick={onClose}
                    className="p-1 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-200/70 transition-colors"
                    title="Close"
                >
                    <X className="w-3.5 h-3.5" />
                </button>
            </div>

            {candidates.length === 0 ? (
                <p className="text-xs text-slate-500 py-1">
                    Add another editable field first — a rule needs a field to look at.
                </p>
            ) : (
                <>
                    {/* Which field to look at */}
                    <CustomDropdown
                        align="start"
                        matchWidth={false}
                        trigger={
                            <button
                                type="button"
                                className="w-full flex items-center justify-between gap-2 h-8 px-2.5 rounded-md border border-slate-200 bg-card text-xs text-slate-700 hover:border-slate-300 transition-colors"
                            >
                                <span className="flex items-center gap-1.5 min-w-0">
                                    {triggerField && (() => {
                                        const Icon = getColumnIcon(triggerType);
                                        return <Icon className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />;
                                    })()}
                                    <span className={cn('truncate', !triggerField && 'text-slate-400')}>
                                        {triggerField ? labelForField(triggerField, columns) : 'Choose a field...'}
                                    </span>
                                </span>
                                <ChevronDown className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                            </button>
                        }
                    >
                        <CustomDropdownContent className="w-full max-h-[220px] overflow-y-auto p-1">
                            {candidates.map(candidate => {
                                const column = columns.find(c => c.id === candidate.columnId);
                                const Icon = getColumnIcon(column?.dataType || candidate.dataType);
                                const isSelected = rule?.fieldId === candidate.columnId;
                                return (
                                    <CustomDropdownItem
                                        key={candidate.columnId}
                                        onClick={() => selectTrigger(candidate.columnId)}
                                        className="flex items-center gap-2 py-1.5 cursor-pointer"
                                    >
                                        <Icon className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                                        <span className="text-xs text-slate-700 flex-1 truncate">
                                            {labelForField(candidate, columns)}
                                        </span>
                                        {isSelected && <Check className="w-3.5 h-3.5 text-primary" />}
                                    </CustomDropdownItem>
                                );
                            })}
                        </CustomDropdownContent>
                    </CustomDropdown>

                    {/* Which condition — same list the trigger setting offers */}
                    {triggerField && operators.length > 0 && (
                        <CustomDropdown
                            align="start"
                            matchWidth={false}
                            // The condition names carry a line of explanation, so this
                            // panel is given room to breathe and allowed to wrap.
                            contentClassName="max-w-[340px]"
                            trigger={
                                <button
                                    type="button"
                                    className="w-full flex items-center justify-between gap-2 h-8 px-2.5 rounded-md border border-slate-200 bg-card text-xs text-slate-700 hover:border-slate-300 transition-colors"
                                >
                                    <span className="flex items-center gap-1.5 min-w-0">
                                        {(() => {
                                            const Icon = getOperatorIcon(operator);
                                            return <Icon className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />;
                                        })()}
                                        <span className="truncate">{getOperatorLabel(operator, isDate)}</span>
                                    </span>
                                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                                </button>
                            }
                        >
                            <CustomDropdownContent className="w-full max-h-[240px] overflow-y-auto p-1">
                                {operators.map(op => {
                                    const Icon = getOperatorIcon(op);
                                    const isSelected = operator === op;
                                    return (
                                        <CustomDropdownItem
                                            key={op}
                                            onClick={() => selectOperator(op)}
                                            className="flex items-start gap-2 py-1.5 cursor-pointer whitespace-normal"
                                        >
                                            <Icon className={cn('w-3.5 h-3.5 mt-0.5 flex-shrink-0', isSelected ? 'text-primary' : 'text-slate-400')} />
                                            <div className="flex flex-col min-w-0 flex-1">
                                                <span className={cn('text-xs font-medium leading-tight', isSelected ? 'text-primary' : 'text-slate-900')}>
                                                    {getOperatorLabel(op, isDate)}
                                                </span>
                                                <span className="text-[10px] text-slate-400 leading-tight">
                                                    {getOperatorSubtitle(op, isDate, 'visibility')}
                                                </span>
                                            </div>
                                            {isSelected && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
                                        </CustomDropdownItem>
                                    );
                                })}
                            </CustomDropdownContent>
                        </CustomDropdown>
                    )}

                    {/* Before / after — greater / less than */}
                    {rule && triggerField && operator === 'mathematical' && (
                        <CustomDropdown
                            align="start"
                            matchWidth={false}
                            contentClassName="max-w-[340px]"
                            trigger={
                                <button
                                    type="button"
                                    className="w-full flex items-center justify-between gap-2 h-8 px-2.5 rounded-md border border-slate-200 bg-card text-xs text-slate-700 hover:border-slate-300 transition-colors"
                                >
                                    <span className="truncate">
                                        {getComparisonLabel(rule.comparisonType || 'greater_than', isDate)}
                                    </span>
                                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                                </button>
                            }
                        >
                            <CustomDropdownContent className="w-full max-h-[220px] overflow-y-auto p-1">
                                {comparisonTypes.map(ct => {
                                    const Icon = getComparisonIcon(ct);
                                    const isSelected = (rule.comparisonType || 'greater_than') === ct;
                                    return (
                                        <CustomDropdownItem
                                            key={ct}
                                            onClick={() => onChange({ ...rule, comparisonType: ct as ComparisonType })}
                                            className="flex items-start gap-2 py-1.5 cursor-pointer whitespace-normal"
                                        >
                                            {Icon && <Icon className={cn('w-3.5 h-3.5 mt-0.5 flex-shrink-0', isSelected ? 'text-primary' : 'text-slate-400')} />}
                                            <div className="flex flex-col min-w-0 flex-1">
                                                <span className={cn('text-xs font-medium leading-tight', isSelected ? 'text-primary' : 'text-slate-900')}>
                                                    {getComparisonLabel(ct, isDate)}
                                                </span>
                                                <span className="text-[10px] text-slate-400 leading-tight">
                                                    {getComparisonSubtitle(ct, isDate)}
                                                </span>
                                            </div>
                                            {isSelected && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
                                        </CustomDropdownItem>
                                    );
                                })}
                            </CustomDropdownContent>
                        </CustomDropdown>
                    )}

                    {/* The value to match */}
                    {rule && triggerField && !noValue && (
                        hasFixedOptions && operator !== 'mathematical' ? (
                            <div className="rounded-md border border-slate-200 bg-card max-h-[150px] overflow-y-auto p-1">
                                {options.map(option => {
                                    const isSelected = multi
                                        ? Array.isArray(rule.value) && rule.value.includes(option)
                                        : rule.value === option;
                                    return (
                                        <button
                                            key={option}
                                            type="button"
                                            onClick={() => (multi ? toggleListValue(option) : setValue(option))}
                                            className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-left hover:bg-slate-50 transition-colors"
                                        >
                                            <span className={cn(
                                                'w-3.5 h-3.5 rounded border flex items-center justify-center flex-shrink-0',
                                                multi ? '' : 'rounded-full',
                                                isSelected ? 'bg-primary border-primary' : 'border-slate-300'
                                            )}>
                                                {isSelected && <Check className="w-2.5 h-2.5 text-white" />}
                                            </span>
                                            <span className="text-xs text-slate-700 truncate">{option}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        ) : multi ? (
                            <div className="space-y-1.5">
                                {Array.isArray(rule.value) && rule.value.length > 0 && (
                                    <div className="flex flex-wrap gap-1">
                                        {rule.value.map((v: string) => (
                                            <span key={v} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-card border border-slate-200 text-[10px] text-slate-600">
                                                {v}
                                                <button
                                                    type="button"
                                                    onClick={() => toggleListValue(v)}
                                                    className="text-slate-400 hover:text-status-red"
                                                >
                                                    <X className="w-2.5 h-2.5" />
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                                <Input
                                    type={inputType}
                                    value={chipDraft}
                                    onChange={(e) => setChipDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            addChip();
                                        }
                                    }}
                                    onBlur={addChip}
                                    placeholder="Add a value & press Enter..."
                                    className="h-8 text-xs bg-card"
                                />
                            </div>
                        ) : (
                            <Input
                                type={inputType}
                                value={rule.value ?? ''}
                                onChange={(e) => setValue(e.target.value)}
                                placeholder="Value to match..."
                                className="h-8 text-xs bg-card"
                            />
                        )
                    )}

                    {/* Live sentence, so the rule reads back before it is saved */}
                    {triggerField && (
                        <p className={cn('text-[11px] leading-snug', valueIsIncomplete ? 'text-status-amber' : 'text-slate-500')}>
                            {valueIsIncomplete
                                ? 'Pick a value to finish this rule — until then the field always shows.'
                                : `Only if "${labelForField(triggerField, columns)}" ${describeCondition(rule!, isDate)}`}
                        </p>
                    )}

                    <div className="flex items-center justify-between pt-1">
                        <button
                            type="button"
                            onClick={() => {
                                onChange(undefined);
                                onClose();
                            }}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-status-red transition-colors"
                        >
                            <Trash2 className="w-3 h-3" />
                            Remove rule
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-2.5 py-1 rounded-md bg-primary text-primary-foreground text-[11px] font-medium hover:bg-primary-hover transition-colors"
                        >
                            Done
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}

export default FieldRuleEditor;
