'use client';

import React, { useEffect, useState } from 'react';
import {
    AlertTriangle,
    Calendar,
    ChevronDown,
    CornerDownRight,
    FileText,
    GripVertical,
    Hash,
    Link,
    List,
    Loader2,
    Pencil,
    Mail,
    MoreVertical,
    Paperclip,
    Plus,
    Search,
    Trash2,
    Type,
    UserRound,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/Input';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { SortableList } from '@/components/ui/SortableList';
import { describeCondition, isDateType } from '../conditionOperators';
import { FieldRuleEditor } from './FieldRuleEditor';
import { ColumnEditor } from './ColumnEditor';
import type { ColumnEditorHandle } from './ColumnEditor';
import type { FormField } from '../../FormFields/types';
import type { SheetColumn } from '@workflows/grid/UniverSheet/types';

/** A sheet column, flattened from the columns API response. */
export interface BuilderColumn {
    id: string;
    name: string;
    dataType: string;
    options?: string[];
    isNullable?: boolean;
    displayStyle?: 'dropdown' | 'radio' | 'search' | 'list';
    radioStyle?: 'default' | 'card' | 'pill';
    dataSourceType?: 'manual' | 'table';
    sourceTableId?: string;
    sourceColumnId?: string;
    config?: any;
}

export const toBuilderColumn = (c: any): BuilderColumn => ({
    id: c.id,
    name: c.displayName || c.columnName || c.name,
    dataType: c.dataType || 'text',
    options: c.data?.config?.options || [],
    isNullable: c.isNullable ?? c.data?.config?.isNullable ?? true,
    displayStyle: c.data?.config?.displayStyle,
    radioStyle: c.data?.config?.radioStyle,
    dataSourceType: c.data?.config?.dataSourceType,
    sourceTableId: c.data?.config?.sourceTableId,
    sourceColumnId: c.data?.config?.sourceColumnId,
    config: c.data?.config,
});

type ColumnKind = 'text' | 'number' | 'date' | 'email' | 'url' | 'longtext' | 'select' | 'multiselect' | 'attachment' | 'person';

const kindByType: Record<string, ColumnKind> = {
    text: 'text',
    number: 'number',
    date: 'date',
    datetime: 'date',
    created_at: 'date',
    createdat: 'date',
    updated_at: 'date',
    updatedat: 'date',
    email: 'email',
    url: 'url',
    textarea: 'longtext',
    long_text: 'longtext',
    'long text': 'longtext',
    select: 'select',
    single_select: 'select',
    'single select': 'select',
    multiselect: 'multiselect',
    multi_select: 'multiselect',
    attachment: 'attachment',
    who_did: 'person',
    whodid: 'person',
    created_by: 'person',
    createdby: 'person',
    updated_by: 'person',
    updatedby: 'person',
};

const kinds: Record<ColumnKind, { label: string; hint: string; icon: React.ElementType }> = {
    text: { label: 'Short text', hint: 'Short answer', icon: Type },
    number: { label: 'Number', hint: 'Number', icon: Hash },
    date: { label: 'Date', hint: 'Date', icon: Calendar },
    email: { label: 'Email', hint: 'name@example.com', icon: Mail },
    url: { label: 'Link', hint: 'https://', icon: Link },
    longtext: { label: 'Long text', hint: 'Long answer', icon: FileText },
    select: { label: 'Dropdown', hint: 'Choose one', icon: List },
    multiselect: { label: 'Multiple choice', hint: 'Choose any', icon: List },
    attachment: { label: 'File upload', hint: 'Upload a file', icon: Paperclip },
    person: { label: 'Person', hint: 'Filled in automatically', icon: UserRound },
};

const getKind = (dataType?: string) => kinds[kindByType[(dataType || '').toLowerCase()] || 'text'];

const MAX_PREVIEW_OPTIONS = 5;

/** Card id of the field that has not been created in the sheet yet. */
export const NEW_FIELD_ID = 'new-field';

/** A static sketch of the answer control, so a closed card reads like the finished form. */
function AnswerSketch({ column }: { column: BuilderColumn }) {
    const kindKey = kindByType[column.dataType.toLowerCase()] || 'text';
    const kind = kinds[kindKey];

    if (kindKey === 'select' || kindKey === 'multiselect') {
        if (column.dataSourceType === 'table') {
            return <p className="text-xs text-muted-foreground">Choices come from another sheet</p>;
        }
        const options = (column.options || []).map((option: any) =>
            typeof option === 'string' ? option : option?.label || String(option?.id ?? '')
        );
        if (options.length === 0) {
            return <p className="text-xs font-medium text-status-amber">No choices in this column</p>;
        }
        return (
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
                {options.slice(0, MAX_PREVIEW_OPTIONS).map((option, index) => (
                    <li key={`${option}-${index}`} className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                        <span className={cn(
                            'size-3 shrink-0 border border-input',
                            kindKey === 'select' ? 'rounded-full' : 'rounded'
                        )} />
                        <span className="min-w-0 break-words">{option}</span>
                    </li>
                ))}
                {options.length > MAX_PREVIEW_OPTIONS && (
                    <li className="text-xs text-muted-foreground">+{options.length - MAX_PREVIEW_OPTIONS} more</li>
                )}
            </ul>
        );
    }

    return (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <kind.icon className="size-3.5" aria-hidden="true" />
            <span>{kind.hint}</span>
        </div>
    );
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            onClick={onChange}
            className="flex items-center gap-2 text-xs font-medium text-muted-foreground"
        >
            {label}
            <span className={cn('relative h-5 w-9 rounded-full transition-colors', checked ? 'bg-primary' : 'bg-slate-200')}>
                <span className={cn(
                    'absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-card shadow transition-transform',
                    checked && 'translate-x-4'
                )} />
            </span>
        </button>
    );
}

