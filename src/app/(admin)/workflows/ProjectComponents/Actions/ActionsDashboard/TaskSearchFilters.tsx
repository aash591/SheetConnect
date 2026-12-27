'use client';

import { useState } from 'react';
import { ListFilter, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import type { TaskFilterAction, TaskSearchFilter } from '@/lib/utils/task-search-filters';

interface TaskSearchFiltersProps {
    actions: TaskFilterAction[];
    projectId?: string;
    value: TaskSearchFilter[];
    onChange: (filters: TaskSearchFilter[]) => void;
}

const selectClass = 'h-8 rounded-md border-border bg-card px-2.5 text-xs shadow-none';
const itemClass = 'rounded-md focus:bg-primary-soft focus:text-primary';

export function TaskSearchFilters({ actions, projectId, value, onChange }: TaskSearchFiltersProps) {
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState<TaskSearchFilter[]>([]);
    const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);
    const availableActions = actions.filter(({ id }) => !draft.some(({ actionId }) => actionId === id));
    const count = value.reduce((total, filter) => total + 1 + filter.fields.length, 0);

    function updateFields(actionId: string, fields: TaskSearchFilter['fields']) {
        setDraft((current) => current.map((filter) => filter.actionId === actionId ? { actionId, fields } : filter));
    }

    return (
        <Popover open={open} onOpenChange={(nextOpen) => {
            if (nextOpen) setDraft(value);
            setOpen(nextOpen);
        }}>
            <PopoverTrigger asChild>
                <Button type="button" size="sm" variant="ghost" className="h-7 gap-1.5 px-2">
                    <ListFilter className="size-4 text-primary" aria-hidden="true" />
                    Filters{count > 0 && <span className="rounded bg-primary-soft px-1 text-primary">{count}</span>}
                </Button>
            </PopoverTrigger>
            <PopoverContent ref={setPortalContainer} align="end" className="w-[min(24rem,calc(100vw-1.5rem))] p-3">
                <form className="flex flex-col gap-3" onSubmit={(event) => {
                    event.preventDefault();
                    onChange(draft);
                    setOpen(false);
                }}>
                    <Select value="" disabled={availableActions.length === 0}
                        onValueChange={(actionId) => setDraft([...draft, { actionId, fields: [] }])}>
                        <SelectTrigger aria-label="Add action" className={selectClass}>
                            <SelectValue placeholder={actions.length === 0 ? 'No actions available' : 'Add action'} />
                        </SelectTrigger>
                        <SelectContent portalContainer={portalContainer} className="rounded-lg">
                            {availableActions.map((action) => (
                                <SelectItem key={action.id} value={action.id} className={itemClass}>
                                    {action.name}{!projectId && action.projectName && ` · ${action.projectName}`}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {draft.length > 0 && (
                        <div className="max-h-[min(45dvh,20rem)] space-y-2 overflow-y-auto">
                            {draft.map(({ actionId, fields }) => {
                                const action = actions.find(({ id }) => id === actionId);
                                const availableFields = action?.fields.filter(({ id }) => !fields.some(({ columnId }) => columnId === id)) ?? [];
                                return (
                                    <fieldset key={actionId} className="space-y-2 rounded border border-border p-2" aria-label={action?.name || 'Unavailable action'}>
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-sm font-medium">{action?.name || 'Unavailable action'}</span>
                                            <Button type="button" variant="ghost" size="icon" className="size-7"
                                                aria-label={`Remove action ${action?.name || ''}`}
                                                onClick={() => setDraft(draft.filter((filter) => filter.actionId !== actionId))}>
                                                <X className="size-4" aria-hidden="true" />
                                            </Button>
                                        </div>
                                        {fields.map(({ columnId }) => {
                                            const label = action?.fields.find(({ id }) => id === columnId)?.label || 'Unavailable field';
                                            return (
                                                <div className="flex items-center justify-between gap-1 rounded bg-muted/50 px-2" key={columnId}>
                                                    <span className="min-w-0 text-sm">{label}</span>
                                                    <Button type="button" variant="ghost" size="icon" className="size-8"
                                                        aria-label={`Remove field ${label}`}
                                                        onClick={() => updateFields(actionId, fields.filter((field) => field.columnId !== columnId))}>
                                                        <X className="size-4" aria-hidden="true" />
                                                    </Button>
                                                </div>
                                            );
                                        })}
                                        {availableFields.length > 0 && (
                                            <Select value="" onValueChange={(columnId) => updateFields(actionId, [...fields, { columnId }])}>
                                                <SelectTrigger aria-label={`Add field for ${action?.name}`} className={selectClass}>
                                                    <SelectValue placeholder="Add field" />
                                                </SelectTrigger>
                                                <SelectContent portalContainer={portalContainer} className="rounded-lg">
                                                    {availableFields.map(({ id, label }) => (
                                                        <SelectItem key={id} value={id} className={itemClass}>{label}</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        )}
                                    </fieldset>
                                );
                            })}
                        </div>
                    )}
                    {draft.length > 0 && <p className="text-xs text-muted-foreground">The search bar searches the selected actions and fields.</p>}
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="ghost" size="sm" onClick={() => {
                            onChange([]);
                            setOpen(false);
                        }}>Clear filters</Button>
                        <Button type="submit" size="sm">Apply filters</Button>
                    </div>
                </form>
            </PopoverContent>
        </Popover>
    );
}
