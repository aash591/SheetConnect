'use client';

import { useState, useEffect, useRef, useMemo, useId } from 'react';
import { Send, Eye, Smartphone, Monitor, Pencil, Users, User, Loader2, GripVertical } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/Dialog';
import { ModalButtonPrimary, ModalButtonSecondary } from '@/components/ui/Modal';
import { SortableList } from '@/components/ui/SortableList';

// Import Form Field Components
import { TextInput } from './FormFields/TextInput';
import { NumberInput } from './FormFields/NumberInput';
import { DateInput } from './FormFields/DateInput';
import { SingleSelectInput } from './FormFields/SingleSelectInput';
import { MultiSelectInput } from './FormFields/MultiSelectInput';
import { EmailInput } from './FormFields/EmailInput';
import { UrlInput } from './FormFields/UrlInput';
import { AttachmentInput } from './FormFields/AttachmentInput';
import { WhoDidInput } from './FormFields/WhoDidInput';
import { ReadOnlyField, ReadOnlyFieldGroup } from './FormFields/ReadOnlyField';
import { FormField as BaseFormField } from './FormFields/types';
import { evaluateCondition, operatorTakesNoValue } from './ActionBuilder/conditionOperators';
import { cn } from '@/lib/utils';
import { SkeletonForm, Skeleton } from '@/components/ui/Skeleton';

import { type TextValidationOptions } from '@workflows/grid/ColumnActions/DataTypes/TextConfig';
import { type EmailValidationOptions } from '@workflows/grid/ColumnActions/DataTypes/EmailConfig';
import { type UrlValidationOptions } from '@workflows/grid/ColumnActions/DataTypes/UrlConfig';
import { type DateFormat } from '@workflows/grid/ColumnActions/DataTypes/DateConfig';
import {
    buildSerializedDateCell,
    excelSerialToJSDate,
    formatCellDisplayValue,
    isDateColumnType,
    isExcelDateSerial,
    resolveCellDate,
} from '@/lib/utils/cell-value';

interface FormField extends Omit<Partial<BaseFormField>, 'min' | 'max'> {
    columnId?: string;
    id?: string;
    label: string;
    type: string;
    required?: boolean;
    placeholder?: string;
    description?: string;
    options?: string[];
    min?: number | string;
    max?: number | string;
    minLength?: number;
    maxLength?: number;
    allowOnlyFutureDates?: boolean;
}

interface ActionWorkflow {
    id: string;
    name: string;
    description?: string | null;
    tableName: string | null;
    tableId?: string | null;
    teamName: string | null;
    stageNumber: number | null;
    isActive: boolean;
    canCreate: boolean;
    canRead: boolean;
    canUpdate: boolean;
    canDelete: boolean;
    formConfig: {
        fields?: FormField[];
    } | null;
}

// Column interface to match FormFieldBuilder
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

interface ActionFormPreviewProps {
    workflow: ActionWorkflow;
    projectId?: string;
    hideHeader?: boolean;
    readOnly?: boolean;
    loadingExistingRowData?: boolean;
    showColumnInfo?: boolean;
    onSubmitSuccess?: (payload?: ActionFormSubmitSuccessPayload) => void;
    hideRequiredToggle?: boolean;
    disableDrag?: boolean;
    excludeWhoDidFields?: boolean; // Exclude who_did fields (for public forms)
    isPublicForm?: boolean; // Whether this is a public form (enables security measures)
    formSessionToken?: string; // Session token for timing validation (public forms)
    taskId?: string; // Task ID if opened from a task
    rowId?: string; // Row ID for fetching existing data for read-only fields
    existingRowData?: Record<string, any> | null; // Pre-fetched row data for read-only fields
    onCancel?: () => void;
    /** Used by the action editor: answers can be tried out but nothing is ever submitted. */
    previewOnly?: boolean;
    /** Removes the Clear / Submit bar where the form is only being configured. */
    hideFooter?: boolean;
}

export interface ActionFormSubmittedField {
    label: string;
    value: string;
    dataType?: string;
    attachmentUrl?: string;
}

export interface ActionFormSubmitSuccessPayload {
    submittedFields: ActionFormSubmittedField[];
    submittedRowData: Record<string, unknown>;
}