/** Searchable list of the sheet columns that are not on the form yet. */
function ExistingColumnMenu({ columns, onAdd }: { columns: BuilderColumn[]; onAdd: (column: BuilderColumn) => void }) {
    const [search, setSearch] = useState('');
    const matches = columns.filter(c => c.name.toLowerCase().includes(search.trim().toLowerCase()));

    return (
        <CustomDropdown
            align="center"
            matchWidth={false}
            className="w-full"
            contentClassName="max-w-[320px]"
            trigger={
                <button
                    type="button"
                    className="flex min-h-9 w-full items-center justify-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted"
                >
                    <List className="h-4 w-4" />
                    Use existing column ({columns.length})
                </button>
            }
        >
            <div className="w-[min(320px,calc(100vw-3rem))]">
                <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
                    <Search className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        // The menu sits inside the editor's form: Enter must not publish it.
                        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                        placeholder="Search sheet columns"
                        aria-label="Search sheet columns"
                        className="w-full rounded-sm bg-transparent text-base placeholder:text-muted-foreground sm:text-sm"
                    />
                </div>
                <div className="max-h-[240px] overflow-y-auto p-1">
                    {matches.map(column => {
                        const kind = getKind(column.dataType);
                        return (
                            <CustomDropdownItem
                                key={column.id}
                                type="button"
                                onClick={() => {
                                    onAdd(column);
                                    setSearch('');
                                }}
                                className="flex cursor-pointer items-center gap-2 py-2"
                            >
                                <kind.icon className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
                                <span className="min-w-0 flex-1 truncate text-sm font-medium">{column.name}</span>
                                <span className="text-[10px] text-muted-foreground">{kind.label}</span>
                            </CustomDropdownItem>
                        );
                    })}
                    {matches.length === 0 && (
                        <p className="px-3 py-4 text-center text-xs text-muted-foreground">No matching columns</p>
                    )}
                </div>
            </div>
        </CustomDropdown>
    );
}

interface FieldListProps {
    projectId: string;
    tableId: string;
    columns: BuilderColumn[];
    /** The same columns as the API returned them, with their full type settings. */
    sheetColumns: any[];
    loadingColumns: boolean;
    fields: FormField[];
    onChange: (fields: FormField[]) => void;
    /** Manual actions have no source row, so there is nothing to show read-only. */
    allowViewOnly: boolean;
    activeId: string | null;
    /** Saves the open card before switching, and stays put if that fails. */
    onActiveChange: (id: string | null) => void;
    editorRef: React.Ref<ColumnEditorHandle>;
    newFieldKey: number;
    newFieldRequired: boolean;
    onNewFieldRequiredChange: (required: boolean) => void;
    onColumnSaved: (column: SheetColumn, typeChanged: boolean) => void;
    onNewFieldCreated: (column: SheetColumn) => void;
    /** Closes the open card without saving it. */
    onDiscardCard: () => void;
    onDeleteColumn: (columnId: string) => void;
}

