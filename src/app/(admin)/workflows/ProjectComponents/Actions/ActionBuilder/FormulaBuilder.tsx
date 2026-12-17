'use client';

import { useState } from 'react';
import { Label } from '@/components/ui/Label';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { Calculator, Plus, X } from 'lucide-react';

interface Column {
    id: string;
    columnName: string;
    displayName?: string | null;
    dataType: string;
}

interface FormulaBuilderProps {
    columns: Column[];
    value?: string;
    onValueChange: (value: string) => void;
    label?: string;
    helpText?: string;
    className?: string;
}

const FORMULA_FUNCTIONS = [
    { name: 'SUM', description: 'Sum of values', example: 'SUM(column1, column2)' },
    { name: 'AVG', description: 'Average of values', example: 'AVG(column1)' },
    { name: 'COUNT', description: 'Count items', example: 'COUNT(column1)' },
    { name: 'IF', description: 'Conditional', example: 'IF(condition, true_value, false_value)' },
    { name: 'CONCAT', description: 'Concatenate text', example: 'CONCAT(column1, " ", column2)' },
    { name: 'ROUND', description: 'Round number', example: 'ROUND(column1, 2)' },
    { name: 'TODAY', description: 'Current date', example: 'TODAY()' },
    { name: 'DAYS_UNTIL', description: 'Days until date', example: 'DAYS_UNTIL(column1)' },
];

export default function FormulaBuilder({
    columns,
    value = '',
    onValueChange,
    label = 'Formula',
    helpText,
    className
}: FormulaBuilderProps) {
    const [showHelper, setShowHelper] = useState(false);
    const [formula, setFormula] = useState(value);

    const handleFormulaChange = (newFormula: string) => {
        setFormula(newFormula);
        onValueChange(newFormula);
    };

    const insertColumn = (columnId: string) => {
        const column = columns.find(c => c.id === columnId);
        if (column) {
            const columnRef = `[${column.displayName || column.columnName}]`;
            handleFormulaChange(formula + columnRef);
        }
    };

    const insertFunction = (funcName: string) => {
        const funcTemplate = funcName === 'TODAY' ? 'TODAY()' : `${funcName}(...)`;
        handleFormulaChange(formula + funcTemplate);
    };

    return (
        <div className={className}>
            <div className="flex items-center justify-between mb-2">
                <Label htmlFor="formula-input">
                    {label}
                </Label>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowHelper(!showHelper)}
                    className="text-xs"
                >
                    <Calculator className="h-3 w-3 mr-1" />
                    {showHelper ? 'Hide' : 'Show'} Helper
                </Button>
            </div>

            {showHelper && (
                <div className="mb-3 p-3 bg-blue-50 border border-blue-200 rounded-lg space-y-3">
                    {/* Available Columns */}
                    <div>
                        <div className="text-xs font-semibold text-status-blue mb-2">Available Columns:</div>
                        <div className="flex flex-wrap gap-2">
                            {columns.map((column) => (
                                <button
                                    key={column.id}
                                    type="button"
                                    onClick={() => insertColumn(column.id)}
                                    className="px-2 py-1 text-xs bg-card border border-blue-200 rounded hover:bg-blue-100 text-status-blue"
                                >
                                    {column.displayName || column.columnName}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Functions */}
                    <div>
                        <div className="text-xs font-semibold text-status-blue mb-2">Functions:</div>
                        <div className="flex flex-wrap gap-2">
                            {FORMULA_FUNCTIONS.map((func) => (
                                <button
                                    key={func.name}
                                    type="button"
                                    onClick={() => insertFunction(func.name)}
                                    className="px-2 py-1 text-xs bg-card border border-blue-200 rounded hover:bg-blue-100 text-status-blue"
                                    title={func.description}
                                >
                                    {func.name}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            <Textarea
                id="formula-input"
                value={formula}
                onChange={(e) => handleFormulaChange(e.target.value)}
                placeholder="e.g., [Price] × [Quantity] or IF([Status] = 'Done', '✓', '○')"
                rows={3}
                className="font-mono text-sm"
            />
            {helpText && (
                <p className="text-xs text-gray-500 mt-1">{helpText}</p>
            )}
            {formula && (
                <div className="mt-2 p-2 bg-gray-50 border border-gray-200 rounded text-xs">
                    <div className="font-semibold text-gray-700 mb-1">Preview:</div>
                    <div className="text-gray-600 font-mono">{formula}</div>
                </div>
            )}
        </div>
    );
}