// Map column data type to form input type
const mapDataTypeToInputType = (dataType: string): 'text' | 'number' | 'date' | 'email' | 'url' | 'textarea' | 'select' | 'multiselect' | 'attachment' | 'who_did' => {
    const typeMap: Record<string, 'text' | 'number' | 'date' | 'email' | 'url' | 'textarea' | 'select' | 'multiselect' | 'attachment' | 'who_did'> = {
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
        'updated_at': 'date',
        'updatedAt': 'date',
        'who_did': 'who_did',
        'whoDid': 'who_did',
        'created_by': 'who_did',
        'createdBy': 'who_did',
        'updated_by': 'who_did',
        'updatedBy': 'who_did',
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

// Check if a field is valid (has at least a label or id)
const isValidField = (field: unknown): field is FormField => {
    if (!field || typeof field !== 'object') return false;
    const f = field as Record<string, unknown>;
    return !!(f.label || f.id || f.columnId);
};

// A field with no showIf is always visible. Otherwise it is visible only when
// the referenced field's current answer satisfies the rule, evaluated with the
// same operators and semantics as the Step 1 trigger condition.
function isFieldVisible(field: { showIf?: FormField['showIf'] }, values: Record<string, any>): boolean {
    const showIf = field.showIf;
    if (!showIf || !showIf.fieldId) return true;

    // An unfinished rule (operator needs a value, none chosen yet) must not hide
    // the field — that is what the builder tells the person will happen.
    if (!operatorTakesNoValue(showIf.operator)) {
        const value = showIf.value;
        const missing = Array.isArray(value)
            ? value.length === 0
            : value === undefined || value === null || value === '';
        if (missing) return true;
    }

    return evaluateCondition(showIf, values[showIf.fieldId]);
}

export function ActionFormPreview({ workflow, projectId, hideHeader = false, readOnly = false, loadingExistingRowData = false, showColumnInfo = false, onSubmitSuccess, hideRequiredToggle = false, disableDrag = false, excludeWhoDidFields = false, isPublicForm = false, formSessionToken, taskId, rowId, existingRowData, onCancel, previewOnly = false, hideFooter = false }: ActionFormPreviewProps) {
    const [previewValues, setPreviewValues] = useState<Record<string, any>>({});
    const [columns, setColumns] = useState<Column[]>([]);
    const questionId = useId();
    const editingLayout = !readOnly && !disableDrag && !isPublicForm;
    const [loadingColumns, setLoadingColumns] = useState(() => Boolean(workflow.tableId));
    const [editingLabel, setEditingLabel] = useState<string | null>(null);
    const [labelEditValue, setLabelEditValue] = useState<string>('');
    const [localFields, setLocalFields] = useState<FormField[]>([]);
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [rawColumns, setRawColumns] = useState<any[]>([]); // Store raw column data with columnName
    const [projectName, setProjectName] = useState<string>('');
    const [showRequiredFieldsDialog, setShowRequiredFieldsDialog] = useState(false);
    const [missingRequiredFields, setMissingRequiredFields] = useState<string[]>([]);
    const [draggedFieldId, setDraggedFieldId] = useState<string | null>(null);
    const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
    // Security: Honeypot field for bot detection (should remain empty)
    const [honeypotValue, setHoneypotValue] = useState<string>('');
    // Upload progress tracking: { [fieldId]: { progress: number, uploading: boolean } }
    const [uploadProgress, setUploadProgress] = useState<Record<string, { progress: number; uploading: boolean }>>({});

    // Derived state for form fields - use localFields if available, otherwise workflow formConfig
    // Filter out who_did fields if excludeWhoDidFields is true (for public forms)
    let allFields = (localFields.length > 0 ? localFields : (workflow.formConfig?.fields || [])).filter(isValidField);

    // If excludeWhoDidFields is true, we need to filter out who_did fields after we have column data
    // We'll do this in the renderFieldPreview function
    // If excludeWhoDidFields is true, we need to filter out who_did fields after we have column data
    // We'll do this in the renderFieldPreview function
    const formFields = allFields;
    // Fields that should actually be shown/validated/submitted right now, honoring showIf conditions.
    const visibleFields = formFields.filter(field => isFieldVisible(field, previewValues));
    const showFormSkeleton = loadingColumns || loadingExistingRowData;

    // Group read-only fields for display if not in builder mode (disableDrag is true)
    const displayFields = useMemo(() => {
        if (!disableDrag) return visibleFields;

        const result: (FormField & { isGroup?: boolean; groupFields?: FormField[] })[] = [];
        let currentGroup: FormField[] = [];

        visibleFields.forEach(field => {
            // Check if field is read-only
            if (field.mode === 'readonly') {
                currentGroup.push(field);
            } else {
                if (currentGroup.length > 0) {
                    // Push the group
                    result.push({
                        id: `group-${currentGroup[0].columnId || currentGroup[0].id}`,
                        label: 'Read Only Section',
                        type: 'readonly_group',
                        isGroup: true,
                        groupFields: [...currentGroup]
                    } as any);
                    currentGroup = [];
                }
                result.push(field);
            }
        });

        // Push remaining group
        if (currentGroup.length > 0) {
            result.push({
                id: `group-${currentGroup[0].columnId || currentGroup[0].id}`,
                label: 'Read Only Section',
                type: 'readonly_group',
                isGroup: true,
                groupFields: [...currentGroup]
            } as any);
        }

        return result;
    }, [visibleFields, disableDrag]);

    // Initialize localFields from workflow formConfig
    useEffect(() => {
        if (workflow.formConfig?.fields) {
            setLocalFields(workflow.formConfig.fields.filter(isValidField));
        }
    }, [workflow.formConfig?.fields]);

    // Helper function to map API column data to our Column interface (from FormFieldBuilder)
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
            startYear: c.data.config.startYear,
            endYear: c.data.config.endYear,
        } : undefined,
        timeValidation: (c.data?.config?.timeValidation?.startTime || c.data?.config?.timeValidation?.endTime || c.data?.config?.startTime || c.data?.config?.endTime) ? {
            startTime: c.data?.config?.timeValidation?.startTime || c.data?.config?.startTime,
            endTime: c.data?.config?.timeValidation?.endTime || c.data?.config?.endTime,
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

    // Fetch columns when workflow changes
    useEffect(() => {
        if (!workflow.tableId) {
            setColumns([]);
            return;
        }

        // For public forms, use the public columns endpoint (no auth required)
        // For admin forms, use the authenticated admin endpoint
        if (isPublicForm) {
            if (!workflow.name) {
                setColumns([]);
                return;
            }

            const fetchPublicColumns = async () => {
                setLoadingColumns(true);
                try {
                    const formSlug = workflow.name
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-+|-+$/g, '');
                    const response = await fetch(`/api/public/forms/${formSlug}/columns`);
                    const data = await response.json();
                    if (data.success && data.data) {
                        setRawColumns(data.data);
                        setColumns(data.data.map(mapColumnData));
                    }
                } catch (error) {
                    console.error('Failed to fetch public form columns:', error);
                } finally {
                    setLoadingColumns(false);
                }
            };

            fetchPublicColumns();
        } else {
            if (!projectId) {
                setColumns([]);
                return;
            }

            const fetchColumns = async () => {
                setLoadingColumns(true);
                try {
                    const params = new URLSearchParams();
                    if (workflow.id) params.set('workflowId', workflow.id);
                    if (taskId) params.set('taskId', taskId);
                    const response = await fetch(
                        `/api/admin/projects/${projectId}/tables/${workflow.tableId}/columns${params.toString() ? `?${params.toString()}` : ''}`,
                        {
                        credentials: 'include',
                        }
                    );
                    const data = await response.json();
                    if (data.success && data.data) {
                        setRawColumns(data.data); // Store raw column data
                        setColumns(data.data.map(mapColumnData));
                    }
                } catch (error) {
                    console.error('Failed to fetch columns:', error);
                } finally {
                    setLoadingColumns(false);
                }
            };

            fetchColumns();
        }
    }, [projectId, workflow.id, workflow.tableId, workflow.name, isPublicForm, taskId]);

    // Populate field values from existing row data (runs once after columns load)
    // This populates ALL fields (readonly + editable) so submissions display correctly
    const hasPopulatedExisting = useRef(false);
    useEffect(() => {
        if (hasPopulatedExisting.current) return;
        if (!existingRowData || columns.length === 0 || rawColumns.length === 0 || localFields.length === 0) return;

        const existingValues: Record<string, any> = {};

        for (const field of localFields) {
            const fieldId = field.columnId || field.id || '';
            if (!fieldId) continue;

            const rawCol = rawColumns.find((c: any) => c.id === fieldId);
            const candidateKeys = [
                rawCol?.columnName,
                rawCol?.displayName,
                rawCol?.name,
                fieldId,
            ].filter((key): key is string => typeof key === 'string' && key.length > 0);

            const matchedKey = candidateKeys.find((key) => existingRowData[key] !== undefined);
            if (matchedKey) {
                // Keep raw row value in state and normalize per-field at render time.
                // This keeps view/edit data source identical and avoids mode-specific prefill drift.
                existingValues[fieldId] = existingRowData[matchedKey];
            }
        }

        if (Object.keys(existingValues).length > 0) {
            hasPopulatedExisting.current = true;
            setPreviewValues(prev => ({ ...prev, ...existingValues }));
        }
    }, [existingRowData, columns, rawColumns, localFields]);
    // Fetch project name (skip for public forms - not needed and requires auth)
    useEffect(() => {
        if (!projectId || isPublicForm) return;

        const fetchProjectName = async () => {
            try {
                const response = await fetch(`/api/admin/projects/${projectId}`, {
                    credentials: 'include',
                });
                const data = await response.json();
                if (data.success && data.data?.name) {
                    setProjectName(data.data.name);
                }
            } catch (error) {
                console.error('Failed to fetch project name:', error);
            }
        };

        fetchProjectName();
    }, [projectId, isPublicForm]);

    // Map icons (copied from FormFieldBuilder)
    const getTypeIcon = (dataType: string) => {
        // ... simple mapping or import if possible, but localized is safer for now
        // We'll use a simplified version here or dynamic imports if we can, but let's just use the Lucide icons
        return <Eye className="w-4 h-4" />; // Placeholder or map it similarly
    };

    const handleAnswerChange = (questionId: string, value: any) => {
        setPreviewValues((prev) => ({ ...prev, [questionId]: value }));
    };

    const normalizePrefilledValueForInput = (rawValue: any, dataType: string): any => {
        let value = rawValue;

        // Keep newly selected attachment files intact for controlled field rendering.
        if (isFileObject(value)) {
            return value;
        }

        if (value && typeof value === 'object' && !Array.isArray(value) && !isFileObject(value)) {
            const cellLike = value as Record<string, unknown>;
            if ('v' in cellLike) {
                value = cellLike.v;
            } else if ('a' in cellLike && cellLike.a && typeof cellLike.a === 'object') {
                const attachmentLike = cellLike.a as Record<string, unknown>;
                if ('v' in attachmentLike) {
                    value = attachmentLike.v;
                }
            } else if ('s' in cellLike) {
                // Style-only cell with no value
                value = '';
            }
        }

        if (isDateColumnType(dataType) && typeof value === 'number' && isExcelDateSerial(value)) {
            const d = excelSerialToJSDate(value);
            const yyyy = d.getUTCFullYear();
            const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
            const dd = String(d.getUTCDate()).padStart(2, '0');
            return `${yyyy}-${mm}-${dd}`;
        }

        if (value && typeof value === 'object' && !Array.isArray(value) && !isFileObject(value)) {
            return formatCellDisplayValue(value, dataType);
        }

        if (mapDataTypeToInputType(dataType) === 'number' && typeof value === 'string') {
            return value.replace(/,/g, '').trim();
        }

        return value;
    };

    const updateFieldLabel = async (columnId: string, label: string) => {
        if (!projectId || !workflow.id) {
            console.error('Missing projectId or workflow.id');
            return;
        }

        // Update local state optimistically
        const updatedFields = localFields.length > 0
            ? localFields.map(f =>
                f.columnId === columnId ? { ...f, label: label } : f
            )
            : (workflow.formConfig?.fields || []).map((f: any) =>
                (f.columnId || f.id) === columnId ? { ...f, label: label } : f
            );

        setLocalFields(updatedFields);

        // Build formConfig structure - preserve all existing config including publicAccess
        const existingConfig = (workflow.formConfig as any) || {};
        const formConfigData = {
            ...existingConfig, // Preserve all existing properties (publicAccess, trigger, etc.)
            actionType: existingConfig.actionType || 'form',
            fields: updatedFields.map(field => ({
                columnId: field.columnId || field.id || '',
                required: field.required || false,
                label: field.label || undefined,
                mode: field.mode || 'editable',
                showIf: field.showIf,
            })),
        };

        try {
            const response = await fetch(`/api/admin/projects/${projectId}/workflows/${workflow.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    formConfig: formConfigData,
                }),
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(data.error || 'Failed to update label');
            }

            // Update successful - local state already updated
        } catch (err) {
            console.error('Error updating label:', err);
            // Revert local state on error
            setLocalFields(workflow.formConfig?.fields?.filter(isValidField) || []);
        }
    };

    const handleReorder = (newFields: FormField[]) => {
        setLocalFields(newFields);

        // Update the workflow formConfig with new order - preserve all existing config including publicAccess
        if (projectId && workflow.id) {
            const existingConfig = (workflow.formConfig as any) || {};
            const formConfigData = {
                ...existingConfig, // Preserve all existing properties (publicAccess, trigger, assignments, etc.)
                actionType: existingConfig.actionType || 'form',
                fields: newFields.map(field => ({
                    columnId: field.columnId || field.id || '',
                    required: field.required || false,
                    label: field.label || undefined,
                    mode: field.mode || 'editable',
                    showIf: field.showIf,
                })),
            };

            fetch(`/api/admin/projects/${projectId}/workflows/${workflow.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    formConfig: formConfigData,
                }),
            }).catch(err => {
                console.error('Error updating field order:', err);
                // Optionally revert on error
            });
        }
    };

    // Removed: const handleDragStart = (e: React.DragEvent, fieldId: string) => {
    // Removed:     setDraggedFieldId(fieldId);
    // Removed:     e.dataTransfer.effectAllowed = 'move';
    // Removed:     e.dataTransfer.setData('text/plain', fieldId);
    // Removed: };

    // Removed: const handleDragOver = (e: React.DragEvent, index: number) => {
    // Removed:     e.preventDefault();
    // Removed:     e.dataTransfer.dropEffect = 'move';
    // Removed:     setDragOverIndex(index);
    // Removed: };

    // Removed: const handleDragLeave = () => {
    // Removed:     setDragOverIndex(null);
    // Removed: };

    // Removed: const handleDrop = (e: React.DragEvent, dropIndex: number) => {
    // Removed:     e.preventDefault();
    // Removed:     setDragOverIndex(null);

    // Removed:     if (!draggedFieldId) return;

    // Removed:     const draggedIndex = formFields.findIndex(f => (f.columnId || f.id) === draggedFieldId);
    // Removed:     if (draggedIndex === -1 || draggedIndex === dropIndex) {
    // Removed:         setDraggedFieldId(null);
    // Removed:         return;
    // Removed:     }

    // Removed:     const newFields = [...formFields];
    // Removed:     const [removed] = newFields.splice(draggedIndex, 1);
    // Removed:     newFields.splice(dropIndex, 0, removed);

    // Removed:     setLocalFields(newFields);

    // Removed:     // Update the workflow formConfig with new order
    // Removed:     if (projectId && workflow.id) {
    // Removed:         const formConfigData = {
    // Removed:             actionType: (workflow.formConfig as any)?.actionType || 'form',
    // Removed:             fields: newFields.map(field => ({
    // Removed:                 columnId: field.columnId || field.id || '',
    // Removed:                 required: field.required || false,
    // Removed:                 label: field.label || undefined,
    // Removed:             })),
    // Removed:             ...((workflow.formConfig as any)?.assignments && {
    // Removed:                 assignments: (workflow.formConfig as any).assignments,
    // Removed:             }),
    // Removed:         };

    // Removed:         fetch(`/api/admin/projects/${projectId}/workflows/${workflow.id}`, {
    // Removed:             method: 'PUT',
    // Removed:             headers: { 'Content-Type': 'application/json' },
    // Removed:             credentials: 'include',
    // Removed:             body: JSON.stringify({
    // Removed:                 formConfig: formConfigData,
    // Removed:             }),
    // Removed:         }).catch(err => {
    // Removed:             console.error('Error updating field order:', err);
    // Removed:         });
    // Removed:     }

    // Removed:     setDraggedFieldId(null);
    // Removed: };

    // Removed: const handleDragEnd = () => {
    // Removed:     setDraggedFieldId(null);
    // Removed:     setDragOverIndex(null);
    // Removed: };

    const toggleRequired = async (columnId: string) => {
        if (!projectId || !workflow.id) {
            console.error('Missing projectId or workflow.id');
            return;
        }

        // Update local state optimistically
        const updatedFields = localFields.length > 0
            ? localFields.map(f =>
                f.columnId === columnId ? { ...f, required: !f.required } : f
            )
            : (workflow.formConfig?.fields || []).map((f: any) =>
                (f.columnId || f.id) === columnId ? { ...f, required: !(f.required || false) } : f
            );

        setLocalFields(updatedFields);

        // Build formConfig structure - preserve all existing config including publicAccess
        const existingConfig = (workflow.formConfig as any) || {};
        const formConfigData = {
            ...existingConfig, // Preserve all existing properties (publicAccess, trigger, etc.)
            actionType: existingConfig.actionType || 'form',
            fields: updatedFields.map(field => ({
                columnId: field.columnId || field.id || '',
                required: field.required || false,
                label: field.label || undefined,
                mode: field.mode || 'editable',
                showIf: field.showIf,
            })),
        };

        try {
            const response = await fetch(`/api/admin/projects/${projectId}/workflows/${workflow.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    formConfig: formConfigData,
                }),
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(data.error || 'Failed to update required status');
            }

            // Update successful - local state already updated
        } catch (err) {
            console.error('Error updating required status:', err);
            // Revert local state on error
            setLocalFields(workflow.formConfig?.fields?.filter(isValidField) || []);
            // You could show an error toast here if needed
        }
    };

    // Type guard to check if value is a File object
    const isFileObject = (value: any): value is File => {
        return value != null &&
            typeof value === 'object' &&
            typeof value.name === 'string' &&
            typeof value.size === 'number' &&
            typeof value.type === 'string' &&
            'lastModified' in value;
    };

    const isAutoGeneratedFieldType = (dataType: string): boolean => {
        return dataType === 'created_at' || dataType === 'createdAt' ||
            dataType === 'updated_at' || dataType === 'updatedAt' ||
            dataType === 'who_did' || dataType === 'whoDid' ||
            dataType === 'created_by' || dataType === 'createdBy' ||
            dataType === 'updated_by' || dataType === 'updatedBy';
    };

    const unwrapCellLikeValue = (value: unknown): unknown => {
        if (!value || typeof value !== 'object' || Array.isArray(value) || isFileObject(value)) {
            return value;
        }

        const obj = value as Record<string, unknown>;
        if ('v' in obj) return obj.v;

        if ('a' in obj && obj.a && typeof obj.a === 'object') {
            const aObj = obj.a as Record<string, unknown>;
            if ('v' in aObj) return aObj.v;
        }

        return value;
    };

    const isEmptyFormValue = (value: unknown): boolean => {
        if (value === undefined || value === null) return true;
        if (typeof value === 'string') return value.trim() === '';
        if (Array.isArray(value)) return value.length === 0;
        return false;
    };

    const getExistingFieldValue = (params: {
        fieldId: string;
        columnName: string;
        rawColumn?: any;
    }): unknown => {
        if (!existingRowData) return undefined;

        const { fieldId, columnName, rawColumn } = params;
        const candidateKeys = [
            columnName,
            rawColumn?.displayName,
            rawColumn?.name,
            rawColumn?.columnName,
            fieldId,
        ].filter((key): key is string => typeof key === 'string' && key.length > 0);

        const matchedKey = candidateKeys.find((key) => existingRowData[key] !== undefined);
        return matchedKey ? existingRowData[matchedKey] : undefined;
    };

    const isCellValueObject = (value: unknown): value is { v: unknown; s?: unknown } => {
        return !!value
            && typeof value === 'object'
            && !Array.isArray(value)
            && !isFileObject(value)
            && 'v' in (value as Record<string, unknown>);
    };

    const buildDateCellValue = (
        value: string | Date,
        dateFormat?: string,
        customDateFormat?: string,
        dataType?: string,
    ) => {
        const resolvedDate = value instanceof Date ? value : resolveCellDate(value, dataType);
        if (!resolvedDate) {
            return value;
        }

        return buildSerializedDateCell(resolvedDate, {
            dateFormat,
            customDateFormat,
        });
    };

    const handleSubmit = async () => {
        if (previewOnly) return;

        if (!projectId || !workflow.tableId) {
            setSubmitError('Missing project ID or table ID');
            return;
        }

        const isUpdate = !!rowId;

        setSubmitting(true);
        setSubmitError(null);

        try {
            // 1. Validate required fields - collect all missing fields
            // Exclude auto-generated fields (created_at, updated_at, who_did) from validation
            const missingFields: string[] = [];
            for (const field of visibleFields) {
                const fieldId = field.columnId || field.id || '';
                const value = previewValues[fieldId];
                const fieldMode = field.mode || 'editable';

                // Read-only fields are display-only and should never block submission.
                if (fieldMode === 'readonly') {
                    continue;
                }

                // Get column data to check dataType
                const columnData = columns.find(col => col.id === fieldId);
                const dataType = columnData?.dataType || field.type || field.dataType || '';

                // Skip validation for auto-generated fields
                const isAutoGenerated = isAutoGeneratedFieldType(dataType);

                if (isAutoGenerated) {
                    // Skip validation for auto-generated fields
                    continue;
                }

                const normalizedValue = unwrapCellLikeValue(value);
                if (
                    field.required &&
                    (
                        normalizedValue === undefined ||
                        normalizedValue === null ||
                        (typeof normalizedValue === 'string' && !normalizedValue.trim())
                    )
                ) {
                    // Get column data to get the actual column name
                    const columnName = columnData?.name || 'Untitled Field';
                    const fieldName = field.label || columnName;
                    missingFields.push(fieldName);
                }
            }

            if (missingFields.length > 0) {
                setMissingRequiredFields(missingFields);
                setShowRequiredFieldsDialog(true);
                setSubmitting(false);
                return;
            }

            // 2. Upload File objects first and get URLs
            // IMPORTANT: Row data must use columnName as keys (not column IDs)
            // The sheet expects data keyed by columnName for proper rendering
            const rowData: Record<string, unknown> = {};
            const submittedFieldLabels: Record<string, string> = {};
            const submittedFieldTypes: Record<string, string> = {};
            const currentTimestamp = new Date();

            // Fetch current user information for who_did fields
            let currentUser: { id: string; name: string } | null = null;
            try {
                const userResponse = await fetch('/api/admin/auth/me', {
                    credentials: 'include',
                });
                if (userResponse.ok) {
                    const userData = await userResponse.json();
                    if (userData.success && userData.data) {
                        currentUser = {
                            id: userData.data.id,
                            name: userData.data.name || 'Unknown',
                        };
                    }
                }
            } catch (err) {
                console.warn('Failed to fetch current user:', err);
            }

            // Process each field value
            for (const field of visibleFields) {
                const fieldId = field.columnId || field.id || '';
                let value = previewValues[fieldId];
                const fieldMode = field.mode || 'editable';

                // Find the column to get the columnName and dataType
                // rawColumns contains the original API response with columnName property
                const rawColumn = rawColumns.find((c: any) => c.id === fieldId);
                const columnName = rawColumn?.columnName || rawColumn?.name;
                const dataType = rawColumn?.dataType || '';
                const isAutoGenerated = isAutoGeneratedFieldType(dataType);

                // Read-only fields are view-only context (especially in triggered/task forms).
                // Do not write them back; keep original sheet cell data untouched.
                if (fieldMode === 'readonly' && !isAutoGenerated) {
                    continue;
                }

                if (!columnName) {
                    console.warn(`Could not find column name for field ID: ${fieldId}`);
                    continue;
                }

                const fieldDisplayLabel =
                    field.label ||
                    rawColumn?.displayName ||
                    rawColumn?.columnName ||
                    rawColumn?.name ||
                    columnName;
                submittedFieldLabels[columnName] = fieldDisplayLabel;
                submittedFieldTypes[columnName] = dataType;

                // Handle created_at and updated_at fields - auto-generate timestamps
                if (dataType === 'created_at' || dataType === 'createdAt' ||
                    dataType === 'updated_at' || dataType === 'updatedAt') {
                    // Get date format from column config
                    // For created_at, check createdAtDateFormat; for updated_at, check updatedAtDateFormat
                    let dateFormat: string | undefined;
                    if (dataType === 'created_at' || dataType === 'createdAt') {
                        dateFormat = rawColumn?.data?.config?.createdAtDateFormat;
                    } else {
                        dateFormat = rawColumn?.data?.config?.updatedAtDateFormat;
                    }
                    // Fallback to dateFormat or default to 'date-only'
                    dateFormat = dateFormat || rawColumn?.data?.config?.dateFormat || 'date-only';
                    const customDateFormat = rawColumn?.data?.config?.customDateFormat;

                    // Format the timestamp according to the date format
                    rowData[columnName] = buildDateCellValue(currentTimestamp, dateFormat, customDateFormat, dataType);
                    continue;
                }

                // Handle who_did fields - auto-generate user information
                if (dataType === 'who_did' || dataType === 'whoDid' ||
                    dataType === 'created_by' || dataType === 'createdBy' ||
                    dataType === 'updated_by' || dataType === 'updatedBy') {
                    // Get whoDidType from column config
                    const whoDidType = rawColumn?.data?.config?.whoDidType || 'created_by';

                    // Store the user name
                    const userName = currentUser?.name || 'Unknown User';

                    // Store the value with Univer cell format (tb: 2 = text wrap clip)
                    rowData[columnName] = {
                        s: { tb: 2 },
                        v: userName
                    };
                    continue;
                }

                const isDateField = isDateColumnType(dataType);
                const preservedDateCell = isDateField && isCellValueObject(value);

                let normalizedValue = preservedDateCell ? value : unwrapCellLikeValue(value);
                if (mapDataTypeToInputType(dataType) === 'number' && typeof normalizedValue === 'string') {
                    normalizedValue = normalizedValue.replace(/,/g, '').trim();
                }

                if (isEmptyFormValue(normalizedValue)) {
                    // For updates, allow optional cleared fields to explicitly clear existing sheet values.
                    if (isUpdate && !field.required) {
                        const existingCellValue = getExistingFieldValue({
                            fieldId,
                            columnName,
                            rawColumn,
                        });
                        const existingUnwrapped = unwrapCellLikeValue(existingCellValue);
                        if (!isEmptyFormValue(existingUnwrapped)) {
                            rowData[columnName] = null;
                        }
                    }

                    // Skip empty values (except for auto-generated fields which are handled above)
                    continue;
                }

                // Handle File objects (for attachment fields)
                if (isFileObject(normalizedValue)) {
                    try {
                        // Set uploading state for this field
                        setUploadProgress(prev => ({
                            ...prev,
                            [fieldId]: { progress: 0, uploading: true }
                        }));

                        const formData = new FormData();
                        formData.append('file', normalizedValue);
                        if (projectName) {
                            formData.append('projectName', projectName);
                        }
                        if (columnName) {
                            formData.append('columnName', columnName);
                        }
                        // SECURITY: Include workflowId and tableId for authorization and validation
                        if (workflow.id) {
                            formData.append('workflowId', workflow.id);
                        }
                        if (workflow.tableId) {
                            formData.append('tableId', workflow.tableId);
                        }

                        // Use XMLHttpRequest for progress tracking
                        const uploadResult = await new Promise<{ success: boolean; url?: string; error?: string }>((resolve, reject) => {
                            const xhr = new XMLHttpRequest();

                            // Track upload progress
                            xhr.upload.addEventListener('progress', (event) => {
                                if (event.lengthComputable) {
                                    const percentComplete = Math.round((event.loaded / event.total) * 100);
                                    setUploadProgress(prev => ({
                                        ...prev,
                                        [fieldId]: { progress: percentComplete, uploading: true }
                                    }));
                                }
                            });

                            xhr.addEventListener('load', () => {
                                try {
                                    const response = JSON.parse(xhr.responseText);
                                    if (xhr.status >= 200 && xhr.status < 300 && response.success) {
                                        resolve({ success: true, url: response.url });
                                    } else {
                                        resolve({ success: false, error: response.error || 'Upload failed' });
                                    }
                                } catch {
                                    resolve({ success: false, error: 'Invalid response from server' });
                                }
                            });

                            xhr.addEventListener('error', () => {
                                resolve({ success: false, error: 'Network error during upload' });
                            });

                            xhr.addEventListener('abort', () => {
                                resolve({ success: false, error: 'Upload cancelled' });
                            });

                            xhr.open('POST', '/api/admin/upload');
                            xhr.withCredentials = true;
                            xhr.send(formData);
                        });

                        // Clear uploading state
                        setUploadProgress(prev => ({
                            ...prev,
                            [fieldId]: { progress: 100, uploading: false }
                        }));

                        if (!uploadResult.success) {
                            throw new Error(uploadResult.error || 'Failed to upload file');
                        }

                        // Use columnName as key with Univer cell format (tb: 2 = text wrap clip)
                        rowData[columnName] = {
                            s: { tb: 2 },
                            v: uploadResult.url
                        };
                    } catch (err) {
                        // Clear uploading state on error
                        setUploadProgress(prev => ({
                            ...prev,
                            [fieldId]: { progress: 0, uploading: false }
                        }));
                        setSubmitError(err instanceof Error ? err.message : 'Failed to upload file');
                        setSubmitting(false);
                        return;
                    }
                } else {
                    const dateFormat = rawColumn?.data?.config?.dateFormat;
                    const customDateFormat = rawColumn?.data?.config?.customDateFormat;

                    let finalValue = normalizedValue;
                    if (isDateField) {
                        if (preservedDateCell) {
                            finalValue = normalizedValue;
                        } else if (typeof normalizedValue === 'string' || normalizedValue instanceof Date) {
                            finalValue = buildDateCellValue(normalizedValue, dateFormat, customDateFormat, dataType);
                        }
                    }

                    rowData[columnName] = isCellValueObject(finalValue)
                        ? finalValue
                        : {
                            s: { tb: 2 },
                            v: finalValue
                        };
                }
            }

            // 3. Submit data to dedicated submissions API
            // If rowId exists, we are UPDATING (PATCH). Otherwise CREATING (POST).
            const endpoint = '/api/admin/submissions';
            const method = isUpdate ? 'PATCH' : 'POST';

            const payload = isUpdate ? {
                // UPDATE payload
                tableId: workflow.tableId,
                rowId,
                updates: rowData,
                submissionWorkflowId: workflow.id,
                ...(taskId && { taskId }),
            } : {
                // CREATE payload
                tableId: workflow.tableId,
                submissionWorkflowId: workflow.id,
                ...(isPublicForm && { workflowId: workflow.id }), // Include workflowId only for public forms to trigger security checks
                data: rowData,
                // If this is a task completion, include taskId to skip creating new tasks
                ...(taskId && { taskId }),
                // Security fields for public forms
                ...(isPublicForm && {
                    _hp: honeypotValue, // Honeypot value (should be empty)
                    _fst: formSessionToken, // Form session token for timing validation
                }),
            };

            const response = await fetch(endpoint, {
                method,
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify(payload),
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(data.error || 'Failed to save form data');
            }

            const submittedFields: ActionFormSubmittedField[] = Object.entries(rowData)
                .map(([columnName, value]) => {
                    const label = submittedFieldLabels[columnName] || columnName;
                    const formatted = formatCellDisplayValue(value);
                    const dataType = submittedFieldTypes[columnName];
                    const isAttachmentField = dataType?.toLowerCase() === 'attachment';
                    const rawAttachmentUrl = value && typeof value === 'object' && !Array.isArray(value) && 'v' in value
                        ? (value as { v?: unknown }).v
                        : value;
                    const attachmentUrl = isAttachmentField && typeof rawAttachmentUrl === 'string'
                        ? rawAttachmentUrl
                        : undefined;

                    if (formatted !== '') {
                        return { label, value: formatted, dataType, attachmentUrl };
                    }

                    return { label, value: '', dataType, attachmentUrl };
                })
                .filter((entry) => entry.value.trim() !== '' || !!entry.attachmentUrl);

            // Success - clear form values
            setPreviewValues({});
            setSubmitError(null);

            // For task submissions, keep the task card mounted until the user clicks Done
            // on the success modal (handled by TaskCard -> onCompleted).
            if (!taskId) {
                window.dispatchEvent(new Event('sheetconnect:refresh-pending-tasks'));
            }

            // Call success callback if provided (e.g., to close modal)
            if (onSubmitSuccess) {
                onSubmitSuccess({
                    submittedFields,
                    submittedRowData: rowData,
                });
            }

        } catch (err) {
            console.error('Submit error:', err);
            setSubmitError(err instanceof Error ? err.message : 'Failed to submit form');
        } finally {
            setSubmitting(false);
        }
    };

    // Render form field preview (adapted from FormFieldBuilder)
    // Compute public form slug for select inputs (used by public forms to fetch options)
    const publicFormSlug = isPublicForm && workflow.name
        ? workflow.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
        : undefined;

    const renderFieldPreview = (field: FormField & { isGroup?: boolean; groupFields?: FormField[] }) => {
        // Handle grouped read-only fields
        if (field.isGroup && field.groupFields) {
            // Map group fields to value objects for ReadOnlyFieldGroup
            const groupFieldData = field.groupFields.map(f => {
                const fId = f.columnId || f.id || '';
                const col = columns.find(c => c.id === fId);
                const val = previewValues[fId];
                const dType = col?.dataType || f.type || f.dataType || 'text';
                const dName = f.label || col?.name || 'Untitled';
                return {
                    label: dName,
                    value: val,
                    dataType: dType,
                    options: col?.options,
                    numberShowCommas: col?.showCommas,
                };
            });

            return (
                <ReadOnlyFieldGroup
                    fields={groupFieldData}
                    title="Details from the sheet"
                    className="rounded-md border border-border bg-muted/40 px-3 py-2.5"
                    collapsedFieldCount={readOnly ? undefined : 4}
                />
            );
        }

        const fieldId = field.columnId || field.id || '';

        // Find matching column data from database
        const columnData = columns.find(col => col.id === fieldId);

        // Use column data type if available, otherwise fall back to form config
        const dataType = columnData?.dataType || field.type || field.dataType || 'text';
        const inputType = mapDataTypeToInputType(dataType);

        // Skip who_did fields if excludeWhoDidFields is true (for public forms)
        if (excludeWhoDidFields && (
            dataType === 'who_did' || dataType === 'whoDid' ||
            dataType === 'created_by' || dataType === 'createdBy' ||
            dataType === 'updated_by' || dataType === 'updatedBy'
        )) {
            return null;
        }

        // Normalize field for the components - ALL config comes from column data
        // Form config stores columnId, required, and label (custom question)
        if (!columnData) {
            // Column not found - skip this field or show error
            console.warn(`Column ${fieldId} not found in table`);
            return null;
        }

        const columnName = columnData.name || 'Untitled Field';
        const displayName = field.label || columnName; // Use custom label if provided

        // Get description from field (form config) or column config
        const rawColumn = rawColumns.find((c: any) => c.id === fieldId);
        const fieldDescription = field.description || rawColumn?.data?.config?.description;

        // Check if field is read-only mode OR global form is read-only
        const fieldMode = field.mode || 'editable';
        const isReadOnlyDisplay = fieldMode === 'readonly' || readOnly;
        const value = isReadOnlyDisplay
            ? previewValues[fieldId]
            : inputType === 'date'
                ? previewValues[fieldId]
                : normalizePrefilledValueForInput(previewValues[fieldId], dataType);
        const onChange = (val: any) => handleAnswerChange(fieldId, val);

        if (isReadOnlyDisplay) {
            return (
                <ReadOnlyField
                    label={displayName}
                    value={value}
                    dataType={dataType}
                    options={columnData.options as any}
                    numberShowCommas={columnData.showCommas}
                    // In the Action configuration preview, keep the value in a
                    // compact inset instead of rendering another full-size card.
                    className={readOnly ? "border-none bg-transparent p-0" : "rounded-md border-border bg-muted/40 px-3 py-2"}
                    // Always hide label in renderFieldPreview to avoid duplication with wrapper label
                    hideLabel={true}
                />
            );
        }

        const normalizedField: BaseFormField = {
            columnId: field.columnId || field.id || '',
            columnName: displayName, // Use custom label or column name
            dataType: dataType,
            required: !!field.required, // Only this comes from form config
            mode: fieldMode, // Use determined mode
            description: fieldDescription, // Description from form config or column config
            // All configuration comes from column data
            options: columnData.options,
            textValidation: columnData.textValidation,
            dateFormat: columnData.dateFormat,
            customDateFormat: columnData.customDateFormat,
            dateValidation: columnData.dateValidation,
            timeValidation: columnData.timeValidation,
            min: columnData.min,
            max: columnData.max,
            showCommas: columnData.showCommas,
            emailValidation: columnData.emailValidation,
            urlValidation: columnData.urlValidation,
            displayStyle: columnData.displayStyle,
            radioStyle: columnData.radioStyle,
            dataSourceType: columnData.dataSourceType,
            sourceTableId: columnData.sourceTableId,
            sourceColumnId: columnData.sourceColumnId,
            config: (columnData as any).config, // Include attachment config
        };

        // Include whoDidType for who_did fields
        if (dataType === 'who_did' || dataType === 'whoDid' ||
            dataType === 'created_by' || dataType === 'createdBy' ||
            dataType === 'updated_by' || dataType === 'updatedBy') {
            const rawColumn = rawColumns.find((c: any) => c.id === fieldId);
            (normalizedField as any).whoDidType = rawColumn?.data?.config?.whoDidType || 'created_by';
        }

        switch (inputType) {
            case 'text':
                return <TextInput field={normalizedField} value={value} onChange={onChange} />;
            case 'url':
                return <UrlInput field={normalizedField} value={value} onChange={onChange} />;
            case 'email':
                return <EmailInput field={normalizedField} value={value} onChange={onChange} />;
            case 'number':
                return <NumberInput field={normalizedField} value={value} onChange={onChange} />;
            case 'textarea':
                return <TextInput field={normalizedField} value={value} onChange={onChange} />;
            case 'date':
                return <DateInput field={normalizedField} value={value} onChange={onChange} />;
            case 'select':
                return (
                    <SingleSelectInput
                        field={normalizedField}
                        value={value}
                        onChange={onChange}
                        projectId={projectId}
                        publicFormSlug={publicFormSlug}
                        workflowId={workflow.id}
                        taskId={taskId}
                    />
                );
            case 'multiselect':
                const multiValue = Array.isArray(value) ? value : (value ? String(value).split(',') : []);
                return <MultiSelectInput
                    field={normalizedField}
                    value={multiValue}
                    onChange={onChange}
                    projectId={projectId}
                    publicFormSlug={publicFormSlug}
                    workflowId={workflow.id}
                    taskId={taskId}
                />;
            case 'attachment':
                const attachmentProgress = uploadProgress[fieldId];
                return (
                    <AttachmentInput
                        field={normalizedField}
                        value={value}
                        onChange={onChange}
                        uploadProgress={attachmentProgress?.progress}
                        isUploading={attachmentProgress?.uploading}
                    />
                );
            case 'who_did':
                return <WhoDidInput field={normalizedField} value={value} onChange={onChange} />;
            default:
                return <TextInput field={normalizedField} value={value} onChange={onChange} />;
        }
    };

    // Only show "no fields" message after loading is complete and there are truly no fields
    if (!showFormSkeleton && formFields.length === 0) {
        return (
            <div className="rounded-lg border border-border bg-card p-4">
                <h3 className="text-sm font-semibold text-foreground">No form fields</h3>
                <p className="mt-1 text-sm text-muted-foreground">This action has no fields configured.</p>
            </div>
        );
    }

    return (
        <div data-action-form className="h-full min-h-0">
            <div className={cn(
                "relative flex h-full min-h-0 flex-col bg-card text-foreground",
                !previewOnly && "rounded-lg border border-border",
            )}>
                {/* Form Title - Fixed Header */}
                {!hideHeader && (
                    <div className="shrink-0 rounded-t-lg border-b border-border px-4 py-3 sm:px-5">
                        <h2 className="break-words text-lg font-semibold leading-snug text-foreground">{workflow.name}</h2>
                        {workflow.description && (
                            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{workflow.description}</p>
                        )}
                    </div>
                )}

                {/* Scrollable Fields Area */}
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5 sm:py-4">
                    {/* SECURITY: Honeypot field - hidden from users, bots will fill it */}
                    {isPublicForm && (
                        <div
                            style={{
                                position: 'absolute',
                                left: '-9999px',
                                opacity: 0,
                                height: 0,
                                overflow: 'hidden',
                                pointerEvents: 'none',
                            }}
                            aria-hidden="true"
                        >
                            <label htmlFor="_website_url">Website</label>
                            <input
                                type="text"
                                id="_website_url"
                                name="website_url"
                                autoComplete="off"
                                tabIndex={-1}
                                value={honeypotValue}
                                onChange={(e) => setHoneypotValue(e.target.value)}
                            />
                        </div>
                    )}

                    {/* Show skeleton while loading, fade transition to content */}
                    {showFormSkeleton ? (
                        <div role="status" aria-label="Loading form fields">
                            <SkeletonForm
                                fields={formFields.length || 4}
                                withTitle={false}
                                withButtons={false}
                            />
                        </div>
                    ) : (
                        <SortableList
                            enabled={!readOnly && !disableDrag}
                            // Use displayFields instead of formFields
                            items={displayFields}
                            onReorder={handleReorder}
                            className={readOnly ? "divide-y divide-border" : "space-y-4"}
                            renderItem={(field: any, index, { isDragging, isDragOver, dragHandleProps }) => {
                                const fieldPreview = renderFieldPreview(field);
                                if (!fieldPreview) return null;

                                if (field.isGroup) {
                                    return <div className={readOnly ? "py-2.5 first:pt-0" : undefined}>{fieldPreview}</div>;
                                }

                                const fieldId = field.columnId || field.id || '';
                                const columnData = columns.find(col => col.id === fieldId);
                                const rawColumn = rawColumns.find((c: any) => c.id === fieldId);
                                const isEditing = editingLabel === fieldId;
                                const fieldMode = field.mode || 'editable';
                                const isFieldReadOnly = fieldMode === 'readonly';
                                const displayName = field.label || columnData?.name || field.columnName || 'Untitled Field';
                                const fieldDescription = field.description || rawColumn?.data?.config?.description;

                                return (
                                    <div
                                        key={fieldId}
                                        className={cn(
                                            "group relative min-w-0",
                                            readOnly && "py-2.5 first:pt-0 last:pb-0",
                                            editingLayout && "rounded-md border border-border bg-card p-3 pl-9",
                                            isDragging && "opacity-50",
                                            isDragOver && !isDragging && "border-primary bg-primary-soft/30",
                                            isEditing && "border-primary"
                                        )}
                                    >
                                        {/* Drag Handle (Left Side) - Only show in action preview and form builder */}
                                        {!readOnly && !disableDrag && (
                                            <div
                                                {...dragHandleProps}
                                                className="absolute left-2 top-3 cursor-grab rounded-sm p-1 text-muted-foreground hover:text-foreground active:cursor-grabbing"
                                                title="Drag to reorder"
                                                aria-label="Drag to reorder"
                                            >
                                                <GripVertical className="w-4 h-4" />
                                            </div>
                                        )}

                                        <div className="space-y-1.5">
                                            <div className={cn(editingLayout && "flex flex-wrap items-start justify-between gap-x-3 gap-y-1")}>
                                                {isEditing ? (
                                                    <div className="min-w-0 flex-1 basis-64">
                                                        <div className="mb-2">
                                                            <span className="text-xs font-medium text-primary block mb-0.5">Question text</span>
                                                            <span className="block text-xs leading-relaxed text-muted-foreground">
                                                                Customize what users see on the form. This does not rename the database column <span className="font-medium text-slate-700">({columnData?.name})</span>.
                                                            </span>
                                                        </div>

                                                        {/* Minimalist Textarea */}
                                                        <textarea
                                                            className="w-full resize-none overflow-hidden rounded-md border border-input bg-background px-2 py-1.5 text-sm font-medium text-foreground placeholder:text-muted-foreground"
                                                            aria-label="Question text"
                                                            value={labelEditValue}
                                                            onChange={(e) => {
                                                                setLabelEditValue(e.target.value);
                                                                e.target.style.height = 'auto';
                                                                e.target.style.height = e.target.scrollHeight + 'px';
                                                            }}
                                                            ref={(el) => {
                                                                if (el) {
                                                                    el.focus();
                                                                    el.style.height = 'auto';
                                                                    el.style.height = el.scrollHeight + 'px';
                                                                }
                                                            }}
                                                            onBlur={() => {
                                                                updateFieldLabel(fieldId, labelEditValue);
                                                                setEditingLabel(null);
                                                            }}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter' && !e.shiftKey) {
                                                                    e.preventDefault();
                                                                    updateFieldLabel(fieldId, labelEditValue);
                                                                    setEditingLabel(null);
                                                                } else if (e.key === 'Escape') {
                                                                    setEditingLabel(null);
                                                                    setLabelEditValue('');
                                                                }
                                                            }}
                                                            placeholder="Type the question for this field..."
                                                            rows={1}
                                                        />

                                                    </div>
                                                ) : (
                                                    <div className="min-w-0 flex-1 space-y-1">
                                                        <p id={`${questionId}-${fieldId}`} className="whitespace-pre-wrap break-words text-sm font-semibold leading-snug text-foreground">
                                                            {displayName}
                                                            {field.required && !readOnly && !isFieldReadOnly && (
                                                                <span className="ml-0.5 text-primary" title="Required">*</span>
                                                            )}
                                                            {editingLayout && (
                                                                <button
                                                                    type="button"
                                                                    aria-label={`Edit question text for ${displayName}`}
                                                                    onClick={() => {
                                                                        setEditingLabel(fieldId);
                                                                        setLabelEditValue(field.label || columnData?.name || '');
                                                                    }}
                                                                    className="ml-1 inline-flex size-7 items-center justify-center rounded-sm align-middle text-muted-foreground hover:bg-muted hover:text-foreground"
                                                                >
                                                                    <Pencil className="size-3.5" aria-hidden="true" />
                                                                </button>
                                                            )}
                                                        </p>
                                                        {showColumnInfo && (
                                                            <p className="break-words text-xs text-muted-foreground">
                                                                Column: {columnData?.name || field.columnName}
                                                            </p>
                                                        )}
                                                        {fieldDescription && (
                                                            <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">{fieldDescription}</p>
                                                        )}
                                                    </div>
                                                )}
                                                {editingLayout && (
                                                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                                        {isFieldReadOnly && <span>Read only</span>}
                                                        <span>{columnData?.dataType || field.type || 'Text'}</span>
                                                        {!hideRequiredToggle && (
                                                            <button
                                                                type="button"
                                                                onClick={() => toggleRequired(fieldId)}
                                                                aria-pressed={!!field.required}
                                                                className={cn(
                                                                    'rounded-md border px-2 py-1 font-medium',
                                                                    field.required ? 'border-primary-line bg-primary-soft text-primary' : 'border-border hover:bg-muted'
                                                                )}
                                                            >
                                                                {field.required ? 'Required' : 'Optional'}
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>

                                            <div
                                                role={isEditing ? undefined : 'group'}
                                                aria-labelledby={isEditing ? undefined : `${questionId}-${fieldId}`}
                                                inert={isEditing}
                                                className={cn(isEditing && "opacity-50")}
                                            >
                                                {fieldPreview}
                                            </div>
                                        </div>
                                    </div>
                                );
                            }}
                        />
                    )}
                </div>

                {/* Fixed Footer - Integrated into Card */}
                {!hideFooter && (
                <div className="shrink-0 rounded-b-lg border-t border-border px-4 py-2.5 sm:px-5">
                    <div className="flex flex-col gap-2">
                        {submitError && (
                            <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-2.5 py-2 text-sm text-status-red">{submitError}</p>
                        )}
                        {/* Mobile: Buttons side by side with equal width. Desktop: Right-aligned */}
                        <div className="flex items-center gap-2 sm:gap-3 sm:justify-end">
                            {previewOnly ? (
                                <>
                                    <p className="min-w-0 flex-1 text-xs text-muted-foreground">Preview only. Nothing is saved.</p>
                                    <ModalButtonSecondary type="button" onClick={() => setPreviewValues({})}>
                                        Clear
                                    </ModalButtonSecondary>
                                </>
                            ) : readOnly ? (
                                <ModalButtonSecondary
                                    type="button"
                                    onClick={onCancel || (() => { })}
                                    className="w-full sm:w-auto min-w-[100px]"
                                >
                                    Close
                                </ModalButtonSecondary>
                            ) : (
                                <>
                                    {onCancel ? (
                                        <ModalButtonSecondary
                                            type="button"
                                            onClick={onCancel}
                                            disabled={submitting}
                                            className="flex-1 sm:flex-none"
                                        >
                                            Cancel
                                        </ModalButtonSecondary>
                                    ) : (
                                        <ModalButtonSecondary
                                            type="button"
                                            onClick={() => setPreviewValues({})}
                                            disabled={submitting}
                                            className="flex-1 sm:flex-none"
                                        >
                                            Clear
                                        </ModalButtonSecondary>
                                    )}
                                    <ModalButtonPrimary
                                        type="button"
                                        onClick={handleSubmit}
                                        loading={submitting}
                                        loadingText="Submitting..."
                                        className="flex-1 sm:flex-none"
                                    >
                                        Submit response
                                    </ModalButtonPrimary>
                                </>
                            )}
                        </div>
                    </div>
                </div>
                )}
            </div>

            {/* Required Fields Dialog */}
            <Dialog open={showRequiredFieldsDialog} onOpenChange={setShowRequiredFieldsDialog}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>Required fields missing</DialogTitle>
                        <DialogDescription>Fill in these fields to submit the form.</DialogDescription>
                    </DialogHeader>
                    <div>
                        <ul className="list-disc space-y-1 pl-5">
                            {missingRequiredFields.map((fieldName, index) => (
                                <li key={index} className="break-words text-sm text-foreground">
                                    {fieldName}
                                </li>
                            ))}
                        </ul>
                    </div>
                    <div className="flex justify-end border-t border-border pt-3">
                        <Button
                            onClick={() => setShowRequiredFieldsDialog(false)}
                            className="px-4 py-2"
                        >
                            OK
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}

