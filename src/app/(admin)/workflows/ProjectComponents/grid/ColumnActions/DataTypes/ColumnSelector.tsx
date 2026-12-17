'use client';

import { useState, useEffect } from 'react';
import { Label } from '@/components/ui/Label';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { Loader2, Columns, ChevronDown } from 'lucide-react';

interface Column {
    id: string;
    columnName: string;
    displayName?: string | null;
    dataType: string;
}

interface ColumnSelectorProps {
    projectId?: string;
    tableId?: string;
    value?: string;
    onValueChange: (value: string) => void;
    required?: boolean;
    label?: string;
    helpText?: string;
    className?: string;
    multiple?: boolean;
    selectedValues?: string[];
    onValuesChange?: (values: string[]) => void;
}

export default function ColumnSelector({
    projectId,
    tableId,
    value,
    onValueChange,
    required = false,
    label = 'Column',
    helpText,
    className,
    multiple = false,
    selectedValues = [],
    onValuesChange
}: ColumnSelectorProps) {
    const [columns, setColumns] = useState<Column[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (tableId && projectId) {
            fetchColumns();
        } else {
            setColumns([]);
        }
    }, [tableId, projectId]);

    const fetchColumns = async () => {
        if (!tableId || !projectId) return;

        try {
            setLoading(true);
            const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}/columns`, {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                const columnsData = Array.isArray(data.data) ? data.data : [];
                setColumns(columnsData);
                console.log(`ColumnSelector: Loaded ${columnsData.length} columns for table ${tableId}`);
            } else {
                setError('Failed to load columns');
            }
        } catch (err) {
            console.error('Failed to fetch columns:', err);
            setError('Failed to load columns');
        } finally {
            setLoading(false);
        }
    };

    if (!tableId) {
        return (
            <div className={className}>
                <Label>{label}</Label>
                <div className="mt-1 p-2 border border-slate-200 rounded-xl bg-slate-50">
                    <span className="text-sm text-slate-500">Select a table first</span>
                </div>
            </div>
        );
    }

    return (
        <div className={className}>
            <Label htmlFor="column-selector" className="popup-label" required={required}>
                {label}
            </Label>
            {loading ? (
                <div className="flex items-center gap-2 mt-1 p-2 border border-slate-200 rounded-xl bg-slate-50">
                    <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                    <span className="text-sm text-slate-500">Loading columns...</span>
                </div>
            ) : error ? (
                <div className="mt-1 p-2 border border-red-200 rounded-xl bg-red-50">
                    <span className="text-sm text-status-red">{error}</span>
                </div>
            ) : (
                <>
                    {multiple ? (
                        <div className="mt-1 max-h-[400px] overflow-y-auto space-y-2 pr-2 border border-slate-200 rounded-xl p-2">
                            {columns.map((column) => {
                                const isSelected = selectedValues.includes(column.id);
                                return (
                                    <label
                                        key={column.id}
                                        className="flex items-center gap-2 p-2 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer transition-colors"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={isSelected}
                                            onChange={(e) => {
                                                if (onValuesChange) {
                                                    if (e.target.checked) {
                                                        onValuesChange([...selectedValues, column.id]);
                                                    } else {
                                                        onValuesChange(selectedValues.filter(id => id !== column.id));
                                                    }
                                                }
                                            }}
                                            className="rounded border-slate-300 text-status-blue focus:ring-blue-500"
                                        />
                                        <Columns className="h-4 w-4 text-slate-400" />
                                        <div className="flex-1">
                                            <div className="font-medium text-sm text-slate-700">
                                                {column.displayName || column.columnName}
                                            </div>
                                            <div className="text-xs text-slate-500">{column.dataType}</div>
                                        </div>
                                    </label>
                                );
                            })}
                            {columns.length === 0 && (
                                <div className="p-2 border border-slate-200 rounded-xl bg-slate-50">
                                    <span className="text-sm text-slate-500">No columns available</span>
                                </div>
                            )}
                        </div>
                    ) : columns.length > 0 ? (
                        <CustomDropdown
                            trigger={
                                <button
                                    type="button"
                                    id="column-selector"
                                    className="flex h-10 w-full items-center justify-between rounded-xl border border-slate-200 bg-background px-3 py-2 text-sm focus:outline-none focus:border-slate-300 focus:ring-0 disabled:cursor-not-allowed disabled:opacity-50 mt-1"
                                >
                                    {value ? (
                                        (() => {
                                            const selectedCol = columns.find(c => c.id === value);
                                            return selectedCol ? (
                                                <div className="flex items-center gap-2 overflow-hidden">
                                                    <Columns className="h-4 w-4 text-slate-400 flex-shrink-0" />
                                                    <span className="truncate">{selectedCol.displayName || selectedCol.columnName}</span>
                                                </div>
                                            ) : <span className="text-slate-500">Select a column</span>
                                        })()
                                    ) : (
                                        <span className="text-slate-500">Select a column</span>
                                    )}
                                    <ChevronDown className="h-4 w-4 opacity-50" />
                                </button>
                            }
                            matchWidth={true}
                            className="w-full"
                        >
                            <CustomDropdownContent className="p-0 w-full">
                                <div className="px-3 py-2 text-xs font-semibold text-slate-500 border-b border-slate-100 bg-slate-50/50">
                                    Select Column
                                </div>
                                <div className="max-h-[300px] overflow-y-auto p-1 custom-scrollbar">
                                    {columns.map((column) => (
                                        <CustomDropdownItem
                                            key={column.id}
                                            onClick={() => onValueChange(column.id)}
                                        >
                                            <div className="flex items-center gap-2 w-full overflow-hidden">
                                                <Columns className="h-4 w-4 text-slate-400 flex-shrink-0" />
                                                <div className="flex-1 min-w-0">
                                                    <div className="font-medium truncate">
                                                        {column.displayName || column.columnName}
                                                    </div>
                                                    <div className="text-xs text-slate-500 truncate">{column.dataType}</div>
                                                </div>
                                            </div>
                                        </CustomDropdownItem>
                                    ))}
                                </div>
                            </CustomDropdownContent>
                        </CustomDropdown>
                    ) : (
                        <div className="mt-1 p-2 border border-yellow-200 rounded-xl bg-yellow-50">
                            <div className="flex items-center gap-2 text-status-yellow">
                                <Columns className="h-4 w-4" />
                                <span className="text-sm">No columns available</span>
                            </div>
                        </div>
                    )}
                    {helpText && (
                        <p className="popup-input-help">{helpText}</p>
                    )}
                </>
            )}
        </div>
    );
}
