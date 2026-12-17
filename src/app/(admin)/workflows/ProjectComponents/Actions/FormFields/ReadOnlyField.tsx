'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { formatCellDisplayValue } from '@/lib/utils/cell-value';
import { AttachmentViewer } from './AttachmentViewer';
import {
    Calendar,
    Mail,
    Link as LinkIcon,
    FileText,
    Hash,
    User,
    CheckCircle2,
    XCircle,
    Paperclip,
    ExternalLink,
    ChevronDown,
    Check,
    Copy,
} from 'lucide-react';

type ReadOnlyFieldOption = string | { id: string; label: string; color?: string };

interface ReadOnlyFieldProps {
    label: string;
    value: any;
    dataType?: string;
    className?: string;
    options?: ReadOnlyFieldOption[];
    numberShowCommas?: boolean;
    hideLabel?: boolean;
}

async function copyTextToClipboard(text: string): Promise<void> {
    if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    try {
        textarea.select();
        if (!document.execCommand('copy')) throw new Error('Clipboard copy failed');
    } finally {
        textarea.remove();
    }
}

function resolveReadOnlyActualValue(displayValue: unknown, dataType: string): unknown {
    if (displayValue === '' || displayValue === null || displayValue === undefined) {
        return '';
    }

    let resolvedValue: unknown = displayValue;

    if (typeof displayValue === 'object' && displayValue !== null && !Array.isArray(displayValue)) {
        const formatted = formatCellDisplayValue(displayValue, dataType);
        if (formatted !== '') {
            resolvedValue = formatted;
        } else if ('v' in displayValue) {
            const rawValue = (displayValue as { v?: unknown }).v;
            const rawFormatted = formatCellDisplayValue(rawValue, dataType);
            resolvedValue = rawFormatted !== '' ? rawFormatted : rawValue;
        } else if ('s' in displayValue && !('v' in displayValue)) {
            resolvedValue = '';
        }
    }

    if (resolvedValue && typeof resolvedValue === 'object') {
        const normalized = formatCellDisplayValue(resolvedValue, dataType);
        resolvedValue = normalized !== '' ? normalized : '';
    }

    return resolvedValue;
}

function formatReadOnlyCopyValue(
    actualValue: unknown,
    dataType: string,
    options?: ReadOnlyFieldOption[],
): string {
    if (actualValue === '' || actualValue === null || actualValue === undefined) {
        return '';
    }

    switch (dataType?.toLowerCase()) {
        case 'checkbox':
            return actualValue === true || actualValue === 'true' ? 'Yes' : 'No';

        case 'single_select':
        case 'select':
            if (options && Array.isArray(options)) {
                const option = options.find((opt) =>
                    typeof opt === 'object' ? opt.id === actualValue : opt === actualValue
                );
                if (option && typeof option === 'object') {
                    return option.label;
                }
            }
            return String(actualValue).trim();

        case 'multi_select':
        case 'multiselect': {
            const values = Array.isArray(actualValue)
                ? actualValue
                : String(actualValue)
                    .split(',')
                    .map((entry) => entry.trim())
                    .filter(Boolean);

            return values
                .map((entry) => {
                    const option = options?.find((opt) =>
                        typeof opt === 'object' ? opt.id === entry : opt === entry
                    );
                    return typeof option === 'object' ? option.label : String(option || entry).trim();
                })
                .filter(Boolean)
                .join(', ');
        }

        default:
            return String(actualValue).trim();
    }
}

/**
 * ReadOnlyField - Displays a field value in read-only format
 * Used in workflow forms to show data from previous stages
 */
