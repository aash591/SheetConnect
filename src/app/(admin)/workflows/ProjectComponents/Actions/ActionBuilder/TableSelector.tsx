'use client';

import { useState, useEffect } from 'react';
import { Label } from '@/components/ui/Label';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { Loader2, Table2, ChevronDown } from 'lucide-react';

interface Table {
    id: string;
    displayName: string;
    tableName: string;
    description?: string | null;
}

interface TableSelectorProps {
    projectId?: string;
    value?: string;
    onValueChange: (value: string) => void;
    required?: boolean;
    label?: string;
    helpText?: string;
    className?: string;
    actionRight?: React.ReactNode;
    excludeTableId?: string;
}

export default function TableSelector({
    projectId,
    value,
    onValueChange,
    required = false,
    label = 'Table',
    helpText,
    className,
    actionRight,
    excludeTableId
}: TableSelectorProps) {
    const [tables, setTables] = useState<Table[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (projectId) {
            fetchTables();
        }
    }, [projectId]);

    const fetchTables = async () => {
        if (!projectId) return;

        try {
            setLoading(true);
            const response = await fetch(`/api/admin/projects/${projectId}/tables`, {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                // Filter out excluded table if provided
                const allTables = data.data || [];
                const filteredTables = excludeTableId
                    ? allTables.filter((t: Table) => t.id !== excludeTableId)
                    : allTables;
                setTables(filteredTables);
            } else {
                setError('Failed to load tables');
            }
        } catch (err) {
            console.error('Failed to fetch tables:', err);
            setError('Failed to load tables');
        } finally {
            setLoading(false);
        }
    };

    const selectedTable = tables.find(t => t.id === value);

    const tableDropdown = (
        <CustomDropdown
            trigger={
                <button
                    type="button"
                    id="table-selector"
                    className="flex items-center justify-between w-full h-11 px-3 py-2 text-sm text-left bg-card border rounded-xl border-slate-200 focus:outline-none focus:border-slate-300 focus:ring-0"
                >
                    <span className="truncate block">
                        {selectedTable ? (selectedTable.displayName || selectedTable.tableName) : <span className="text-slate-500">Select a table</span>}
                    </span>
                    <ChevronDown className="h-4 w-4 opacity-50" />
                </button>
            }
            matchWidth={true}
            className="flex-1 w-full"
        >
            <CustomDropdownContent className="max-h-[300px] overflow-y-auto p-1 w-full">
                {tables.map(table => (
                    <CustomDropdownItem
                        key={table.id}
                        onClick={() => onValueChange(table.id)}
                        className="flex items-center gap-2"
                    >
                        <Table2 className="h-4 w-4 text-slate-400 flex-shrink-0" />
                        <span className="font-medium truncate">{table.displayName || table.tableName}</span>
                    </CustomDropdownItem>
                ))}
            </CustomDropdownContent>
        </CustomDropdown>
    );

    return (
        <div className={`space-y-2 ${className || ''}`}>
            <Label htmlFor="table-selector" className="popup-label" required={required}>
                {label}
            </Label>
            {loading ? (
                <div className="flex items-center gap-2 p-2 border-2 border-slate-200 rounded-2xl bg-slate-50">
                    <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                    <span className="text-sm text-slate-500">Loading tables...</span>
                </div>
            ) : error ? (
                <div className="p-2 border-2 border-red-200 rounded-2xl bg-red-50">
                    <span className="text-sm text-status-red">{error}</span>
                </div>
            ) : tables.length > 0 ? (
                <>
                    <div className="flex gap-2 items-center w-full">
                        {tableDropdown}
                        {actionRight}
                    </div>
                    {helpText && (
                        <p className="popup-input-help">{helpText}</p>
                    )}
                </>
            ) : (
                <div className="p-2 border-2 border-yellow-200 rounded-2xl bg-yellow-50">
                    <div className="flex items-center gap-2 text-status-yellow">
                        <Table2 className="h-4 w-4" />
                        <span className="text-sm">No tables available. Create tables first.</span>
                    </div>
                </div>
            )}
        </div>
    );
}
