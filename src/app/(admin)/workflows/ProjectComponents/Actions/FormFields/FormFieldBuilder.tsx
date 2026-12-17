'use client';

import { useState, useEffect } from 'react';
import { Plus, GripVertical, Trash2, ChevronDown, Type, Hash, Calendar, Mail, Link, FileText, List, Pencil, Paperclip } from 'lucide-react';
import { Label } from '@/components/ui/Label';
import { Input } from '@/components/ui/Input';
import { cn } from '@/lib/utils';
import { FormDataSourceSelector } from '../ActionBuilder/FormDataSourceSelector';

import { type TextValidationOptions } from '@workflows/grid/ColumnActions/DataTypes/TextConfig';
import { type EmailValidationOptions } from '@workflows/grid/ColumnActions/DataTypes/EmailConfig';
import { type UrlValidationOptions } from '@workflows/grid/ColumnActions/DataTypes/UrlConfig';
import { type DateFormat } from '@workflows/grid/ColumnActions/DataTypes/DateConfig';

import { FormField } from './types';
import { TextInput } from './TextInput';
import { NumberInput } from './NumberInput';
import { DateInput } from './DateInput';
import { SingleSelectInput } from './SingleSelectInput';
import { MultiSelectInput } from './MultiSelectInput';
import { EmailInput } from './EmailInput';
import { UrlInput } from './UrlInput';
import { AttachmentInput } from './AttachmentInput';






interface FormFieldBuilderProps {
    projectId?: string;
    tableId: string;
    onTableChange: (tableId: string) => void;
    selectedFields: FormField[];
    onFieldsChange: (fields: FormField[]) => void;
    className?: string;
    /** Mode for fields added via this builder - 'readonly' shows info, 'editable' lets staff fill */
    fieldMode?: 'readonly' | 'editable';
    /** Hide the table selector (useful when showing two builders for same table) */
    hideTableSelector?: boolean;
    /** Custom title for the section */
    sectionTitle?: string;
    /** Custom help text for the section */
    sectionHelpText?: string;
}

// Map column data types to icons
const getTypeIcon = (dataType: string) => {
    const iconMap: Record<string, React.ReactNode> = {
        'text': <Type className="w-4 h-4" />,
        'number': <Hash className="w-4 h-4" />,
        'date': <Calendar className="w-4 h-4" />,
        'email': <Mail className="w-4 h-4" />,
        'url': <Link className="w-4 h-4" />,
        'textarea': <FileText className="w-4 h-4" />,
        'select': <List className="w-4 h-4" />,
        'attachment': <Paperclip className="w-4 h-4" />,
    };
    return iconMap[dataType] || <Type className="w-4 h-4" />;
};

// Map column data type to form input type
const mapDataTypeToInputType = (dataType: string): 'text' | 'number' | 'date' | 'email' | 'url' | 'textarea' | 'select' | 'multiselect' | 'attachment' => {
    const typeMap: Record<string, 'text' | 'number' | 'date' | 'email' | 'url' | 'textarea' | 'select' | 'multiselect' | 'attachment'> = {
        'text': 'text',
        'Text': 'text',
        'number': 'number',
        'Number': 'number',
        'date': 'date',
        'Date': 'date',
        'datetime': 'date',
        'DateTime': 'date',
        'created_at': 'date',
        'createdAt': 'date',
        'email': 'email',
        'Email': 'email',
        'url': 'url',
        'URL': 'url',
        'Url': 'url',
        'textarea': 'textarea',
        'Textarea': 'textarea',
        'long_text': 'textarea',
        'Long Text': 'textarea',
        'select': 'select',
        'Select': 'select',
        'single_select': 'select',
        'Single Select': 'select',
        'multiselect': 'multiselect',
        'MultiSelect': 'multiselect',
        'multi_select': 'multiselect',
        'attachment': 'attachment',
        'Attachment': 'attachment',
    };
    return typeMap[dataType] || 'text';
};

import { SortableList } from '@/components/ui/SortableList';

