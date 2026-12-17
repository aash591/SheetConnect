'use client';

import { useState, useEffect } from 'react';
import { cn } from '@/lib/utils';
import {
    ChevronDown,
    Loader2,
    Check,
    ArrowRight,
    Hash,
    Calendar as CalendarIcon,
    Clock,
} from 'lucide-react';
import {
    comparisonTypes,
    getAvailableOperators as getSharedOperators,
    getColumnIcon,
    getComparisonIcon,
    getComparisonLabel,
    getComparisonSubtitle,
    getOperatorIcon,
    getOperatorLabel,
    getOperatorSubtitle,
} from './conditionOperators';
import type { ComparisonType, ValueOperator } from './conditionOperators';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { format } from 'date-fns';
import { Label } from '@/components/ui/Label';

// Column type from the API
interface Column {
    id: string;
    columnName: string;
    displayName?: string | null;
    dataType: string;
    data?: {
        config?: {
            options?: string[];
            [key: string]: any;
        };
        [key: string]: any;
    } | null;
}

// Trigger configuration structure
export type { ComparisonType };

export interface FieldChangedConfig {
    columnId: string;
    columnName?: string;
    operator: 'equals' | 'not_equals' | 'equals_any' | 'not_equals_any' | 'not_empty' | 'is_empty' | 'any_change' | 'mathematical';
    comparisonType?: ComparisonType;
    value?: any;
}

