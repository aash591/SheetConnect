'use client';

import { useState } from 'react';
import { Eye } from 'lucide-react';
import { TextInput } from '../../FormFields/TextInput';
import { NumberInput } from '../../FormFields/NumberInput';
import { DateInput } from '../../FormFields/DateInput';
import { SingleSelectInput } from '../../FormFields/SingleSelectInput';
import { MultiSelectInput } from '../../FormFields/MultiSelectInput';
import { EmailInput } from '../../FormFields/EmailInput';
import { UrlInput } from '../../FormFields/UrlInput';
import { AttachmentInput } from '../../FormFields/AttachmentInput';
import { WhoDidInput } from '../../FormFields/WhoDidInput';
import { ReadOnlyField } from '../../FormFields/ReadOnlyField';
import type { FormField } from '../../FormFields/types';

/** Stores settings the way the columns API does: nested objects are flattened into the config. */
const toStoredConfig = (settings: Record<string, any>) => {
    const stored: Record<string, any> = {};
    for (const [key, value] of Object.entries(settings)) {
        if (value === undefined || value === null) continue;
        if (typeof value === 'object' && !Array.isArray(value)) Object.assign(stored, value);
        else stored[key] = value;
    }
    return stored;
};

/** Mirrors how the staff form (ActionForm) reads a column's stored config. */
const toFormField = (name: string, dataType: string, required: boolean, settings: Record<string, any>) => {
    const config = toStoredConfig(settings);
    return {
        columnId: 'field-preview',
        columnName: name,
        dataType,
        required,
        mode: 'editable' as const,
        options: config.options || [],
        textValidation: {
            minLetters: config.minLetters,
            maxLetters: config.maxLetters,
            minWords: config.minWords,
            maxWords: config.maxWords,
        },
        emailValidation: config.emailValidation,
        urlValidation: config.urlValidation,
        dateFormat: config.dateFormat,
        customDateFormat: config.customDateFormat,
        dateValidation: { startYear: config.startYear, endYear: config.endYear },
        timeValidation: config.startTime || config.endTime
            ? { startTime: config.startTime, endTime: config.endTime }
            : undefined,
        min: config.min,
        max: config.max,
        showCommas: typeof config.showCommas === 'boolean' ? config.showCommas : undefined,
        dataSourceType: config.dataSourceType,
        sourceTableId: config.sourceTableId,
        sourceColumnId: config.sourceColumnId,
        displayStyle: config.displayStyle,
        radioStyle: config.radioStyle,
        config: {
            allowedExtensions: config.allowedExtensions,
            maxFileSize: config.maxFileSize,
            enableImageCompression: config.enableImageCompression,
            compressionQuality: config.compressionQuality,
        },
        whoDidType: config.whoDidType || 'created_by',
    } satisfies FormField & { whoDidType: string };
};

/** The input itself. Answers tried here are kept only until the settings change. */
function PreviewInput({ field, projectId }: { field: FormField; projectId: string }) {
    const [value, setValue] = useState<any>('');
    const props = { field, value, onChange: setValue };

    switch (field.dataType) {
        case 'number':
            return <NumberInput {...props} />;
        case 'date':
        case 'created_at':
        case 'updated_at':
            return <DateInput {...props} />;
        case 'select':
            return <SingleSelectInput {...props} projectId={projectId} />;
        case 'multiselect':
            return <MultiSelectInput {...props} value={Array.isArray(value) ? value : []} projectId={projectId} />;
        case 'email':
            return <EmailInput {...props} />;
        case 'url':
            return <UrlInput {...props} />;
        case 'attachment':
            return <AttachmentInput {...props} />;
        case 'who_did':
            return <WhoDidInput {...props} />;
        default:
            return <TextInput {...props} />;
    }
}

interface FieldPreviewProps {
    projectId: string;
    name: string;
    dataType: string;
    required: boolean;
    viewOnly: boolean;
    /** The type settings as they stand in the editor, saved or not. */
    settings: Record<string, any>;
}

export function FieldPreview({ projectId, name, dataType, required, viewOnly, settings }: FieldPreviewProps) {
    const label = name.trim() || 'Field name';
    const field = toFormField(label, dataType, required, settings);

    return (
        <div className="space-y-1.5">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                <Eye className="h-3 w-3" />
                Live preview
            </p>
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <p className="break-words text-sm font-medium text-slate-700">
                    {label}
                    {required && !viewOnly && <span className="ml-0.5 text-primary">*</span>}
                </p>
                {viewOnly ? (
                    <ReadOnlyField label={label} value="" dataType={dataType} hideLabel />
                ) : (
                    // Remounts when the settings change, because some inputs only read them once.
                    <PreviewInput key={`${dataType}:${JSON.stringify(settings)}`} field={field} projectId={projectId} />
                )}
            </div>
        </div>
    );
}