export function FormFieldBuilder({
    projectId,
    tableId,
    onTableChange,
    selectedFields,
    onFieldsChange,
    className,
    fieldMode = 'editable',
    hideTableSelector = false,
    sectionTitle,
    sectionHelpText
}: FormFieldBuilderProps) {
    const [tables, setTables] = useState<{ id: string; name: string }[]>([]);
    const [columns, setColumns] = useState<Column[]>([]);
    const [loadingTables, setLoadingTables] = useState(false);
    const [loadingColumns, setLoadingColumns] = useState(false);
    const [isAddingField, setIsAddingField] = useState(false);
    const [previewValues, setPreviewValues] = useState<Record<string, any>>({});
    const [editingLabel, setEditingLabel] = useState<string | null>(null);
    const [labelEditValue, setLabelEditValue] = useState<string>('');


    // Update Column interface to include number constraints + display settings
    interface Column {
        id: string;
        name: string;
        dataType: string;
        options?: string[];
        textValidation?: TextValidationOptions;
        emailValidation?: EmailValidationOptions;
        urlValidation?: UrlValidationOptions;
        dateFormat?: DateFormat;
        customDateFormat?: string;
        dateValidation?: { startYear?: number; endYear?: number };
        timeValidation?: { startTime?: string; endTime?: string };
        min?: number;
        max?: number;
        showCommas?: boolean;
        isNullable?: boolean;
        displayStyle?: 'dropdown' | 'radio' | 'search' | 'list';
        radioStyle?: 'default' | 'card' | 'pill';
        dataSourceType?: 'manual' | 'table';
        sourceTableId?: string;
        sourceColumnId?: string;
    }

    // Fetch tables
    useEffect(() => {
        if (!projectId) return;

        const fetchTables = async () => {
            setLoadingTables(true);
            try {
                const response = await fetch(`/api/admin/projects/${projectId}/tables`, {
                    credentials: 'include',
                });
                const data = await response.json();
                if (data.success && data.data) {
                    // Map API response to our table structure
                    setTables(data.data.map((t: any) => ({
                        id: t.id,
                        name: t.displayName || t.tableName || t.name,
                    })));
                }
            } catch (error) {
                console.error('Failed to fetch tables:', error);
            } finally {
                setLoadingTables(false);
            }
        };

        fetchTables();
    }, [projectId]);

    // Helper function to map API column data to our Column interface
    const mapColumnData = (c: any): Column => ({
        id: c.id,
        name: c.displayName || c.columnName || c.name,
        dataType: c.dataType || 'text',
        options: c.data?.config?.options || [],
        textValidation: c.data?.config ? {
            minLetters: c.data.config.minLetters,
            maxLetters: c.data.config.maxLetters,
            minWords: c.data.config.minWords,
            maxWords: c.data.config.maxWords,
        } : undefined,
        emailValidation: c.data?.config?.emailValidation,
        urlValidation: c.data?.config?.urlValidation,
        dateFormat: c.data?.config?.dateFormat,
        customDateFormat: c.data?.config?.customDateFormat,
        dateValidation: c.data?.config ? {
            startYear: c.data.config.startYear ?? c.data.config.dateValidation?.startYear,
            endYear: c.data.config.endYear ?? c.data.config.dateValidation?.endYear,
        } : undefined,
        timeValidation: (c.data?.config?.startTime || c.data?.config?.endTime || c.data?.config?.timeValidation?.startTime || c.data?.config?.timeValidation?.endTime) ? {
            startTime: c.data?.config?.startTime ?? c.data?.config?.timeValidation?.startTime,
            endTime: c.data?.config?.endTime ?? c.data?.config?.timeValidation?.endTime,
        } : undefined,
        min: c.data?.config?.min,
        max: c.data?.config?.max,
        showCommas: typeof c.data?.config?.showCommas === 'boolean' ? c.data.config.showCommas : undefined,
        dataSourceType: c.data?.config?.dataSourceType,
        sourceTableId: c.data?.config?.sourceTableId,
        sourceColumnId: c.data?.config?.sourceColumnId,
        displayStyle: c.data?.config?.displayStyle,
        radioStyle: c.data?.config?.radioStyle,
        isNullable: c.isNullable ?? c.data?.config?.isNullable ?? true,
        ...(c.data?.config && {
            config: {
                allowedExtensions: c.data.config.allowedExtensions,
                maxFileSize: c.data.config.maxFileSize,
                enableImageCompression: c.data.config.enableImageCompression,
                compressionQuality: c.data.config.compressionQuality,
            }
        }), // Include attachment config
    } as Column);

    // Fetch columns when table changes
    useEffect(() => {
        if (!projectId || !tableId) {
            setColumns([]);
            return;
        }

        const fetchColumns = async () => {
            setLoadingColumns(true);
            try {
                const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}/columns`, {
                    credentials: 'include',
                });
                const data = await response.json();
                if (data.success && data.data) {
                    // Map API response to our column structure
                    setColumns(data.data.map(mapColumnData));
                }
            } catch (error) {
                console.error('Failed to fetch columns:', error);
            } finally {
                setLoadingColumns(false);
            }
        };

        fetchColumns();
    }, [projectId, tableId]);

    const availableColumns = columns.filter(
        col => !selectedFields.some(f => f.columnId === col.id)
    );

    // Fetch fresh column data
    const fetchFreshColumn = async (columnId: string): Promise<Column | null> => {
        if (!projectId || !tableId) return null;

        try {
            const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}/columns`, {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success && data.data) {
                const column = data.data.find((c: any) => c.id === columnId);
                if (column) {
                    return mapColumnData(column);
                }
            }
            return null;
        } catch (error) {
            console.error('Failed to fetch fresh column data:', error);
            return null;
        }
    };

    // Refresh columns list
    const refreshColumns = async () => {
        if (!projectId || !tableId) return;

        try {
            const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}/columns`, {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success && data.data) {
                setColumns(data.data.map(mapColumnData));
            }
        } catch (error) {
            console.error('Failed to refresh columns:', error);
        }
    };

    const addField = async (column: Column) => {
        // Fetch fresh column data from database
        const freshColumn = await fetchFreshColumn(column.id);
        const columnToUse = freshColumn || column; // Fallback to cached column if fetch fails

        // Determine input type to check if radioStyle is relevant
        const inputType = mapDataTypeToInputType(columnToUse.dataType);
        const displayStyle = columnToUse.displayStyle;

        // Only save radioStyle when it's relevant:
        // - For single select: only when displayStyle is 'radio'
        // - For multi select: only when displayStyle is 'list'
        // - For dropdown/search: don't save radioStyle
        let radioStyle: 'default' | 'card' | 'pill' | undefined = undefined;
        if (inputType === 'select' && displayStyle === 'radio') {
            radioStyle = columnToUse.radioStyle;
        } else if (inputType === 'multiselect' && displayStyle === 'list') {
            radioStyle = columnToUse.radioStyle;
        }

        const newField: FormField = {
            columnId: columnToUse.id,
            columnName: columnToUse.name,
            dataType: columnToUse.dataType,
            required: fieldMode === 'editable' ? (columnToUse.isNullable === false) : false, // Only editable fields can be required
            mode: fieldMode, // Set mode based on which section this field is added to
            options: columnToUse.options,
            textValidation: columnToUse.textValidation,
            emailValidation: columnToUse.emailValidation,
            urlValidation: columnToUse.urlValidation,
            dateFormat: columnToUse.dateFormat,
            customDateFormat: columnToUse.customDateFormat,
            dateValidation: columnToUse.dateValidation,
            timeValidation: columnToUse.timeValidation,
            min: columnToUse.min,
            max: columnToUse.max,
            showCommas: columnToUse.showCommas,
            dataSourceType: (columnToUse as any).dataSourceType,
            sourceTableId: (columnToUse as any).sourceTableId,
            sourceColumnId: (columnToUse as any).sourceColumnId,
            displayStyle: columnToUse.displayStyle,
            radioStyle: radioStyle,
            config: (columnToUse as any).config, // Include attachment config (allowedExtensions, maxFileSize)
        };
        onFieldsChange([...selectedFields, newField]);
        setIsAddingField(false);

        // Refresh the columns list to keep it in sync
        await refreshColumns();
    };

    const removeField = (columnId: string) => {
        onFieldsChange(
            selectedFields
                .filter(f => f.columnId !== columnId)
                // Clear any conditions that depended on the removed field
                .map(f => (f.showIf?.fieldId === columnId ? { ...f, showIf: undefined } : f))
        );
    };

    const updateFieldShowIf = (columnId: string, showIf: FormField['showIf']) => {
        onFieldsChange(
            selectedFields.map(f =>
                f.columnId === columnId ? { ...f, showIf } : f
            )
        );
    };

    const toggleRequired = (columnId: string) => {
        onFieldsChange(
            selectedFields.map(f =>
                f.columnId === columnId ? { ...f, required: !f.required } : f
            )
        );
    };

    const updateFieldLabel = (columnId: string, label: string) => {
        onFieldsChange(
            selectedFields.map(f =>
                f.columnId === columnId ? { ...f, label: label || undefined } : f
            )
        );
    };

    const selectedTable = tables.find(t => t.id === tableId);

    // Render form field preview based on data type
    const internalRenderFieldPreview = (field: FormField) => {
        // Merge field with column data to get complete config
        const columnData = columns.find(col => col.id === field.columnId);
        const fieldDataType = columnData?.dataType || field.dataType || 'text';
        const inputType = mapDataTypeToInputType(fieldDataType);
        const value = previewValues[field.columnId] ?? '';
        const onChange = (val: any) => setPreviewValues(prev => ({ ...prev, [field.columnId]: val }));

        // Create merged field with column data (column data takes precedence)
        const columnName = columnData?.name || field.columnName || 'Unknown Field';
        const displayName = field.label || columnName; // Use custom label or column name
        const mergedField: FormField = columnData ? {
            ...field,
            columnName: displayName, // Use custom label or column name
            dataType: fieldDataType,
            options: columnData.options ?? field.options,
            textValidation: columnData.textValidation ?? field.textValidation,
            emailValidation: columnData.emailValidation ?? field.emailValidation,
            urlValidation: columnData.urlValidation ?? field.urlValidation,
            dateFormat: columnData.dateFormat ?? field.dateFormat,
            customDateFormat: columnData.customDateFormat ?? field.customDateFormat,
            dateValidation: columnData.dateValidation ?? field.dateValidation,
            timeValidation: columnData.timeValidation ?? field.timeValidation,
            min: columnData.min ?? field.min,
            max: columnData.max ?? field.max,
            showCommas: columnData.showCommas ?? field.showCommas,
            displayStyle: columnData.displayStyle ?? field.displayStyle,
            radioStyle: columnData.radioStyle ?? field.radioStyle,
            dataSourceType: columnData.dataSourceType ?? field.dataSourceType,
            sourceTableId: columnData.sourceTableId ?? field.sourceTableId,
            sourceColumnId: columnData.sourceColumnId ?? field.sourceColumnId,
            config: (columnData as any).config ?? field.config, // Include attachment config
        } : field;

        switch (inputType) {
            case 'text':
                return <TextInput field={mergedField} value={value} onChange={onChange} />;
            case 'url':
                return <UrlInput field={mergedField} value={value} onChange={onChange} />;
            case 'email':
                return <EmailInput field={mergedField} value={value} onChange={onChange} />;
            case 'number':
                return <NumberInput field={mergedField} value={value} onChange={onChange} />;
            case 'textarea':
                return <TextInput field={mergedField} value={value} onChange={onChange} />;
            case 'date':
                return <DateInput field={mergedField} value={value} onChange={onChange} />;
            case 'select':
                return <SingleSelectInput field={mergedField} value={value} onChange={onChange} projectId={projectId} />;
            case 'multiselect':
                // For MultiSelect, value should be array. If string, split it or wrap it.
                // Preview value is stored as string in `previewValues`, so we might need to JSON.parse or handle splitting.
                // However, MultiSelectInput expects array.
                // Let's assume for preview purposes, we manage it as array but `previewValues` record is string -> string.
                // We'll parse/stringify.
                const multiValue = value ? (typeof value === 'string' ? value.split(',') : value) : [];
                return <MultiSelectInput
                    field={mergedField}
                    value={multiValue}
                    onChange={(val) => {
                        // Join with comma for preview storage
                        const stringVal = Array.isArray(val) ? val.join(',') : val;
                        onChange(stringVal);
                    }}
                    projectId={projectId}
                />;
            case 'attachment':
                return <AttachmentInput field={mergedField} value={value} onChange={onChange} />;
            default:
                return <TextInput field={mergedField} value={value} onChange={onChange} />;
        }
    };

    return (
        <div className={cn('space-y-4 w-full min-w-0 overflow-hidden', className)}>
            <FormDataSourceSelector
                projectId={projectId}
                tableId={tableId}
                onTableChange={(value) => {
                    onTableChange(value);
                    onFieldsChange([]); // Clear fields when table changes
                }}
                availableColumns={availableColumns}
                loadingColumns={loadingColumns}
                onAddField={addField}
                className="space-y-2"
            />

            {/* Form Preview */}
            {tableId && (
                <div className="border border-slate-200 rounded-xl bg-card shadow-sm overflow-hidden w-full min-w-0">
                    {/* Form Header */}
                    <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-200 rounded-t-xl">
                        <h4 className="text-sm font-semibold text-slate-800 truncate">Form Preview</h4>
                        <p className="text-xs text-slate-500 mt-0.5 truncate">
                            Drag to reorder • {selectedFields.length} field{selectedFields.length !== 1 ? 's' : ''} added
                        </p>
                    </div>

                    {/* Form Fields - using reusable SortableList */}
                    <div className="p-4 bg-card rounded-b-xl w-full min-w-0 min-h-[160px] max-h-[400px] overflow-y-auto no-scrollbar">
                        {selectedFields.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-10 text-center border-2 border-dashed border-slate-100 rounded-lg bg-slate-50/30">
                                <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center mb-3">
                                    <Plus className="w-5 h-5 text-slate-400" />
                                </div>
                                <h5 className="text-sm font-medium text-slate-900">No fields added yet</h5>
                                <p className="text-xs text-slate-500 mt-1 max-w-[200px]">
                                    Use the &quot;Select Field&quot; button above to select columns for your form.
                                </p>
                            </div>
                        ) : (
                            <SortableList
                                items={selectedFields}
                                onReorder={onFieldsChange}
                                className="space-y-3"
                                keyExtractor={(item) => item.columnId || ''}
                                renderItem={(field, index, { isDragging, isDragOver, dragHandleProps }) => {
                                    const columnData = columns.find(col => col.id === field.columnId);
                                    const columnName = columnData?.name || field.columnName || 'Unknown Field';
                                    const displayName = field.label || columnName;
                                    const displayType = columnData?.dataType || field.dataType || 'text';
                                    const isEditingLabel = editingLabel === field.columnId;

                                    // Fields earlier in the list that can gate this field's visibility.
                                    // Restricted to manually-configured single-select fields so we can
                                    // offer a fixed list of values to match against.
                                    const eligibleTriggers = selectedFields.slice(0, index).filter(f => {
                                        const col = columns.find(c => c.id === f.columnId);
                                        const dt = col?.dataType || f.dataType;
                                        const dataSourceType = col?.dataSourceType || f.dataSourceType;
                                        return mapDataTypeToInputType(dt) === 'select' && dataSourceType !== 'table';
                                    });
                                    const triggerField = field.showIf
                                        ? selectedFields.find(f => f.columnId === field.showIf!.fieldId)
                                        : undefined;
                                    const triggerColumn = triggerField
                                        ? columns.find(c => c.id === triggerField.columnId)
                                        : undefined;
                                    const triggerOptions = triggerColumn?.options || triggerField?.options || [];
                                    const showConditionRow = eligibleTriggers.length > 0 || !!field.showIf;

                                    return (
                                        <div
                                            key={field.columnId}
                                            className={cn(
                                                "group relative bg-card rounded-lg p-3 border transition-all duration-200 overflow-visible w-full min-w-0",

                                                // Default State
                                                !isDragging && !isDragOver && "border-slate-200 shadow-sm hover:border-slate-300 hover:shadow-md",

                                                // Dragging State
                                                isDragging && "opacity-40 scale-[0.98] border-slate-300 shadow-none grayscale rotate-1 z-50",

                                                // Drag Over State
                                                isDragOver && !isDragging && "border-primary border-2 bg-primary-soft/30 z-20",

                                                // Cursor handled by handle
                                            )}
                                        >
                                            {/* Action Bar (Top Right) */}
                                            <div className="absolute top-2 right-2 flex items-center gap-2 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity z-10">
                                                <button
                                                    type="button"
                                                    onClick={() => toggleRequired(field.columnId)}
                                                    className={cn(
                                                        'text-[10px] font-medium px-2 py-1 rounded-md transition-colors border',
                                                        field.required
                                                            ? 'bg-primary-soft text-primary border-primary-line dark:bg-primary-soft/20 dark:border-primary-line/30'
                                                            : 'bg-card text-slate-500 border-slate-200 hover:border-slate-300 shadow-sm'
                                                    )}
                                                >
                                                    {field.required ? 'Required' : 'Optional'}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => removeField(field.columnId)}
                                                    className="p-1.5 text-slate-400 hover:text-status-red hover:bg-red-50 rounded-md transition-colors"
                                                    title="Remove field"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            </div>

                                            <div className="flex items-start gap-3">
                                                {/* Drag Handle */}
                                                <div
                                                    {...dragHandleProps}
                                                    className="mt-2.5 cursor-grab active:cursor-grabbing text-slate-300 hover:text-slate-400 focus:outline-none"
                                                >
                                                    <GripVertical className="w-4 h-4" />
                                                </div>

                                                {/* Field Content */}
                                                <div className="flex-1 space-y-3 min-w-0 overflow-hidden">
                                                    {/* Field Header info */}
                                                    <div className={cn("flex items-center pr-20", isEditingLabel && "py-2")}>
                                                        <div className="flex items-start gap-2 flex-1 min-w-0">
                                                            <div className="p-1 rounded bg-slate-100 text-slate-500 flex-shrink-0">
                                                                {getTypeIcon(displayType)}
                                                            </div>
                                                            <div className="min-w-0 flex-1 overflow-hidden">
                                                                {isEditingLabel ? (
                                                                    <Input
                                                                        value={labelEditValue}
                                                                        onChange={(e) => setLabelEditValue(e.target.value)}
                                                                        onBlur={() => {
                                                                            updateFieldLabel(field.columnId, labelEditValue);
                                                                            setEditingLabel(null);
                                                                        }}
                                                                        onKeyDown={(e) => {
                                                                            if (e.key === 'Enter') {
                                                                                updateFieldLabel(field.columnId, labelEditValue);
                                                                                setEditingLabel(null);
                                                                            } else if (e.key === 'Escape') {
                                                                                setEditingLabel(null);
                                                                                setLabelEditValue('');
                                                                            }
                                                                        }}
                                                                        autoFocus
                                                                        className="h-9 text-sm"
                                                                        placeholder={columnName}
                                                                    />
                                                                ) : (
                                                                    <div
                                                                        className="flex items-center gap-1.5 cursor-pointer [&:hover_.pencil-icon]:opacity-100"
                                                                        onClick={() => {
                                                                            setEditingLabel(field.columnId);
                                                                            setLabelEditValue(field.label || '');
                                                                        }}
                                                                    >
                                                                        <Label className="text-sm font-medium text-slate-700 block truncate">
                                                                            {displayName}
                                                                            {field.required && <span className="text-status-red ml-0.5">*</span>}
                                                                        </Label>
                                                                        <Pencil className="pencil-icon w-3 h-3 text-slate-400 opacity-0 transition-opacity flex-shrink-0" />
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className="min-w-0 overflow-hidden">
                                                        {internalRenderFieldPreview(field)}
                                                    </div>

                                                    {showConditionRow && (
                                                        <div className="flex flex-wrap items-center gap-2 pt-2 mt-1 border-t border-slate-100 text-xs">
                                                            <span className="text-slate-400 font-medium flex-shrink-0">Show only if</span>
                                                            <select
                                                                value={field.showIf?.fieldId || ''}
                                                                onChange={(e) => {
                                                                    const triggerId = e.target.value;
                                                                    if (!triggerId) {
                                                                        updateFieldShowIf(field.columnId, undefined);
                                                                        return;
                                                                    }
                                                                    const trigCol = columns.find(c => c.id === triggerId);
                                                                    const firstOption = trigCol?.options?.[0] || '';
                                                                    updateFieldShowIf(field.columnId, { fieldId: triggerId, value: firstOption });
                                                                }}
                                                                className="h-7 rounded-md border border-slate-200 bg-card px-1.5 text-xs text-slate-700 max-w-[140px]"
                                                            >
                                                                <option value="">No condition</option>
                                                                {eligibleTriggers.map(tf => {
                                                                    const tCol = columns.find(c => c.id === tf.columnId);
                                                                    return (
                                                                        <option key={tf.columnId} value={tf.columnId}>
                                                                            {tf.label || tCol?.name || tf.columnName}
                                                                        </option>
                                                                    );
                                                                })}
                                                            </select>
                                                            {field.showIf?.fieldId && (
                                                                <>
                                                                    <span className="text-slate-400 flex-shrink-0">equals</span>
                                                                    <select
                                                                        value={field.showIf.value}
                                                                        onChange={(e) => updateFieldShowIf(field.columnId, {
                                                                            fieldId: field.showIf!.fieldId,
                                                                            value: e.target.value,
                                                                        })}
                                                                        className="h-7 rounded-md border border-slate-200 bg-card px-1.5 text-xs text-slate-700 max-w-[120px]"
                                                                    >
                                                                        {triggerOptions.map(opt => (
                                                                            <option key={opt} value={opt}>{opt}</option>
                                                                        ))}
                                                                    </select>
                                                                </>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                }}
                            />
                        )}
                    </div>
                </div>
            )}

            {/* Empty State when no table selected */}
            {!tableId && (
                <div className="border border-dashed border-slate-200 rounded-xl p-6 text-center">
                    <FileText className="w-10 h-10 mx-auto mb-3 text-slate-300" />
                    <p className="text-sm text-slate-500">Select a source sheet to start building your form</p>
                </div>
            )}
        </div>
    );
}

export default FormFieldBuilder;