interface TriggerConfigProps {
    projectId?: string;
    tableId?: string;
    config: FieldChangedConfig | null;
    onChange: (config: FieldChangedConfig) => void;
    className?: string;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function TriggerConfig({ projectId, tableId, config, onChange, className }: TriggerConfigProps) {
    const [columns, setColumns] = useState<Column[]>([]);
    const [loading, setLoading] = useState(false);
    const [dynamicOptions, setDynamicOptions] = useState<string[]>([]);
    const [loadingDynamicOptions, setLoadingDynamicOptions] = useState(false);
    const [projectUsers, setProjectUsers] = useState<Array<{ id: string; name: string; email?: string }>>([]);
    const [loadingUsers, setLoadingUsers] = useState(false);
    const [monthOpen, setMonthOpen] = useState(false);
    const [calendarOpen, setCalendarOpen] = useState(false);

    // Fetch columns when tableId changes
    useEffect(() => {
        if (!projectId || !tableId) {
            setColumns([]);
            return;
        }

        const fetchColumns = async () => {
            setLoading(true);
            try {
                const response = await fetch(`/api/admin/projects/${projectId}/tables/${tableId}/columns`);
                if (response.ok) {
                    const data = await response.json();
                    setColumns(data.data || []);
                }
            } catch (error) {
                console.error('Error fetching columns:', error);
            } finally {
                setLoading(false);
            }
        };

        fetchColumns();
    }, [projectId, tableId]);

    const selectedColumn = columns.find(c => c.id === config?.columnId);

    // Fetch dynamic options when column uses table data source
    useEffect(() => {
        const colConfig = selectedColumn?.data?.config;
        if (
            !projectId ||
            !selectedColumn ||
            colConfig?.dataSourceType !== 'table' ||
            !colConfig?.sourceTableId ||
            !colConfig?.sourceColumnId
        ) {
            setDynamicOptions([]);
            return;
        }

        const fetchDynamicOptions = async () => {
            setLoadingDynamicOptions(true);
            try {
                const response = await fetch(`/api/admin/sheet/${projectId}`, {
                    credentials: 'include',
                });
                const result = await response.json();

                if (result.success && result.data?.tables) {
                    const sourceTable = result.data.tables.find((t: any) => t.id === colConfig.sourceTableId);
                    if (sourceTable && Array.isArray(sourceTable.rows) && sourceTable.rows.length > 0) {
                        const targetColumn = sourceTable.columns?.find((c: any) => c.id === colConfig.sourceColumnId);
                        const targetColumnName = targetColumn?.columnName || targetColumn?.name;

                        if (targetColumnName) {
                            const values = sourceTable.rows
                                .map((row: any) => {
                                    const cell = row[targetColumnName];
                                    if (typeof cell === 'object' && cell !== null) {
                                        return cell.v ?? cell.m ?? null;
                                    }
                                    return cell;
                                })
                                .filter((val: any) =>
                                    val !== undefined &&
                                    val !== null &&
                                    typeof val !== 'object' &&
                                    String(val).trim() !== ''
                                )
                                .map((val: any) => String(val));

                            setDynamicOptions(Array.from(new Set(values)));
                        } else {
                            setDynamicOptions([]);
                        }
                    } else {
                        setDynamicOptions([]);
                    }
                } else {
                    setDynamicOptions([]);
                }
            } catch (error) {
                console.error('Failed to fetch dynamic options:', error);
                setDynamicOptions([]);
            } finally {
                setLoadingDynamicOptions(false);
            }
        };

        fetchDynamicOptions();
    }, [projectId, selectedColumn?.id, selectedColumn?.data?.config?.dataSourceType, selectedColumn?.data?.config?.sourceTableId, selectedColumn?.data?.config?.sourceColumnId]);

    // Fetch project users when a who_did column is selected
    useEffect(() => {
        const colType = selectedColumn?.dataType?.toLowerCase();
        if (!projectId || (colType !== 'who_did' && colType !== 'created_by' && colType !== 'updated_by')) {
            return;
        }

        const fetchUsers = async () => {
            setLoadingUsers(true);
            try {
                // Fetch teams first
                const teamsResponse = await fetch(`/api/admin/projects/${projectId}/teams`, {
                    credentials: 'include',
                });
                const teamsData = await teamsResponse.json();
                if (!teamsData.success || !teamsData.data) {
                    setProjectUsers([]);
                    return;
                }

                // Fetch members from all teams in parallel
                const memberPromises = teamsData.data.map(async (team: any) => {
                    try {
                        const membersResponse = await fetch(`/api/admin/teams/${team.id}/members`, {
                            credentials: 'include',
                        });
                        const membersData = await membersResponse.json();
                        if (membersData.success && membersData.data) {
                            return membersData.data.map((m: any) => ({
                                id: m.userId || m.id,
                                name: m.userName || m.name || m.userEmail || 'Unknown',
                                email: m.userEmail || m.email,
                            }));
                        }
                        return [];
                    } catch {
                        return [];
                    }
                });

                const membersArrays = await Promise.all(memberPromises);
                // Deduplicate users
                const usersMap = new Map<string, { id: string; name: string; email?: string }>();
                membersArrays.flat().forEach((user: any) => {
                    if (user.id && !usersMap.has(user.id)) {
                        usersMap.set(user.id, user);
                    }
                });
                setProjectUsers(Array.from(usersMap.values()));
            } catch (error) {
                console.error('Failed to fetch project users:', error);
                setProjectUsers([]);
            } finally {
                setLoadingUsers(false);
            }
        };

        fetchUsers();
    }, [projectId, selectedColumn?.id, selectedColumn?.dataType]);

    // Operator list comes from the shared condition vocabulary, so Step 1 and the
    // form builder field rules always offer the same choices.
    const getAvailableOperators = (column: Column | undefined): ValueOperator[] =>
        getSharedOperators(column?.dataType, column?.data?.config?.dateFormat, 'trigger');

    // Get value options based on column type
    const getValueOptions = (column: Column | undefined): Array<{ id: string; label: string; color?: string }> | null => {
        if (!column) return null;

        const type = column.dataType?.toLowerCase();

        switch (type) {
            case 'select':
            case 'multiselect': {
                const colConfig = column.data?.config;
                // Dynamic options from another sheet
                if (colConfig?.dataSourceType === 'table') {
                    if (loadingDynamicOptions) return []; // return empty while loading
                    return dynamicOptions.map((opt) => ({
                        id: opt,
                        label: opt,
                    }));
                }
                // Manual options stored in config
                const rawOptions = colConfig?.options;
                if (!rawOptions || !Array.isArray(rawOptions)) return [];
                return rawOptions.map((opt: string) => ({
                    id: opt,
                    label: opt,
                }));
            }
            case 'date': {
                // For month-only date columns, provide month options for equals/equals_any
                const dateFormat = column.data?.config?.dateFormat || 'full';
                if (dateFormat === 'month-only') {
                    return MONTH_NAMES.map((m) => ({ id: m, label: m }));
                }
                return null;
            }
            case 'who_did':
            case 'created_by':
            case 'updated_by': {
                // Return project users as options
                if (loadingUsers) return []; // return empty while loading
                return projectUsers.map((user) => ({
                    id: user.name, // Store user name as the value (matches how who_did stores data)
                    label: user.name + (user.email ? ` (${user.email})` : ''),
                }));
            }
            default:
                return null; // Text input needed
        }
    };

    const handleColumnChange = (columnId: string) => {
        const column = columns.find(c => c.id === columnId);
        const availableOps = getAvailableOperators(column);

        onChange({
            columnId,
            columnName: column?.columnName,
            operator: availableOps[0] || 'any_change',
            value: undefined,
        });
    };

    const handleOperatorChange = (operator: ValueOperator) => {
        onChange({
            ...config!,
            operator,
            comparisonType: operator === 'mathematical' ? 'greater_than' : undefined,
            value: undefined,
        });
    };

    const handleComparisonTypeChange = (comparisonType: ComparisonType) => {
        onChange({
            ...config!,
            comparisonType,
            value: undefined,
        });
    };

    const handleValueChange = (value: any) => {
        onChange({
            ...config!,
            value,
        });
    };

    const valueOptions = getValueOptions(selectedColumn);
    const availableOperators = getAvailableOperators(selectedColumn);
    const needsValueInput = config?.operator === 'equals' || config?.operator === 'not_equals' || config?.operator === 'equals_any' || config?.operator === 'not_equals_any';
    const isAnyMultiOperator = config?.operator === 'equals_any' || config?.operator === 'not_equals_any';
    const isMathematical = config?.operator === 'mathematical';
    const selectedColumnType = selectedColumn?.dataType?.toLowerCase();
    const isDateColumn = selectedColumnType === 'date' || selectedColumnType === 'created_at' || selectedColumnType === 'updated_at';
    const isUserColumn = selectedColumnType === 'who_did' || selectedColumnType === 'created_by' || selectedColumnType === 'updated_by';
    const dateFormat = isDateColumn && (selectedColumnType === 'created_at' || selectedColumnType === 'updated_at')
        ? (selectedColumn?.data?.config?.dateSubFormat === 'date-with-time' ? 'date-with-time' : 'full')
        : (selectedColumn?.data?.config?.dateFormat || 'full');

    if (!projectId || !tableId) {
        return (
            <div className={cn("p-4 bg-amber-50 border border-amber-200 rounded-lg", className)}>
                <p className="text-sm text-status-amber">Select a table first to configure the trigger.</p>
            </div>
        );
    }

    return (
        <div className={cn("space-y-4", className)}>
            {/* Column Selector */}
            <div className="space-y-2">
                <Label className="popup-label">Watch this column</Label>
                <CustomDropdown
                    trigger={
                        <button
                            type="button"
                            className={cn(
                                "flex items-center justify-between w-full h-11 px-3 py-2 text-sm text-left bg-card border rounded-xl border-slate-200",
                                "focus:outline-none focus:border-slate-300 focus:ring-0",
                                "hover:border-slate-300 transition-colors"
                            )}
                        >
                            {loading ? (
                                <span className="flex items-center gap-2 text-slate-400">
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    Loading columns...
                                </span>
                            ) : selectedColumn ? (
                                <span className="flex items-center gap-2 truncate text-slate-900">
                                    {(() => {
                                        const Icon = getColumnIcon(selectedColumn.dataType);
                                        return <Icon className="h-4 w-4 text-slate-400 flex-shrink-0" />;
                                    })()}
                                    <span className="truncate">{selectedColumn.displayName || selectedColumn.columnName}</span>
                                </span>
                            ) : (
                                <span className="text-slate-500">Select a column</span>
                            )}
                            <ChevronDown className="h-4 w-4 opacity-50" />
                        </button>
                    }
                    matchWidth={true}
                    className="flex-1 w-full"
                >
                    <CustomDropdownContent className="max-h-[300px] overflow-y-auto p-1 w-full">
                        {columns.length === 0 ? (
                            <div className="px-3 py-2 text-sm text-slate-500">No columns available</div>
                        ) : (
                            columns.map((column) => {
                                const Icon = getColumnIcon(column.dataType);
                                return (
                                    <CustomDropdownItem
                                        key={column.id}
                                        onClick={() => handleColumnChange(column.id)}
                                        className="flex items-center gap-2"
                                    >
                                        <Icon className="h-4 w-4 text-slate-400 flex-shrink-0" />
                                        <div className="flex flex-col min-w-0 flex-1">
                                            <span className="font-medium truncate">{column.displayName || column.columnName}</span>
                                            <span className="text-[10px] text-slate-400 capitalize">{column.dataType.replace('_', ' ')}</span>
                                        </div>
                                        {config?.columnId === column.id && (
                                            <Check className="w-4 h-4 text-primary flex-shrink-0" />
                                        )}
                                    </CustomDropdownItem>
                                );
                            })
                        )}
                    </CustomDropdownContent>
                </CustomDropdown>
            </div>

            {/* Operator Selector (only show if column selected) */}
            {config?.columnId && availableOperators.length > 1 && (
                <div className="space-y-2 animate-in fade-in slide-in-from-top-1 duration-200">
                    <Label className="popup-label">Trigger condition</Label>
                    <CustomDropdown
                        trigger={
                            <button
                                type="button"
                                className={cn(
                                    "flex items-center justify-between w-full h-11 px-3 py-2 text-sm text-left bg-card border rounded-xl border-slate-200",
                                    "focus:outline-none focus:border-slate-300 focus:ring-0",
                                    "hover:border-slate-300 transition-colors"
                                )}
                            >
                                <div className="flex items-center gap-2 truncate">
                                    {(() => {
                                        const Icon = getOperatorIcon(config.operator);
                                        return <Icon className="h-4 w-4 text-slate-400 flex-shrink-0" />;
                                    })()}
                                    <span className="truncate text-slate-900 font-medium">
                                        {getOperatorLabel(config.operator, isDateColumn) || 'Select condition...'}
                                    </span>
                                </div>
                                <ChevronDown className="h-4 w-4 opacity-50" />
                            </button>
                        }
                        matchWidth={true}
                        className="w-full"
                    >
                        <CustomDropdownContent className="p-1 w-full">
                            {availableOperators.map((op) => {
                                const Icon = getOperatorIcon(op);
                                const isSelected = config.operator === op;
                                return (
                                    <CustomDropdownItem
                                        key={op}
                                        onClick={() => handleOperatorChange(op)}
                                        className="flex items-center gap-3 py-2.5"
                                    >
                                        <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0">
                                            <Icon className="h-4 w-4 text-slate-500" />
                                        </div>
                                        <div className="flex flex-col flex-1 min-w-0">
                                            <span className={cn("font-medium leading-tight", isSelected ? "text-primary" : "text-slate-900")}>
                                                {getOperatorLabel(op, isDateColumn)}
                                            </span>
                                            <span className="text-[10px] text-slate-500 leading-tight">
                                                {getOperatorSubtitle(op, isDateColumn)}
                                            </span>
                                        </div>
                                        {isSelected && (
                                            <Check className="w-4 h-4 text-primary flex-shrink-0" />
                                        )}
                                    </CustomDropdownItem>
                                );
                            })}
                        </CustomDropdownContent>
                    </CustomDropdown>
                </div>
            )}

            {/* Mathematical: Comparison Type + Value Input */}
            {config?.columnId && isMathematical && (
                <div className="space-y-4 animate-in fade-in slide-in-from-top-1 duration-200">
                    {/* Comparison Type Selector */}
                    <div className="space-y-2">
                        <Label className="popup-label">Comparison type</Label>
                        <CustomDropdown
                            trigger={
                                <button
                                    type="button"
                                    className={cn(
                                        "flex items-center justify-between w-full h-11 px-3 py-2 text-sm text-left bg-card border rounded-xl border-slate-200",
                                        "focus:outline-none focus:border-slate-300 focus:ring-0",
                                        "hover:border-slate-300 transition-colors"
                                    )}
                                >
                                    <div className="flex items-center gap-2 truncate">
                                        {(() => {
                                            const ct = config.comparisonType || 'greater_than';
                                            const Icon = getComparisonIcon(ct);
                                            return <Icon className="h-4 w-4 text-slate-400 flex-shrink-0" />;
                                        })()}
                                        <span className="truncate text-slate-900 font-medium">
                                            {getComparisonLabel(config.comparisonType || 'greater_than', isDateColumn)}
                                        </span>
                                    </div>
                                    <ChevronDown className="h-4 w-4 opacity-50" />
                                </button>
                            }
                            matchWidth={true}
                            className="w-full"
                        >
                            <CustomDropdownContent className="p-1 w-full">
                                {comparisonTypes.map((ct) => {
                                    const Icon = getComparisonIcon(ct);
                                    const isSelected = (config.comparisonType || 'greater_than') === ct;
                                    return (
                                        <CustomDropdownItem
                                            key={ct}
                                            onClick={() => handleComparisonTypeChange(ct)}
                                            className="flex items-center gap-3 py-2.5"
                                        >
                                            <div className="w-8 h-8 rounded-lg bg-purple-50 flex items-center justify-center flex-shrink-0">
                                                <Icon className="h-4 w-4 text-status-purple" />
                                            </div>
                                            <div className="flex flex-col flex-1 min-w-0">
                                                <span className={cn("font-medium leading-tight", isSelected ? "text-primary" : "text-slate-900")}>
                                                    {getComparisonLabel(ct, isDateColumn)}
                                                </span>
                                                <span className="text-[10px] text-slate-500 leading-tight">
                                                    {getComparisonSubtitle(ct, isDateColumn)}
                                                </span>
                                            </div>
                                            {isSelected && (
                                                <Check className="w-4 h-4 text-primary flex-shrink-0" />
                                            )}
                                        </CustomDropdownItem>
                                    );
                                })}
                            </CustomDropdownContent>
                        </CustomDropdown>
                    </div>

                    {/* Value Input — adapts to column type and dateFormat */}
                    <div className="space-y-2">
                        <Label className="popup-label">
                            {isDateColumn ? 'Compare with date' : 'Compare with value'}
                        </Label>
                        {isDateColumn ? (
                            <div className="relative">
                                {(() => {
                                    // Parse value to Date
                                    let currentDate: Date | undefined;
                                    if (config.value) {
                                        const parts = String(config.value).split('-').map(Number);
                                        if (parts.length === 3) currentDate = new Date(parts[0], parts[1] - 1, parts[2]);
                                        else if (parts.length === 2) currentDate = new Date(parts[0], parts[1] - 1, 1);
                                        else if (parts.length === 1) currentDate = new Date(parts[0], 0, 1);
                                    }

                                    const startYear = selectedColumn?.data?.config?.dateValidation?.startYear ?? 1960;
                                    const endYear = selectedColumn?.data?.config?.dateValidation?.endYear ?? 2050;

                                    // Helper for Month Picker
                                    const renderMonthPicker = () => (
                                        <Popover open={monthOpen} onOpenChange={setMonthOpen}>
                                            <PopoverTrigger asChild>
                                                <button
                                                    type="button"
                                                    className={cn(
                                                        "h-11 px-3 w-full flex items-center justify-between gap-2 border border-slate-200 rounded-xl text-sm bg-card hover:bg-slate-50 transition-colors focus:outline-none focus:border-slate-300",
                                                        !currentDate && "text-slate-400"
                                                    )}
                                                >
                                                    <span className={cn("font-medium", currentDate ? "text-slate-900" : "text-slate-400")}>
                                                        {currentDate ? format(currentDate, 'MMMM') : "Select month"}
                                                    </span>
                                                    <ChevronDown className="w-4 h-4 text-slate-400" />
                                                </button>
                                            </PopoverTrigger>
                                            <PopoverContent className="w-[180px] p-1 z-[10002] max-h-[250px] overflow-y-auto duration-200" align="start">
                                                <div className="flex flex-col gap-0.5">
                                                    {Array.from({ length: 12 }, (_, i) => {
                                                        const d = new Date();
                                                        d.setMonth(i);
                                                        return format(d, 'MMMM');
                                                    }).map((m, i) => (
                                                        <button
                                                            key={m}
                                                            type="button"
                                                            onClick={() => {
                                                                // If year is set, keep it, otherwise current year
                                                                const year = currentDate ? currentDate.getFullYear() : new Date().getFullYear();
                                                                const day = 1;
                                                                const month = String(i + 1).padStart(2, '0');
                                                                // Use YYYY-MM format for month-year or month-only logic preference? 
                                                                // TriggerConfig usually expects specific values.
                                                                // For 'month-only', maybe we just store month number or name? 
                                                                // But let's stick to YYYY-MM-DD-ish format or YYYY-MM for now.
                                                                if (dateFormat === 'month-only') {
                                                                    // For month-only, maybe we just set a dummy year or just the month name if the operator expects it?
                                                                    // Wait, getValueOptions previously returned month names for month-only. 
                                                                    // So value should be "January", etc.
                                                                    handleValueChange(m);
                                                                } else {
                                                                    handleValueChange(`${year}-${month}`);
                                                                }
                                                                setMonthOpen(false);
                                                            }}
                                                            className={cn(
                                                                "flex items-center justify-start h-9 px-3 rounded text-sm font-medium transition-colors w-full text-left",
                                                                (currentDate && currentDate.getMonth() === i)
                                                                    ? "bg-slate-100 text-slate-900"
                                                                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                                                            )}
                                                        >
                                                            {m}
                                                        </button>
                                                    ))}
                                                </div>
                                            </PopoverContent>
                                        </Popover>
                                    );

                                    // Helper for Year Input
                                    const renderYearInput = (className?: string) => (
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            value={currentDate ? currentDate.getFullYear().toString() : ''}
                                            onChange={(e) => {
                                                const valStr = e.target.value.replace(/[^0-9]/g, '').slice(0, 4);
                                                if (!valStr) {
                                                    // Clear logic?
                                                    return;
                                                }
                                                const val = parseInt(valStr);
                                                if (dateFormat === 'year-only') {
                                                    handleValueChange(String(val));
                                                } else {
                                                    const month = currentDate ? String(currentDate.getMonth() + 1).padStart(2, '0') : '01';
                                                    handleValueChange(`${val}-${month}`);
                                                }
                                            }}
                                            min={startYear}
                                            max={endYear}
                                            className={cn(
                                                "h-11 px-3 border border-slate-200 rounded-xl text-sm bg-card hover:bg-slate-50 transition-colors focus:outline-none focus:border-slate-300 font-medium text-slate-700",
                                                className || "w-[100px] text-center"
                                            )}
                                            placeholder="YYYY"
                                        />
                                    );

                                    if (dateFormat === 'date-with-time') {
                                        return (
                                            <div className="relative">
                                                <input
                                                    type="datetime-local"
                                                    value={config.value || ''}
                                                    onChange={(e) => handleValueChange(e.target.value)}
                                                    className={cn(
                                                        "w-full h-11 px-3 py-2 pl-9 text-sm",
                                                        "bg-card border border-slate-200 rounded-xl",
                                                        "focus:outline-none focus:border-slate-300 focus:ring-0",
                                                        "hover:border-slate-300 transition-colors"
                                                    )}
                                                />
                                                <CalendarIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                            </div>
                                        );
                                    } else if (dateFormat === 'month-year') {
                                        return (
                                            <div className="flex gap-2 w-full">
                                                <div className="flex-1">
                                                    {renderMonthPicker()}
                                                </div>
                                                {renderYearInput("w-[100px] text-center")}
                                            </div>
                                        );
                                    } else if (dateFormat === 'month-only') {
                                        /* Reuse getValueOptions logic for month-only? 
                                           It returns options, so it renders as a Select normally triggered by availableOperators?
                                           But here we are in the mathematical/value input section.
                                           If operator is 'mathematical', month-only shouldn't be here (we returned 'equals' only).
                                           So this block might not be reached for 'mathematical'. 
                                           But if it is 'equals', it uses a different input path (getValueOptions).
                                           So this specific block is for 'mathematical' mainly? 
                                           Wait, 'isDateColumn' block handles ALL inputs for date columns in this section?
                                           No, this section is under "Mathematical: Comparison Type + Value Input".
                                           AND under "Value Input" (lines 557+).
                                           So yes, it handles value input. */
                                        return (
                                            <div className="w-full flex">
                                                {renderMonthPicker()}
                                            </div>
                                        );
                                    } else if (dateFormat === 'year-only') {
                                        return (
                                            <div className="w-full flex">
                                                {renderYearInput("w-full text-left")}
                                            </div>
                                        );
                                    } else if (dateFormat === 'time-only') {
                                        return (
                                            <div className="relative">
                                                <input
                                                    type="time"
                                                    value={config.value || ''}
                                                    onChange={(e) => handleValueChange(e.target.value)}
                                                    className={cn(
                                                        "w-full h-11 px-3 py-2 pl-9 text-sm",
                                                        "bg-card border border-slate-200 rounded-xl",
                                                        "focus:outline-none focus:border-slate-300 focus:ring-0",
                                                        "hover:border-slate-300 transition-colors"
                                                    )}
                                                />
                                                <Clock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                            </div>
                                        );
                                    }

                                    // Default: Full Date
                                    return (
                                        <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                                            <PopoverTrigger asChild>
                                                <button
                                                    type="button"
                                                    className={cn(
                                                        "flex items-center justify-between w-full h-11 px-3 py-2 text-sm text-left bg-card border rounded-xl border-slate-200",
                                                        "focus:outline-none focus:border-slate-300 focus:ring-0",
                                                        "hover:border-slate-300 transition-colors",
                                                        !config.value && "text-slate-400"
                                                    )}
                                                >
                                                    <div className="flex items-center gap-2 truncate">
                                                        <CalendarIcon className="h-4 w-4 text-slate-400 flex-shrink-0" />
                                                        <span className={cn("truncate", !config.value && "text-slate-400 font-normal", config.value && "text-slate-900 font-medium")}>
                                                            {currentDate ? format(currentDate, 'dd MMM yyyy') : 'Pick a date'}
                                                        </span>
                                                    </div>
                                                    <ChevronDown className="h-4 w-4 opacity-50" />
                                                </button>
                                            </PopoverTrigger>
                                            <PopoverContent className="w-auto overflow-hidden p-0 z-[10001] duration-200" align="start">
                                                <Calendar
                                                    mode="single"
                                                    selected={currentDate}
                                                    captionLayout="dropdown"
                                                    startMonth={new Date(startYear, 0)}
                                                    endMonth={new Date(endYear, 11)}
                                                    onSelect={(date) => {
                                                        if (date) {
                                                            const year = date.getFullYear();
                                                            const month = String(date.getMonth() + 1).padStart(2, '0');
                                                            const day = String(date.getDate()).padStart(2, '0');
                                                            handleValueChange(`${year}-${month}-${day}`);
                                                        } else {
                                                            handleValueChange('');
                                                        }
                                                        setCalendarOpen(false);
                                                    }}
                                                />
                                            </PopoverContent>
                                        </Popover>
                                    );
                                })()}
                            </div>
                        ) : (
                            // Number input
                            <div className="relative">
                                <input
                                    type="number"
                                    value={config.value ?? ''}
                                    onChange={(e) => handleValueChange(e.target.value)}
                                    placeholder="Enter number..."
                                    className={cn(
                                        "w-full h-11 px-3 py-2 pl-9 text-sm",
                                        "bg-card border border-slate-200 rounded-xl",
                                        "focus:outline-none focus:border-slate-300 focus:ring-0",
                                        "hover:border-slate-300 transition-colors placeholder:text-slate-400"
                                    )}
                                />
                                <Hash className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Value Selector (only show if operator is 'equals' or 'equals_any') */}
            {config?.columnId && needsValueInput && (
                <div className="space-y-2 animate-in fade-in slide-in-from-top-1 duration-200">
                    <Label className="popup-label">
                        {isAnyMultiOperator
                            ? (config.operator === 'not_equals_any'
                                ? 'Not equal to any of these'
                                : (isDateColumn ? 'Matches any of these dates' : isUserColumn ? 'Matches any of these users' : 'Matches any of these values'))
                            : config.operator === 'not_equals'
                                ? 'Not equal to'
                                : (isDateColumn ? 'Changes to date' : isUserColumn ? 'Select user' : 'Changes to value')}
                    </Label>

                    {valueOptions ? (
                        // Dropdown for select/checkbox types
                        <CustomDropdown
                            trigger={
                                <button
                                    type="button"
                                    className={cn(
                                        "flex items-center justify-between w-full min-h-[44px] px-3 py-2 text-sm text-left bg-card border rounded-xl border-slate-200",
                                        "focus:outline-none focus:border-slate-300 focus:ring-0",
                                        "hover:border-slate-300 transition-colors"
                                    )}
                                >
                                    {isAnyMultiOperator ? (
                                        Array.isArray(config.value) && config.value.length > 0 ? (
                                            <div className="flex flex-wrap gap-1">
                                                {config.value.map((val: string) => {
                                                    const opt = valueOptions.find(o => o.id === val);
                                                    return (
                                                        <span key={val} className="flex items-center gap-1 bg-slate-100 px-2 py-0.5 rounded-full text-xs font-medium border border-slate-200">
                                                            {opt?.color && (
                                                                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: opt.color }} />
                                                            )}
                                                            {opt?.label || val}
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                        ) : (
                                            <span className="text-slate-500">Select values...</span>
                                        )
                                    ) : (
                                        config.value ? (
                                            <span className="flex items-center gap-2">
                                                {valueOptions.find(o => o.id === config.value)?.color && (
                                                    <span
                                                        className="w-3 h-3 rounded-full"
                                                        style={{ backgroundColor: valueOptions.find(o => o.id === config.value)?.color }}
                                                    />
                                                )}
                                                <span className="text-slate-900">
                                                    {valueOptions.find(o => o.id === config.value)?.label || config.value}
                                                </span>
                                            </span>
                                        ) : (
                                            <span className="text-slate-500">Select value...</span>
                                        )
                                    )}
                                    <ChevronDown className="h-4 w-4 opacity-50 ml-2" />
                                </button>
                            }
                            matchWidth={true}
                            className="w-full"
                        >
                            <CustomDropdownContent className="max-h-60 overflow-y-auto p-1 w-full">
                                {(loadingDynamicOptions || loadingUsers) ? (
                                    <div className="flex items-center justify-center gap-2 py-4 text-slate-400">
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        <span className="text-sm">{loadingUsers ? 'Loading users...' : 'Loading options...'}</span>
                                    </div>
                                ) : valueOptions.length === 0 ? (
                                    <div className="px-3 py-4 text-sm text-slate-400 text-center">
                                        No options available
                                    </div>
                                ) : (
                                    valueOptions.map((option) => {
                                        const isSelected = isAnyMultiOperator
                                            ? Array.isArray(config.value) && config.value.includes(option.id)
                                            : config.value === option.id;

                                        if (isAnyMultiOperator) {
                                            return (
                                                <button
                                                    key={option.id}
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        const current = Array.isArray(config.value) ? config.value : [];
                                                        const newValue = current.includes(option.id)
                                                            ? current.filter((v: string) => v !== option.id)
                                                            : [...current, option.id];
                                                        handleValueChange(newValue);
                                                    }}
                                                    className="relative flex w-full cursor-pointer select-none items-center justify-between rounded-sm px-3 py-2 text-sm outline-none transition-colors hover:bg-slate-50 hover:text-primary focus:bg-slate-50 text-left whitespace-nowrap text-slate-700"
                                                >
                                                    <span className="flex items-center gap-2">
                                                        <div className={cn(
                                                            "w-4 h-4 rounded border flex items-center justify-center transition-colors",
                                                            isSelected ? "bg-primary border-primary" : "border-slate-300"
                                                        )}>
                                                            {isSelected && <Check className="w-3 h-3 text-white" />}
                                                        </div>
                                                        {option.color && (
                                                            <span
                                                                className="w-3 h-3 rounded-full"
                                                                style={{ backgroundColor: option.color }}
                                                            />
                                                        )}
                                                        <span>{option.label}</span>
                                                    </span>
                                                </button>
                                            );
                                        }

                                        return (
                                            <CustomDropdownItem
                                                key={option.id}
                                                onClick={() => handleValueChange(option.id)}
                                                className="flex items-center justify-between"
                                            >
                                                <span className="flex items-center gap-2">
                                                    {option.color && (
                                                        <span
                                                            className="w-3 h-3 rounded-full"
                                                            style={{ backgroundColor: option.color }}
                                                        />
                                                    )}
                                                    <span>{option.label}</span>
                                                </span>
                                                {isSelected && (
                                                    <Check className="w-4 h-4 text-primary" />
                                                )}
                                            </CustomDropdownItem>
                                        );
                                    })
                                )}
                            </CustomDropdownContent>
                        </CustomDropdown>
                    ) : isDateColumn ? (
                        (() => {
                            const startYear = selectedColumn?.data?.config?.dateValidation?.startYear ?? 1960;
                            const endYear = selectedColumn?.data?.config?.dateValidation?.endYear ?? 2050;

                            const parseDate = (val: string): Date | undefined => {
                                if (!val) return undefined;
                                const parts = String(val).split('-').map(Number);
                                if (parts.length === 3 && !isNaN(parts[0])) return new Date(parts[0], parts[1] - 1, parts[2]);
                                if (parts.length === 2 && !isNaN(parts[0])) return new Date(parts[0], parts[1] - 1, 1);
                                if (parts.length === 1 && !isNaN(parts[0])) return new Date(parts[0], 0, 1);
                                return undefined;
                            };

                            const dateToStr = (d: Date): string => {
                                const y = d.getFullYear();
                                const m = String(d.getMonth() + 1).padStart(2, '0');
                                const day = String(d.getDate()).padStart(2, '0');
                                if (dateFormat === 'year-only') return String(y);
                                if (dateFormat === 'month-year') return `${y}-${m}`;
                                return `${y}-${m}-${day}`;
                            };

                            const fmtDisplay = (val: string): string => {
                                try {
                                    if (dateFormat === 'year-only' || dateFormat === 'time-only' || dateFormat === 'date-with-time') return val;
                                    const d = parseDate(val);
                                    if (!d || isNaN(d.getTime())) return val;
                                    if (dateFormat === 'month-year') return format(d, 'MMM yyyy');
                                    return format(d, 'dd MMM yyyy');
                                } catch { return val; }
                            };

                            if (isAnyMultiOperator) {
                                const selectedDates: Date[] = Array.isArray(config.value)
                                    ? config.value.map((v: string) => parseDate(v)).filter(Boolean) as Date[]
                                    : [];

                                const tagsEl = Array.isArray(config.value) && config.value.length > 0 ? (
                                    <div className="flex flex-wrap gap-1.5">
                                        {config.value.map((val: string, idx: number) => (
                                            <span key={idx} className="flex items-center gap-1 bg-slate-100 px-2 py-1 rounded-md text-xs font-medium border border-slate-200">
                                                <CalendarIcon className="w-3 h-3 text-slate-400" />
                                                {fmtDisplay(val)}
                                                <button type="button" onClick={() => {
                                                    const nv = (Array.isArray(config.value) ? config.value : []).filter((_: string, i: number) => i !== idx);
                                                    handleValueChange(nv);
                                                }} className="hover:text-status-red ml-0.5">&times;</button>
                                            </span>
                                        ))}
                                    </div>
                                ) : null;

                                return (
                                    <div className="space-y-2">
                                        {tagsEl}
                                        <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                                            <PopoverTrigger asChild>
                                                <button type="button" className={cn(
                                                    "flex items-center justify-center gap-2 w-full h-11 px-3 py-2 text-sm bg-card border rounded-xl border-slate-200 border-dashed",
                                                    "focus:outline-none focus:border-slate-300",
                                                    "hover:border-slate-300 hover:bg-slate-50 transition-colors text-slate-500"
                                                )}>
                                                    <CalendarIcon className="h-4 w-4" />
                                                    <span>{selectedDates.length > 0 ? 'Add more dates...' : 'Pick dates...'}</span>
                                                </button>
                                            </PopoverTrigger>
                                            <PopoverContent className="w-auto overflow-hidden p-0 z-[10001] duration-200" align="start">
                                                <Calendar
                                                    mode="multiple"
                                                    selected={selectedDates}
                                                    captionLayout="dropdown"
                                                    startMonth={new Date(startYear, 0)}
                                                    endMonth={new Date(endYear, 11)}
                                                    onSelect={(dates) => {
                                                        if (dates && dates.length > 0) {
                                                            handleValueChange(dates.map(d => dateToStr(d)));
                                                        } else {
                                                            handleValueChange([]);
                                                        }
                                                    }}
                                                />
                                            </PopoverContent>
                                        </Popover>
                                    </div>
                                );
                            }

                            // Single date (equals)
                            const currentDate = parseDate(config.value);

                            if (dateFormat === 'date-with-time') {
                                return (
                                    <div className="relative">
                                        <input type="datetime-local" value={config.value || ''} onChange={(e) => handleValueChange(e.target.value)}
                                            className={cn("w-full h-11 px-3 py-2 pl-9 text-sm", "bg-card border border-slate-200 rounded-xl",
                                                "focus:outline-none focus:border-slate-300 focus:ring-0", "hover:border-slate-300 transition-colors")} />
                                        <CalendarIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                    </div>
                                );
                            } else if (dateFormat === 'time-only') {
                                return (
                                    <div className="relative">
                                        <input type="time" value={config.value || ''} onChange={(e) => handleValueChange(e.target.value)}
                                            className={cn("w-full h-11 px-3 py-2 pl-9 text-sm", "bg-card border border-slate-200 rounded-xl",
                                                "focus:outline-none focus:border-slate-300 focus:ring-0", "hover:border-slate-300 transition-colors")} />
                                        <Clock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                    </div>
                                );
                            } else if (dateFormat === 'year-only') {
                                return (
                                    <div className="relative">
                                        <input type="text" inputMode="numeric" value={config.value || ''} placeholder="YYYY"
                                            onChange={(e) => handleValueChange(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                                            className={cn("w-full h-11 px-3 py-2 pl-9 text-sm font-medium text-slate-700", "bg-card border border-slate-200 rounded-xl",
                                                "focus:outline-none focus:border-slate-300 focus:ring-0", "hover:border-slate-300 transition-colors")} />
                                        <CalendarIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                    </div>
                                );
                            } else if (dateFormat === 'month-year') {
                                return (
                                    <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                                        <PopoverTrigger asChild>
                                            <button type="button" className={cn(
                                                "flex items-center justify-between w-full h-11 px-3 py-2 text-sm text-left bg-card border rounded-xl border-slate-200",
                                                "focus:outline-none focus:border-slate-300 focus:ring-0", "hover:border-slate-300 transition-colors",
                                                !config.value && "text-slate-400")}>
                                                <div className="flex items-center gap-2 truncate">
                                                    <CalendarIcon className="h-4 w-4 text-slate-400 flex-shrink-0" />
                                                    <span className={cn("truncate", !config.value ? "text-slate-400 font-normal" : "text-slate-900 font-medium")}>
                                                        {currentDate ? format(currentDate, 'MMM yyyy') : 'Pick month & year'}
                                                    </span>
                                                </div>
                                                <ChevronDown className="h-4 w-4 opacity-50" />
                                            </button>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-auto overflow-hidden p-0 z-[10001]" align="start">
                                            <Calendar mode="single" selected={currentDate} captionLayout="dropdown"
                                                startMonth={new Date(startYear, 0)} endMonth={new Date(endYear, 11)}
                                                onSelect={(date) => {
                                                    if (date) handleValueChange(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`);
                                                    setCalendarOpen(false);
                                                }} />
                                        </PopoverContent>
                                    </Popover>
                                );
                            }

                            // Default: Full date Calendar picker
                            return (
                                <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                                    <PopoverTrigger asChild>
                                        <button type="button" className={cn(
                                            "flex items-center justify-between w-full h-11 px-3 py-2 text-sm text-left bg-card border rounded-xl border-slate-200",
                                            "focus:outline-none focus:border-slate-300 focus:ring-0", "hover:border-slate-300 transition-colors",
                                            !config.value && "text-slate-400")}>
                                            <div className="flex items-center gap-2 truncate">
                                                <CalendarIcon className="h-4 w-4 text-slate-400 flex-shrink-0" />
                                                <span className={cn("truncate", !config.value ? "text-slate-400 font-normal" : "text-slate-900 font-medium")}>
                                                    {currentDate ? format(currentDate, 'dd MMM yyyy') : 'Pick a date'}
                                                </span>
                                            </div>
                                            <ChevronDown className="h-4 w-4 opacity-50" />
                                        </button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto overflow-hidden p-0 z-[10001]" align="start">
                                        <Calendar mode="single" selected={currentDate} captionLayout="dropdown"
                                            startMonth={new Date(startYear, 0)} endMonth={new Date(endYear, 11)}
                                            onSelect={(date) => {
                                                if (date) handleValueChange(dateToStr(date));
                                                else handleValueChange('');
                                                setCalendarOpen(false);
                                            }} />
                                    </PopoverContent>
                                </Popover>
                            );
                        })()
                    ) : isAnyMultiOperator ? (
                        // Tag Input for text/number types (equals_any / not_equals_any)
                        <div className="relative">
                            <div className="flex flex-wrap gap-2 p-2 bg-card border border-slate-200 rounded-xl min-h-[44px] focus-within:border-slate-300 focus-within:ring-0 hover:border-slate-300 transition-colors">
                                {Array.isArray(config.value) && config.value.map((val: string, idx: number) => (
                                    <span key={idx} className="flex items-center gap-1 bg-slate-100 px-2 py-1 rounded-md text-xs font-medium border border-slate-200">
                                        {val}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const newValue = config.value.filter((_: string, i: number) => i !== idx);
                                                handleValueChange(newValue);
                                            }}
                                            className="hover:text-status-red"
                                        >
                                            <span className="sr-only">Remove</span>
                                            &times;
                                        </button>
                                    </span>
                                ))}
                                <input
                                    type="text"
                                    placeholder={Array.isArray(config.value) && config.value.length > 0 ? "Add another..." : "Type value & press Enter..."}
                                    className="flex-1 min-w-[120px] text-sm bg-transparent outline-none border-none p-0 h-6 my-auto"
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            const val = e.currentTarget.value.trim();
                                            if (val) {
                                                const current = Array.isArray(config.value) ? config.value : [];
                                                if (!current.includes(val)) {
                                                    handleValueChange([...current, val]);
                                                }
                                                e.currentTarget.value = '';
                                            }
                                        } else if (e.key === 'Backspace' && e.currentTarget.value === '' && Array.isArray(config.value) && config.value.length > 0) {
                                            // Identify last item to remove (optional: remove last item on backspace)
                                        }
                                    }}
                                />
                            </div>
                            <p className="text-[10px] text-slate-400 px-1">Press Enter to add multiple values</p>
                        </div>
                    ) : (
                        // Text input for text/number types (equals)
                        <div className="relative">
                            <input
                                type="text"
                                value={config.value || ''}
                                onChange={(e) => handleValueChange(e.target.value)}
                                placeholder="Enter value..."
                                className={cn(
                                    "w-full h-11 px-3 py-2 pl-9 text-sm",
                                    "bg-card border border-slate-200 rounded-xl",
                                    "focus:outline-none focus:border-slate-300 focus:ring-0",
                                    "hover:border-slate-300 transition-colors placeholder:text-slate-400"
                                )}
                            />
                            <Hash className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        </div>
                    )}
                </div>
            )}

            {/* Plain English Description - Updated style */}
            {config?.columnId && (
                <div className="flex items-center gap-3 px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl mt-4">
                    <div className="flex items-center justify-center w-8 h-8 rounded-full bg-card border border-slate-200 shadow-sm flex-shrink-0">
                        <ArrowRight className="w-4 h-4 text-primary" />
                    </div>
                    <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-0.5">Summary</p>
                        <p className="text-sm font-medium text-slate-900 break-words">
                            {(() => {
                                if (!config?.columnId || !selectedColumn) return "Configure trigger...";
                                const columnLabel = selectedColumn.displayName || selectedColumn.columnName;

                                switch (config.operator) {
                                    case 'equals':
                                        if (!config.value) return `When "${columnLabel}" changes to...`;
                                        const valueLabel = valueOptions?.find(o => o.id === config.value)?.label || config.value;
                                        return `When "${columnLabel}" becomes "${valueLabel}"`;
                                    case 'not_equals':
                                        if (!config.value) return `When "${columnLabel}" is not...`;
                                        const notValueLabel = valueOptions?.find(o => o.id === config.value)?.label || config.value;
                                        return `When "${columnLabel}" is not "${notValueLabel}"`;
                                    case 'equals_any':
                                        if (!config.value || !Array.isArray(config.value) || config.value.length === 0) return `When "${columnLabel}" matches any selected value...`;
                                        return `When "${columnLabel}" matches any of ${config.value.length} values`;
                                    case 'not_equals_any':
                                        if (!config.value || !Array.isArray(config.value) || config.value.length === 0) return `When "${columnLabel}" doesn't match any selected value...`;
                                        return `When "${columnLabel}" doesn't match any of ${config.value.length} values`;
                                    case 'mathematical': {
                                        const ct = config.comparisonType || 'greater_than';
                                        const colType = selectedColumn?.dataType?.toLowerCase();
                                        const isDateCol = colType === 'date' || colType === 'created_at' || colType === 'updated_at';
                                        const ctLabel = getComparisonLabel(ct, isDateCol)?.toLowerCase() || ct;
                                        if (!config.value && config.value !== 0) return `When "${columnLabel}" is ${ctLabel}...`;
                                        return `When "${columnLabel}" is ${ctLabel} ${config.value}`;
                                    }
                                    case 'any_change':
                                        return `When "${columnLabel}" changes to anything`;
                                    default:
                                        return `When "${columnLabel}" is updated`;
                                }
                            })()}
                        </p>
                    </div>
                </div>
            )}
        </div>
    );
}
