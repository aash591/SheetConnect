'use client';

import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import TableSelector from '../../../Actions/ActionBuilder/TableSelector';
import ColumnSelector from './ColumnSelector';

interface Choice {
    id: string;
    label: string;
}

function Segmented({ label, value, options, onChange }: {
    label: string;
    value: string;
    options: Choice[];
    onChange: (id: string) => void;
}) {
    return (
        <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">{label}</span>
            <div className="flex gap-0.5 rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label={label}>
                {options.map(option => (
                    <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={value === option.id}
                        onClick={() => onChange(option.id)}
                        className={cn(
                            'rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                            value === option.id ? 'bg-card text-primary shadow-sm' : 'text-slate-500 hover:text-slate-800'
                        )}
                    >
                        {option.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

interface ChoiceSettingsProps {
    multiple: boolean;
    projectId?: string;
    excludeTableId?: string;
    dataSourceType: string;
    sourceTableId?: string;
    sourceColumnId?: string;
    /** The typed options, or sample values from the source column. */
    options: string[];
    loadingOptions: boolean;
    /** The displayStyle value that means "show every option"; anything else is a dropdown. */
    listStyleId: string;
    displayStyle: string;
    appearance: string;
    onSettingsChange: (updates: Record<string, any>) => void;
    onAppearanceChange: (appearance: string) => void;
    onAddOption: (option: string) => void;
    onRemoveOption: (index: number) => void;
}

/** Compact settings shared by the single and multi select column types. */
export function ChoiceSettings({
    multiple,
    projectId,
    excludeTableId,
    dataSourceType,
    sourceTableId,
    sourceColumnId,
    options,
    loadingOptions,
    listStyleId,
    displayStyle,
    appearance,
    onSettingsChange,
    onAppearanceChange,
    onAddOption,
    onRemoveOption,
}: ChoiceSettingsProps) {
    const [draft, setDraft] = useState('');
    const isManual = dataSourceType === 'manual';
    const isList = displayStyle === listStyleId;
    const marker = cn('h-4 w-4 flex-shrink-0 border-2 border-slate-300', multiple ? 'rounded' : 'rounded-full');

    const addDraft = () => {
        if (!draft.trim()) return;
        onAddOption(draft.trim());
        setDraft('');
    };

    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-100 pb-2">
                <Segmented
                    label="Source"
                    value={dataSourceType}
                    options={[{ id: 'manual', label: 'Typed' }, { id: 'table', label: 'From sheet' }]}
                    onChange={(value) => onSettingsChange({ dataSourceType: value })}
                />
                <Segmented
                    label="Show as"
                    value={isList ? listStyleId : 'search'}
                    options={[{ id: 'search', label: 'Dropdown' }, { id: listStyleId, label: 'List' }]}
                    onChange={(value) => onSettingsChange({ displayStyle: value })}
                />
                {isList && (
                    <Segmented
                        label="Style"
                        value={appearance}
                        options={[
                            { id: 'default', label: multiple ? 'Checkbox' : 'Radio' },
                            { id: 'card', label: 'Cards' },
                            { id: 'pill', label: 'Pills' },
                        ]}
                        onChange={onAppearanceChange}
                    />
                )}
            </div>

            {isManual ? (
                <div className="max-h-60 overflow-y-auto">
                    {options.map((option, index) => (
                        <div key={`${option}-${index}`} className="group flex items-center gap-2.5 rounded-md py-1 hover:bg-slate-50">
                            <span className={marker} />
                            <span className="min-w-0 flex-1 break-words text-sm text-slate-700">{option}</span>
                            <button
                                type="button"
                                onClick={() => onRemoveOption(index)}
                                aria-label={`Remove option ${option}`}
                                title="Remove option"
                                className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-status-red"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    ))}
                    <div className="flex items-center gap-2.5 py-1">
                        <span className={cn(marker, 'border-slate-200')} />
                        <input
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    addDraft();
                                }
                            }}
                            // So a typed option isn't lost when Done is clicked without pressing Enter.
                            onBlur={addDraft}
                            placeholder="Add option"
                            aria-label="Add option"
                            className="min-w-0 flex-1 border-0 border-b border-transparent bg-transparent px-0 py-1 text-sm outline-none placeholder:text-slate-400 hover:border-slate-200 focus:border-primary focus:ring-0"
                        />
                    </div>
                </div>
            ) : (
                <div className="space-y-2">
                    <div className="grid gap-3 sm:grid-cols-2">
                        <TableSelector
                            projectId={projectId}
                            value={sourceTableId}
                            onValueChange={(value) => onSettingsChange({ sourceTableId: value, sourceColumnId: '' })}
                            excludeTableId={excludeTableId}
                            label="Source sheet"
                            required
                        />
                        <ColumnSelector
                            projectId={projectId}
                            tableId={sourceTableId}
                            value={sourceColumnId}
                            onValueChange={(value) => onSettingsChange({ sourceColumnId: value })}
                            label="Source column"
                            required
                        />
                    </div>
                    {loadingOptions ? (
                        <p className="flex items-center gap-2 text-xs text-slate-500">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Loading values...
                        </p>
                    ) : options.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs text-slate-500">For example:</span>
                            {options.map((option, index) => (
                                <span key={`${option}-${index}`} className="max-w-full truncate rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                                    {option}
                                </span>
                            ))}
                        </div>
                    ) : sourceColumnId ? (
                        <p className="text-xs text-slate-500">That column has no values yet.</p>
                    ) : null}
                </div>
            )}
        </div>
    );
}
