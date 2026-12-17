'use client';

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, Loader2, SlidersHorizontal, Trash2, Type } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/Dialog';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { addColumn, updateColumn } from '@workflows/grid/UniverSheet/api';
import type { SheetColumn } from '@workflows/grid/UniverSheet/types';
import { COLUMN_TYPES } from '@workflows/grid/ColumnActions/columnTypes';
import { getConfigComponent, needsProjectProps } from '@workflows/grid/ColumnActions/DataTypes/configRegistry';

import { FieldPreview } from './FieldPreview';
import { jiggle } from './jiggle';

export interface ColumnEditorHandle {
    /**
     * Saves any changes to the sheet. Resolves false when they could not be saved,
     * in which case the card stays open and shows why.
     */
    commit: () => Promise<boolean>;
}

interface ColumnEditorProps {
    projectId: string;
    tableId: string;
    /** The column being edited; leave out to create a new one. */
    column?: any;
    /** Names already used by the other columns in this sheet. */
    takenNames: string[];
    /** Whether a new column should reject empty values. */
    required: boolean;
    onSaved: (column: SheetColumn, typeChanged: boolean) => void;
    /** How this form presents the field, for the live preview. */
    formLabel?: string;
    viewOnly?: boolean;
    /** The trash button. It never deletes a column from the sheet. */
    onRemove: () => void;
    removeLabel: string;
    /** The card's controls, shown between the type settings and the preview. */
    controls?: React.ReactNode;
}

const defaultConfigFor = (typeId: string): Record<string, any> => {
    if (typeId === 'select' || typeId === 'multiselect') return { options: [] };
    if (typeId === 'date') return { dateFormat: 'full' };
    if (typeId === 'created_at' || typeId === 'updated_at') {
        return { createdAtDateFormat: 'date-only', updatedAtDateFormat: 'date-only' };
    }
    return {};
};

const initialConfigOf = (column: any): Record<string, any> => {
    const config = { ...(column?.data?.config || {}) };
    if (column?.dataType === 'multiselect' && config.radioStyle && !config.styleVariant) {
        config.styleVariant = config.radioStyle;
    }
    return config;
};