export function FieldList({
    projectId,
    tableId,
    columns,
    sheetColumns,
    loadingColumns,
    fields,
    onChange,
    allowViewOnly,
    activeId,
    onActiveChange,
    editorRef,
    newFieldKey,
    newFieldRequired,
    onNewFieldRequiredChange,
    onColumnSaved,
    onNewFieldCreated,
    onDiscardCard,
    onDeleteColumn,
}: FieldListProps) {
    const [editingRule, setEditingRule] = useState<string | null>(null);
    // The custom form label is optional, so its input only shows when asked for.
    const [editingLabel, setEditingLabel] = useState<string | null>(null);

    useEffect(() => {
        setEditingRule(null);
        setEditingLabel(null);
    }, [activeId]);

    const availableColumns = columns.filter(c => !fields.some(f => f.columnId === c.id));
    const namesExcept = (columnId?: string) => columns.filter(c => c.id !== columnId).map(c => c.name);

    const labelOf = (field: FormField) =>
        field.label || columns.find(c => c.id === field.columnId)?.name || field.columnName || 'Untitled field';

    const addExistingColumn = (column: BuilderColumn) => {
        const newField: FormField = {
            columnId: column.id,
            columnName: column.name,
            dataType: column.dataType,
            required: column.isNullable === false,
            mode: 'editable',
        };
        // Like Google Forms, a new field lands right after the one being edited.
        const activeIndex = fields.findIndex(f => f.columnId === activeId);
        const next = [...fields];
        next.splice(activeIndex === -1 ? next.length : activeIndex + 1, 0, newField);
        onChange(next);
        onActiveChange(column.id);
    };

    const updateField = (columnId: string, patch: Partial<FormField>) => {
        onChange(fields.map(f => (f.columnId === columnId ? { ...f, ...patch } : f)));
    };

    const removeField = (columnId: string) => {
        onChange(
            fields
                .filter(f => f.columnId !== columnId)
                // Drop rules that pointed at the removed field.
                .map(f => (f.showIf?.fieldId === columnId ? { ...f, showIf: undefined } : f))
        );
    };

    /** A rule reads an earlier answer, so keep the field below the one it depends on. */
    const updateRule = (columnId: string, rule: FormField['showIf']) => {
        const next = fields.map(f => (f.columnId === columnId ? { ...f, showIf: rule } : f));
        const from = next.findIndex(f => f.columnId === columnId);
        const trigger = next.findIndex(f => f.columnId === rule?.fieldId);
        if (rule?.fieldId && trigger > from && from !== -1) {
            const [moved] = next.splice(from, 1);
            let insertAt = next.findIndex(f => f.columnId === rule.fieldId) + 1;
            while (insertAt < next.length && next[insertAt].showIf?.fieldId === rule.fieldId) insertAt++;
            next.splice(insertAt, 0, moved);
        }
        onChange(next);
    };

    /** Walks the rule chain so a field can never depend on itself. */
    const dependsOn = (fieldId: string, targetId: string, seen = new Set<string>()): boolean => {
        if (seen.has(fieldId)) return false;
        seen.add(fieldId);
        const parentId = fields.find(f => f.columnId === fieldId)?.showIf?.fieldId;
        if (!parentId) return false;
        return parentId === targetId || dependsOn(parentId, targetId, seen);
    };

    if (loadingColumns) {
        return (
            <div className="flex items-center gap-2 rounded-md border border-border bg-card p-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 motion-safe:animate-spin text-primary" />
                Loading sheet columns...
            </div>
        );
    }

    return (
        <div className="space-y-2">
            <h2 className="px-0.5 text-sm font-semibold text-foreground">Form fields</h2>
            <SortableList
                items={fields}
                onReorder={onChange}
                className={fields.length ? "rounded-lg border border-border bg-card divide-y divide-border" : undefined}
                keyExtractor={(field) => field.columnId}
                // Only the handle blocks touch scrolling, so the page still scrolls over cards.
                touchAction="auto"
                renderItem={(field, _index, { isDragging, dragHandleProps }) => {
                    const column = columns.find(c => c.id === field.columnId);
                    const isActive = activeId === field.columnId;
                    const isViewOnly = field.mode === 'readonly';
                    const rule = !isViewOnly && field.showIf?.fieldId ? field.showIf : undefined;
                    const ruleTrigger = rule ? fields.find(f => f.columnId === rule.fieldId) : undefined;
                    const ruleTriggerColumn = rule ? columns.find(c => c.id === rule.fieldId) : undefined;
                    const isEditingRule = isActive && !isViewOnly && editingRule === field.columnId;
                    const blockedViewOnly = isViewOnly && !allowViewOnly;

                    const ruleSection = (
                        <>
                            {rule && !isEditingRule && (
                                <div className={cn(
                                    'flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border px-2.5 py-1.5 text-xs',
                                    ruleTrigger ? 'border-border bg-card text-muted-foreground' : 'border-amber-200 bg-amber-50 text-status-amber'
                                )}>
                                    {ruleTrigger
                                        ? <CornerDownRight className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
                                        : <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0 text-status-amber" />}
                                    <p className="min-w-0 flex-1 basis-48 break-words">
                                        {ruleTrigger ? (
                                            <>
                                                Shown only when <span className="font-semibold text-slate-800">{labelOf(ruleTrigger)}</span>{' '}
                                                {describeCondition(rule, isDateType(ruleTriggerColumn?.dataType || ruleTrigger.dataType))}
                                            </>
                                        ) : (
                                            'This field has a show rule, but the field it depends on is no longer on this form.'
                                        )}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onActiveChange(field.columnId);
                                            // After activation, which resets any open rule editor.
                                            setTimeout(() => setEditingRule(field.columnId), 0);
                                        }}
                                        className="font-semibold text-slate-700 hover:text-primary"
                                    >
                                        {ruleTrigger ? 'Edit' : 'Choose another field'}
                                    </button>
                                    {/* An open card removes the rule with its switch. */}
                                    {!isActive && (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                updateRule(field.columnId, undefined);
                                            }}
                                            className="font-semibold text-muted-foreground hover:text-status-red"
                                        >
                                            Remove rule
                                        </button>
                                    )}
                                </div>
                            )}

                            {isEditingRule && (
                                <FieldRuleEditor
                                    rule={field.showIf}
                                    candidates={fields.filter(f =>
                                        f.mode !== 'readonly'
                                        && f.columnId !== field.columnId
                                        && !dependsOn(f.columnId, field.columnId)
                                    )}
                                    columns={columns}
                                    onChange={(next) => updateRule(field.columnId, next)}
                                    onClose={() => setEditingRule(null)}
                                />
                            )}
                        </>
                    );

                    const toolbar = (
                    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-border pt-2 sm:gap-x-4">
                        {(allowViewOnly || isViewOnly) && (
                            <Switch
                                label="View only"
                                checked={isViewOnly}
                                onChange={() => updateField(field.columnId, { mode: isViewOnly ? 'editable' : 'readonly' })}
                            />
                        )}
                        {!isViewOnly && (
                            <Switch
                                label="Show only if"
                                checked={!!rule || isEditingRule}
                                onChange={() => {
                                    if (rule || isEditingRule) {
                                        if (rule) updateRule(field.columnId, undefined);
                                        setEditingRule(null);
                                    } else {
                                        setEditingRule(field.columnId);
                                    }
                                }}
                            />
                        )}
                        {!isViewOnly && (
                            <Switch
                                label="Required"
                                checked={field.required}
                                onChange={() => updateField(field.columnId, { required: !field.required })}
                            />
                        )}
                        <CustomDropdown
                            align="end"
                            matchWidth={false}
                            trigger={
                                <button
                                    type="button"
                                    className="rounded-md p-1.5 text-muted-foreground hover:bg-slate-100 hover:text-muted-foreground"
                                    title="More options"
                                >
                                    <MoreVertical className="h-4 w-4" />
                                </button>
                            }
                        >
                            <CustomDropdownContent className="p-1">
                                <CustomDropdownItem
                                    type="button"
                                    onClick={() => setEditingLabel(field.columnId)}
                                    className="cursor-pointer gap-2"
                                >
                                    <Pencil className="h-3.5 w-3.5" />
                                    Custom form label
                                </CustomDropdownItem>
                                <CustomDropdownItem
                                    type="button"
                                    onClick={() => onDeleteColumn(field.columnId)}
                                    className="cursor-pointer gap-2 text-status-red"
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Delete column from sheet
                                </CustomDropdownItem>
                            </CustomDropdownContent>
                        </CustomDropdown>
                    </div>
                    );

                    return (
                        <div
                            id={`question-${field.columnId}`}
                            onClick={() => { if (!isActive) onActiveChange(field.columnId); }}
                            className={cn(
                                'relative grid grid-cols-[1.75rem_minmax(0,1fr)] items-start gap-1.5 px-2 py-2 sm:px-3',
                                isActive ? 'bg-primary/5' : 'cursor-pointer hover:bg-muted/60',
                                (!column || blockedViewOnly) && 'bg-amber-50',
                                isDragging && 'bg-card opacity-60'
                            )}
                        >
                            <div
                                {...dragHandleProps}
                                aria-label="Drag to reorder"
                                onClick={(event) => event.stopPropagation()}
                                className="flex size-7 touch-none cursor-grab items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing"
                            >
                                <GripVertical className="size-4" aria-hidden="true" />
                            </div>

                            <div className="min-w-0 space-y-1.5">
                                {column && (
                                    <button
                                        type="button"
                                        aria-expanded={isActive}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            onActiveChange(isActive ? null : field.columnId);
                                        }}
                                        className="flex min-h-7 w-full items-center gap-2 rounded-sm text-left text-sm font-semibold text-foreground"
                                    >
                                        <span className="min-w-0 flex-1 break-words">
                                            {labelOf(field)}
                                            {field.required && !isViewOnly && <span className="ml-0.5 text-primary">*</span>}
                                        </span>
                                        {isViewOnly && (
                                            <span className="shrink-0 font-normal text-xs text-muted-foreground">View only</span>
                                        )}
                                        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground', isActive && 'rotate-180')} aria-hidden="true" />
                                    </button>
                                )}
                                {!column ? (
                                    <div className="flex items-start gap-3">
                                        <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-status-amber" />
                                        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
                                            {field.label ? `"${field.label}": its column` : 'This field’s column'} is not in this sheet. Remove the field to publish.
                                        </p>
                                        <button
                                            type="button"
                                            onClick={(e) => { e.stopPropagation(); removeField(field.columnId); }}
                                            className="rounded-md p-1.5 text-muted-foreground hover:bg-red-50 hover:text-status-red"
                                            title="Remove field"
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </button>
                                    </div>
                                ) : isActive ? (
                                    <>
                                        <ColumnEditor
                                            ref={editorRef}
                                            projectId={projectId}
                                            tableId={tableId}
                                            column={sheetColumns.find(c => c.id === field.columnId)}
                                            takenNames={namesExcept(field.columnId)}
                                            required={field.required}
                                            onSaved={onColumnSaved}
                                            formLabel={field.label}
                                            viewOnly={isViewOnly}
                                            onRemove={() => {
                                                removeField(field.columnId);
                                                onDiscardCard();
                                            }}
                                            removeLabel="Remove from form (the column stays in the sheet)"
                                            controls={<>{toolbar}{ruleSection}</>}
                                        />
                                        {(field.label !== undefined || editingLabel === field.columnId) && (
                                            <label className="block space-y-1">
                                                <span className="text-xs font-medium text-muted-foreground">Label on this form</span>
                                                <Input
                                                    value={field.label ?? ''}
                                                    onChange={(e) => {
                                                        // Keeps the input open while it is being cleared.
                                                        setEditingLabel(field.columnId);
                                                        updateField(field.columnId, { label: e.target.value || undefined });
                                                    }}
                                                    onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                                                    placeholder={column.name}
                                                    className="h-9 text-sm"
                                                />
                                                <span className="block text-[11px] text-muted-foreground">
                                                    Shown only on this form. The column keeps its name.
                                                </span>
                                            </label>
                                        )}
                                    </>
                                ) : (
                                    <AnswerSketch column={column} />
                                )}

                                {blockedViewOnly && (
                                    <p className="text-xs text-status-amber">
                                        Manual actions have no row to show. Turn off &quot;View only&quot; or remove this field.
                                    </p>
                                )}

                                {!isActive && ruleSection}
                            </div>
                        </div>
                    );
                }}
            />

            {activeId === NEW_FIELD_ID && (
                <div id={`question-${NEW_FIELD_ID}`} className="space-y-2 rounded-lg border border-primary-line bg-card p-3">
                    <ColumnEditor
                        key={newFieldKey}
                        ref={editorRef}
                        projectId={projectId}
                        tableId={tableId}
                        takenNames={namesExcept()}
                        required={newFieldRequired}
                        onSaved={onNewFieldCreated}
                        onRemove={onDiscardCard}
                        removeLabel="Remove field"
                        controls={
                            <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-border pt-2 sm:gap-x-4">
                                <Switch label="Required" checked={newFieldRequired} onChange={() => onNewFieldRequiredChange(!newFieldRequired)} />
                            </div>
                        }
                    />
                </div>
            )}

            {fields.length === 0 && activeId !== NEW_FIELD_ID && (
                <p className="rounded-md border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">
                    No fields yet. Each field is a column in the sheet.
                </p>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
                <button
                    type="button"
                    onClick={() => onActiveChange(NEW_FIELD_ID)}
                    className="flex min-h-9 w-full items-center justify-center gap-2 rounded-md border border-primary-line bg-primary-soft px-3 py-1.5 text-sm font-medium text-primary hover:border-primary"
                >
                    <Plus className="h-4 w-4" />
                    Add field
                </button>
                {availableColumns.length > 0 && (
                    <ExistingColumnMenu columns={availableColumns} onAdd={addExistingColumn} />
                )}
            </div>
        </div>
    );
}