export function ReadOnlyField({
    label,
    value,
    dataType = 'text',
    className,
    options,
    numberShowCommas = true,
    hideLabel = false,
}: ReadOnlyFieldProps) {
    // Handle null/undefined values
    const displayValue = value ?? '';
    // Get icon based on data type
    const getIcon = () => {
        switch (dataType?.toLowerCase()) {
            case 'date':
            case 'datetime':
            case 'created_at':
            case 'updated_at':
                return <Calendar className="w-4 h-4 text-slate-400" />;
            case 'email':
                return <Mail className="w-4 h-4 text-slate-400" />;
            case 'url':
                return <LinkIcon className="w-4 h-4 text-slate-400" />;
            case 'number':
            case 'currency':
                return <Hash className="w-4 h-4 text-slate-400" />;
            case 'user':
            case 'who_did':
            case 'created_by':
            case 'updated_by':
                return <User className="w-4 h-4 text-slate-400" />;
            case 'attachment':
                return <Paperclip className="w-4 h-4 text-slate-400" />;
            default:
                return <FileText className="w-4 h-4 text-slate-400" />;
        }
    };

    const actualValue = useMemo(() => resolveReadOnlyActualValue(displayValue, dataType), [displayValue, dataType]);

    // Format value based on data type
    const formatValue = (): React.ReactNode => {
        if (displayValue === '' || displayValue === null || displayValue === undefined) {
            return <span className="text-slate-400 italic">Not provided</span>;
        }

        if (actualValue === '' || actualValue === null || actualValue === undefined) {
            return <span className="text-slate-400 italic">Not provided</span>;
        }

        switch (dataType?.toLowerCase()) {
            case 'checkbox':
                return actualValue === true || actualValue === 'true' ? (
                    <span className="flex items-center gap-1.5 text-status-green">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Yes</span>
                    </span>
                ) : (
                    <span className="flex items-center gap-1.5 text-slate-400">
                        <XCircle className="w-4 h-4" />
                        <span>No</span>
                    </span>
                );

            case 'single_select':
                // Find option label and color
                if (options && Array.isArray(options)) {
                    const option = options.find((opt: any) =>
                        typeof opt === 'object' ? opt.id === actualValue : opt === actualValue
                    );
                    if (option && typeof option === 'object') {
                        return (
                            <span
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-sm font-medium"
                                style={{
                                    backgroundColor: option.color ? `${option.color}20` : '#f1f5f9',
                                    color: option.color || '#475569'
                                }}
                            >
                                {option.color && (
                                    <span
                                        className="w-2 h-2 rounded-full"
                                        style={{ backgroundColor: option.color }}
                                    />
                                )}
                                {option.label}
                            </span>
                        );
                    }
                }
                return <span className="text-slate-700">{String(actualValue)}</span>;

            case 'multi_select':
                const values = Array.isArray(actualValue)
                    ? actualValue
                    : String(actualValue).split(',').map(s => s.trim());

                return (
                    <div className="flex flex-wrap gap-1.5">
                        {values.map((val: any, idx: number) => {
                            const option = options?.find((opt: any) =>
                                typeof opt === 'object' ? opt.id === val : opt === val
                            );
                            const optionObj = typeof option === 'object' ? option : null;

                            return (
                                <span
                                    key={idx}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium"
                                    style={{
                                        backgroundColor: optionObj?.color ? `${optionObj.color}20` : '#f1f5f9',
                                        color: optionObj?.color || '#475569'
                                    }}
                                >
                                    {optionObj?.label || val}
                                </span>
                            );
                        })}
                    </div>
                );

            case 'url':
                return (
                    <a
                        href={String(actualValue)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-status-blue hover:text-status-blue hover:underline flex items-center gap-1"
                    >
                        <span className="truncate max-w-[200px]">{String(actualValue)}</span>
                        <ExternalLink className="w-3 h-3 flex-shrink-0" />
                    </a>
                );

            case 'email':
                return (
                    <a
                        href={`mailto:${String(actualValue)}`}
                        className="text-status-blue hover:text-status-blue hover:underline"
                    >
                        {String(actualValue)}
                    </a>
                );

            case 'attachment':
                if (typeof actualValue === 'string' && actualValue.trim() !== '') {
                    return (
                        <AttachmentViewer value={actualValue} className="bg-card" />
                    );
                }
                return <span className="text-slate-700">{String(actualValue)}</span>;

            case 'number':
            case 'currency':
                // If already formatted (e.g. "$125", "1,234.50"), keep as-is.
                if (typeof actualValue === 'string') {
                    const trimmed = actualValue.trim();
                    if (trimmed === '') {
                        return <span className="text-slate-400 italic">Not provided</span>;
                    }
                    const strictNumeric = /^-?\d+(?:\.\d+)?$/.test(trimmed);
                    if (!strictNumeric) {
                        return <span className="text-slate-700 font-medium">{trimmed}</span>;
                    }
                }

                const parsed = typeof actualValue === 'number'
                    ? actualValue
                    : Number(String(actualValue).replace(/,/g, ''));

                if (!Number.isFinite(parsed)) {
                    return <span className="text-slate-700">{String(actualValue)}</span>;
                }

                const formattedNumber = numberShowCommas ? parsed.toLocaleString() : String(parsed);

                if (dataType === 'currency') {
                    return (
                        <span className="text-slate-700 font-medium">
                            ₹{numberShowCommas ? parsed.toLocaleString('en-IN') : String(parsed)}
                        </span>
                    );
                }
                return <span className="text-slate-700">{formattedNumber}</span>;

            case 'long_text':
            case 'textarea':
                return (
                    <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">
                        {String(actualValue)}
                    </p>
                );

            default:
                return <span className="text-slate-700">{String(actualValue)}</span>;
        }
    };

    return (
        <div className={cn("rounded-md border border-border bg-muted/40 px-3 py-2.5", className)}>
            {/* Label with icon - Only show if not hiding label */}
            {!hideLabel && (
                <div className="mb-1.5 flex items-center gap-1.5">
                    {getIcon()}
                    <span className="break-words text-xs font-medium text-muted-foreground">
                        {label}
                    </span>
                </div>
            )}

            <div className={cn("select-text", !hideLabel && "pl-5")}>
                {formatValue()}
            </div>
        </div>
    );
}

/**
 * ReadOnlyFieldGroup - Displays multiple read-only fields in a compact layout
 */
interface ReadOnlyFieldGroupProps {
    fields: Array<{
        label: string;
        value: any;
        dataType?: string;
        options?: ReadOnlyFieldOption[];
        numberShowCommas?: boolean;
    }>;
    title?: string;
    className?: string;
    collapsedFieldCount?: number;
}

export function ReadOnlyFieldGroup({ fields = [], title, className, collapsedFieldCount }: ReadOnlyFieldGroupProps) {
    const fieldsId = useId();
    const [expanded, setExpanded] = useState(false);
    const hiddenCount = fields.length - (collapsedFieldCount ?? fields.length);
    const visibleFields = expanded || hiddenCount <= 0 ? fields : fields.slice(0, collapsedFieldCount);
    const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
    const copyTimer = useRef<number | undefined>(undefined);
    useEffect(() => () => window.clearTimeout(copyTimer.current), []);

    const copyDetails = async () => {
        const details = fields.map(({ label, value, dataType = "text", options }) => {
            const actualValue = resolveReadOnlyActualValue(value, dataType);
            const copyValue = formatReadOnlyCopyValue(actualValue, dataType, options) || "Not provided";
            return label + (copyValue.includes("\n") ? ":\n" : ": ") + copyValue;
        }).join("\n");

        try {
            await copyTextToClipboard(details);
            setCopyStatus("copied");
        } catch {
            setCopyStatus("failed");
        }
        window.clearTimeout(copyTimer.current);
        copyTimer.current = window.setTimeout(() => setCopyStatus("idle"), 1500);
    };

    if (fields.length === 0) return null;

    return (
        <div className={cn("space-y-3", className)}>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                {title && <h3 className="text-sm font-semibold text-foreground">{title}</h3>}
                <div className="ml-auto flex items-center gap-1.5">
                    {hiddenCount > 0 && (
                        <button
                            type="button"
                            aria-expanded={expanded}
                            aria-controls={fieldsId}
                            onClick={() => setExpanded(!expanded)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary hover:bg-primary-soft"
                        >
                            {expanded ? "Show fewer" : "Show " + hiddenCount + " more"}
                            <ChevronDown className={cn("size-3.5", expanded && "rotate-180")} aria-hidden="true" />
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => void copyDetails()}
                        className="inline-flex size-8 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
                        title={copyStatus === "copied" ? "Copied" : "Copy details"}
                        aria-label="Copy details"
                    >
                        {copyStatus === "copied" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                    </button>
                </div>
            </div>
            <span role="status" className={copyStatus === "failed" ? "text-xs text-muted-foreground" : "sr-only"}>
                {copyStatus === "copied" ? "Details copied" : copyStatus === "failed" ? "Could not copy details" : ""}
            </span>

            <div id={fieldsId} className="grid gap-y-2.5 sm:grid-cols-2 sm:gap-x-4">
                {visibleFields.map((field, index) => (
                    <ReadOnlyField
                        key={index}
                        className="min-w-0 rounded-none border-none bg-transparent p-0 [overflow-wrap:anywhere]"
                        label={field.label}
                        value={field.value}
                        dataType={field.dataType}
                        options={field.options}
                        numberShowCommas={field.numberShowCommas}
                    />
                ))}
            </div>
        </div>
    );
}