export const ColumnEditor = forwardRef<ColumnEditorHandle, ColumnEditorProps>(function ColumnEditor(
    { projectId, tableId, column, takenNames, required, onSaved, onRemove, removeLabel, formLabel, viewOnly = false, controls },
    ref
) {
    const originalName: string = column ? column.displayName || column.columnName : '';
    const originalType: string = column?.dataType || 'text';

    const [name, setName] = useState(originalName);
    const [typeId, setTypeId] = useState(originalType);
    const [config, setConfig] = useState<Record<string, any>>(() => (column ? initialConfigOf(column) : defaultConfigFor('text')));
    const [showOptions, setShowOptions] = useState(false);
    const [pendingType, setPendingType] = useState<string | null>(null);
    const [error, setError] = useState('');
    // Which control the current error belongs to, so it appears (and shakes) in the right spot.
    const [errorTarget, setErrorTarget] = useState<'name' | 'options'>('name');
    // Bumped on every new error so the target re-plays its shake, even for the same message twice in a row.
    const [shakeKey, setShakeKey] = useState(0);
    const [saving, setSaving] = useState(false);
    const nameRef = useRef<HTMLDivElement>(null);
    const optionsRef = useRef<HTMLDivElement>(null);

    // Animates the element in place. Re-keying it to restart an animation would remount
    // the settings panel and throw away everything typed into it.
    useEffect(() => {
        if (shakeKey) jiggle(errorTarget === 'options' ? optionsRef.current : nameRef.current);
    }, [shakeKey]);

    const flagError = (message: string, target: 'name' | 'options' = 'name') => {
        setError(message);
        setErrorTarget(target);
        setShakeKey(k => k + 1);
    };

    // A copy of the settings panel's current values, which drives the live preview.
    const [liveSettings, setLiveSettings] = useState<{ type: string; values: Record<string, any> } | null>(null);
    const configRef = useRef<{ getConfig: () => any }>(null);
    // The settings panel's values as first shown, to tell whether anything was edited.
    const baselineConfig = useRef<string | null>(null);
    const savingRef = useRef<Promise<boolean> | null>(null);

    const type = COLUMN_TYPES.find(t => t.id === typeId);
    const ConfigComponent = type ? getConfigComponent(typeId) : null;
    // Choice fields are not usable without choices, so their settings are always on screen.
    const alwaysShowOptions = needsProjectProps(typeId);
    const optionsVisible = alwaysShowOptions || showOptions;

    const attachConfig = (handle: { getConfig: () => any } | null) => {
        configRef.current = handle;
        if (!handle) return;
        const values = handle.getConfig();
        const json = JSON.stringify(values);
        if (baselineConfig.current === null) baselineConfig.current = json;
        // React calls this again whenever the panel re-renders. Only a real change
        // updates state, so it cannot loop.
        setLiveSettings(current => (
            current && current.type === typeId && JSON.stringify(current.values) === json
                ? current
                : { type: typeId, values }
        ));
    };

    const applyType = (nextType: string) => {
        setTypeId(nextType);
        setConfig(nextType === originalType && column ? initialConfigOf(column) : defaultConfigFor(nextType));
        baselineConfig.current = null;
        setPendingType(null);
        setError('');
    };

    // Clears the "add at least one option" error the moment a typed option lands,
    // without waiting for the next save attempt.
    useEffect(() => {
        if (errorTarget !== 'options' || !error) return;
        const options = liveSettings?.values?.options;
        if (Array.isArray(options) && options.some((option: string) => option && option.trim() !== '')) {
            setError('');
        }
    }, [liveSettings, errorTarget, error]);

    const selectType = (nextType: string) => {
        if (nextType === typeId) return;
        // Values already in the sheet are not converted, so check first.
        if (column && nextType !== originalType) setPendingType(nextType);
        else applyType(nextType);
    };

    const save = async (): Promise<boolean> => {
        const trimmed = name.trim();
        const settingsNow = configRef.current?.getConfig() ?? config;
        const configEdited = !!configRef.current && JSON.stringify(settingsNow) !== baselineConfig.current;

        if (!column && !trimmed && typeId === 'text' && !configEdited) return true; // untouched new card
        if (column && trimmed === originalName && typeId === originalType && !configEdited) return true;

        if (!trimmed) {
            flagError('Give the field a name.');
            return false;
        }
        if (takenNames.some(taken => taken.trim().toLowerCase() === trimmed.toLowerCase())) {
            flagError(`This sheet already has a column called "${trimmed}".`);
            return false;
        }
        // Choices pulled from another sheet are validated there, not here — there is
        // no fixed list to check at save time.
        if ((typeId === 'select' || typeId === 'multiselect') && (settingsNow.dataSourceType || 'manual') === 'manual') {
            const typedOptions = Array.isArray(settingsNow.options)
                ? settingsNow.options.filter((option: string) => option && option.trim() !== '')
                : [];
            if (typedOptions.length === 0) {
                flagError('Add at least one option.', 'options');
                return false;
            }
        }

        const settings = { ...settingsNow };
        if (typeId === 'multiselect' && settings.styleVariant) {
            settings.radioStyle = settings.styleVariant;
            delete settings.styleVariant;
        }
        const payload = {
            ...settings,
            columnName: trimmed,
            dataType: typeId,
            min: typeId === 'number' ? settings.min ?? null : undefined,
            max: typeId === 'number' ? settings.max ?? null : undefined,
        };

        setSaving(true);
        setError('');
        try {
            const saved = column
                ? await updateColumn(projectId, tableId, column.id, payload)
                : await addColumn(projectId, tableId, { ...payload, isRequired: required });
            if (!saved) throw new Error('The column could not be saved.');
            onSaved(saved, !!column && typeId !== originalType);
            return true;
        } catch (err) {
            flagError(err instanceof Error ? err.message : 'The column could not be saved.');
            return false;
        } finally {
            setSaving(false);
        }
    };

    useImperativeHandle(ref, () => ({
        commit: () => {
            // A second request while saving must not create the column twice.
            if (!savingRef.current) {
                savingRef.current = save().finally(() => { savingRef.current = null; });
            }
            return savingRef.current;
        },
    }));

    const TypeIcon = type?.icon;

    return (
        <div className={cn('space-y-2', saving && 'pointer-events-none opacity-60')} aria-busy={saving}>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                <div ref={nameRef} className="min-w-0 flex-shrink-0 space-y-1 sm:flex-1">
                    <Input
                        value={name}
                        onChange={(e) => {
                            setName(e.target.value);
                            if (errorTarget === 'name') setError('');
                        }}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                        placeholder="Field name"
                        aria-label="Field name"
                        aria-invalid={errorTarget === 'name' && !!error}
                        aria-describedby={errorTarget === 'name' && error ? 'field-name-error' : undefined}
                        autoFocus={!column}
                        variant={errorTarget === 'name' && error ? 'error' : 'default'}
                        className="h-9 w-full rounded-lg bg-slate-50 py-1 text-sm font-medium"
                    />
                    {errorTarget === 'name' && error && (
                        <p id="field-name-error" role="alert" className="text-xs font-medium text-status-red">
                            {error}
                        </p>
                    )}
                </div>
                <div className="flex items-center gap-1">
                    <CustomDropdown
                        align="end"
                        matchWidth={false}
                        className="min-w-0 flex-1 sm:w-48 sm:flex-none"
                        contentClassName="max-w-[300px]"
                        trigger={
                            <button
                                type="button"
                                aria-label="Field type"
                                className="flex h-9 w-full items-center gap-2 rounded-lg border border-slate-200 bg-card px-3 text-sm text-slate-700 hover:border-slate-300"
                            >
                                <span className="text-slate-400">{TypeIcon || <Type className="h-4 w-4" />}</span>
                                <span className="min-w-0 flex-1 truncate text-left">{type?.label || typeId}</span>
                                <ChevronDown className="h-4 w-4 text-slate-400" />
                            </button>
                        }
                    >
                        <CustomDropdownContent className="max-h-[300px] w-[260px] max-w-none overflow-y-auto p-1">
                            {COLUMN_TYPES.map(option => (
                                <CustomDropdownItem
                                    key={option.id}
                                    type="button"
                                    onClick={() => selectType(option.id)}
                                    className={cn('flex cursor-pointer items-center gap-2 py-2', option.id === typeId && 'text-primary')}
                                >
                                    <span className="text-slate-400">{option.icon}</span>
                                    <span className="text-sm font-medium">{option.label}</span>
                                </CustomDropdownItem>
                            ))}
                        </CustomDropdownContent>
                    </CustomDropdown>
                    <button
                        type="button"
                        onClick={onRemove}
                        title={removeLabel}
                        aria-label={removeLabel}
                        className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-status-red"
                    >
                        <Trash2 className="h-4 w-4" />
                    </button>
                </div>
            </div>

            {column && typeId !== originalType && (
                <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-status-amber">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                    The new type will apply to this column in the sheet. Existing values are not converted.
                </p>
            )}

            {ConfigComponent && !alwaysShowOptions && (
                <button
                    type="button"
                    onClick={() => setShowOptions(!showOptions)}
                    aria-expanded={showOptions}
                    className={cn(
                        'flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors',
                        'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                        showOptions
                            ? 'border-primary/30 bg-primary-soft/60 text-primary'
                            : 'border-slate-200 bg-card text-slate-600 hover:border-slate-300 hover:text-slate-900'
                    )}
                >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    More settings
                    <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showOptions && 'rotate-180')} />
                </button>
            )}

            {/* Stays mounted while collapsed, so its values are never lost. */}
            {ConfigComponent && (
                <div
                    ref={optionsRef}
                    className={cn(!alwaysShowOptions && 'rounded-lg border border-slate-200 p-3', !optionsVisible && 'hidden')}
                >
                    <ConfigComponent
                        key={typeId}
                        ref={attachConfig}
                        initialConfig={config}
                        {...(alwaysShowOptions && { projectId, excludeTableId: tableId })}
                    />
                </div>
            )}
            {errorTarget === 'options' && error && (
                <p role="alert" className="text-xs font-medium text-status-red">{error}</p>
            )}

            {controls}

            <FieldPreview
                projectId={projectId}
                name={formLabel || name}
                dataType={typeId}
                required={required}
                viewOnly={viewOnly}
                settings={liveSettings?.type === typeId ? liveSettings.values : config}
            />

            {saving && (
                <p className="flex items-center gap-2 text-xs text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Saving to the sheet...
                </p>
            )}

            <Dialog open={pendingType !== null} onOpenChange={(isOpen) => !isOpen && setPendingType(null)} className="max-w-sm">
                <DialogContent className="max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Change field type?</DialogTitle>
                        <DialogDescription>
                            &quot;{originalName}&quot; may already have values in the sheet. They are not converted, and the old type&apos;s settings no longer apply.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" onClick={() => setPendingType(null)} className="popup-button-secondary">
                            Cancel
                        </Button>
                        <Button type="button" onClick={() => pendingType && applyType(pendingType)} className="popup-button-primary">
                            Change type
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
});
