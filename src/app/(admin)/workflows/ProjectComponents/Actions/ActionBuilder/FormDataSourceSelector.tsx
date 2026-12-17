'use client';

import React from 'react';
import { Plus, Type, Hash, Calendar, Mail, Link, FileText, List } from 'lucide-react';
import { default as TableSelector } from './TableSelector';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

import { type TextValidationOptions } from '@workflows/grid/ColumnActions/DataTypes/TextConfig';
import { type DateFormat, type DateValidationOptions } from '@workflows/grid/ColumnActions/DataTypes/DateConfig';

export interface Column {
    id: string;
    name: string;
    dataType: string;
    options?: string[];
    textValidation?: TextValidationOptions;
    dateFormat?: DateFormat;
    dateValidation?: DateValidationOptions;
    isNullable?: boolean;
}

interface FormDataSourceSelectorProps {
    projectId?: string;
    tableId: string;
    onTableChange: (tableId: string) => void;
    availableColumns: Column[];
    loadingColumns: boolean;
    onAddField: (column: Column) => void;
    className?: string;
}

const getTypeIcon = (dataType: string) => {
    const iconMap: Record<string, React.ReactNode> = {
        'text': <Type className="w-4 h-4" />,
        'number': <Hash className="w-4 h-4" />,
        'date': <Calendar className="w-4 h-4" />,
        'email': <Mail className="w-4 h-4" />,
        'url': <Link className="w-4 h-4" />,
        'textarea': <FileText className="w-4 h-4" />,
        'select': <List className="w-4 h-4" />,
    };
    return iconMap[dataType] || <Type className="w-4 h-4" />;
};

export const FormDataSourceSelector = ({
    projectId,
    tableId,
    onTableChange,
    availableColumns,
    loadingColumns,
    onAddField,
    className
}: FormDataSourceSelectorProps) => {

    const addFieldDropdown = (
        <CustomDropdown
            align="end"
            matchWidth={false}
            className="flex-1 w-full"
            trigger={
                <button
                    type="button"
                    disabled={loadingColumns || availableColumns.length === 0}
                    className={cn(
                        'flex items-center gap-2 h-11 px-4 rounded-2xl text-sm font-medium transition-all shadow-sm border w-full focus:outline-none focus:ring-0 focus:border-slate-300',
                        availableColumns.length > 0
                            ? 'bg-card border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                            : 'bg-slate-50 border-slate-100 text-slate-400 cursor-not-allowed'
                    )}
                >
                    <Plus className="w-3.5 h-3.5" />
                    {loadingColumns ? 'Loading...' : 'Select Field'}
                </button>
            }
        >
            <CustomDropdownContent className="w-56 max-h-[300px] flex flex-col p-0">
                <div className="px-3 py-2 text-xs font-semibold text-slate-500 bg-slate-50 border-b border-slate-100 flex-shrink-0">
                    Destination Columns
                </div>
                <div className="overflow-y-auto p-1 min-h-0">
                    {availableColumns.map(column => (
                        <CustomDropdownItem
                            key={column.id}
                            onClick={() => onAddField(column)}
                            className="flex items-center gap-2 py-2 cursor-pointer"
                        >
                            <div className="p-1 rounded bg-slate-100 text-slate-500">
                                {getTypeIcon(column.dataType)}
                            </div>
                            <div className="flex flex-col">
                                <span className="text-sm font-medium text-slate-700">{column.name}</span>
                                <span className="text-[10px] text-slate-400 capitalize">{column.dataType}</span>
                            </div>
                        </CustomDropdownItem>
                    ))}
                    {availableColumns.length === 0 && (
                        <div className="px-3 py-4 text-center">
                            <p className="text-xs text-slate-500 mb-1">No more columns</p>
                            <p className="text-[10px] text-slate-400">All columns have been added</p>
                        </div>
                    )}
                </div>
            </CustomDropdownContent>
        </CustomDropdown>
    );

    return (
        <div className={className}>
            {/* Step Header */}
            <div className="flex items-center gap-2 mb-2">
                <div className="flex items-center justify-center w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-semibold">
                    3
                </div>
                <h3 className="text-sm font-semibold text-gray-900">Destination Sheet & Form Fields</h3>
            </div>

            {/* Destination Sheet Selector */}
            <TableSelector
                projectId={projectId}
                value={tableId}
                onValueChange={onTableChange}
                label="Destination Sheet"
                helpText="Select the sheet where form responses will be saved"
                className="space-y-2"
                required
                actionRight={addFieldDropdown}
            />
        </div>
    );
};
