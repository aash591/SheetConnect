'use client';

import { Plus, Edit, X, ChevronDown, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { HelpGuide, HelpSection, HelpTip } from '@/components/ui/HelpGuide';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/Label';

export type TriggerType = 'row_created' | 'field_changed' | 'none';

interface TriggerOption {
    id: TriggerType;
    name: string;
    subtitle: string;
    icon: React.ElementType;
}

const triggers: TriggerOption[] = [
    {
        id: 'row_created',
        name: 'When a new row is added',
        subtitle: 'Auto-start when data arrives',
        icon: Plus,
    },
    {
        id: 'field_changed',
        name: 'When a value changes',
        subtitle: 'React to status or field updates',
        icon: Edit,
    },
    {
        id: 'none',
        name: 'Manual only',
        subtitle: 'Staff clicks to start',
        icon: X,
    },
];

// Trigger-specific help content
const getTriggerHelp = (triggerType: TriggerType) => {
    switch (triggerType) {
        case 'row_created':
            return (
                <HelpGuide title="New Entry Trigger" description="Runs when a row is added">
                    <HelpSection title="How it works">
                        This workflow runs automatically when someone adds a new entry to the table.
                    </HelpSection>
                    <HelpSection title="Example">
                        • Field team adds a lead → Workflow assigns it to telecaller
                    </HelpSection>
                </HelpGuide>
            );

        case 'field_changed':
            return (
                <HelpGuide title="Value Changed Trigger" description="Runs when a column value changes">
                    <HelpSection title="How it works">
                        This workflow runs when a specific column changes to a specific value.
                    </HelpSection>
                    <HelpSection title="Example">
                        • Status changes to &quot;Approved&quot; → Assign to next team
                    </HelpSection>
                    <HelpTip>
                        Choose which column and value to watch below.
                    </HelpTip>
                </HelpGuide>
            );

        case 'none':
            return (
                <HelpGuide title="Manual Trigger" description="No automatic trigger">
                    <HelpSection title="How it works">
                        Staff must click a button to start this workflow. It won&apos;t run automatically.
                    </HelpSection>
                    <HelpSection title="Example">
                        • Button to add new lead manually
                    </HelpSection>
                </HelpGuide>
            );

        default:
            return null;
    }
};

interface TriggerSelectorProps {
    value: TriggerType;
    onChange: (value: TriggerType) => void;
    className?: string;
    /** Hidden for notifications, which only make sense on an event. */
    allowManual?: boolean;
}

export function TriggerSelector({
    value,
    onChange,
    className,
    allowManual = true
}: TriggerSelectorProps) {
    const selectedTrigger = triggers.find(t => t.id === value) || triggers[0];
    const Icon = selectedTrigger.icon;

    return (
        <div className={cn('space-y-2 w-full', className)}>
            <div className="flex items-center justify-between">
                <Label htmlFor="action-trigger" className="popup-label !mb-0 text-sm font-medium">When should this run?</Label>
                {getTriggerHelp(value)}
            </div>

            <CustomDropdown
                trigger={
                    <button
                        type="button"
                        id="action-trigger"
                        className="flex min-h-10 w-full items-center gap-2.5 rounded-md border border-input bg-background px-2.5 py-1.5 text-left hover:bg-muted/60"
                    >
                        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1 text-sm font-medium text-foreground">{selectedTrigger.name}</span>
                        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </button>
                }
                matchWidth={true}
                className="w-full"
            >
                <CustomDropdownContent className="p-1 w-full">
                    {triggers.filter(t => allowManual || t.id !== 'none').map((trigger) => {
                        const TIcon = trigger.icon;
                        const isSelected = value === trigger.id;

                        return (
                            <CustomDropdownItem
                                key={trigger.id}
                                onClick={() => onChange(trigger.id)}
                                className="flex items-center gap-2.5 py-2"
                            >
                                <TIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <div className="flex flex-col flex-1 min-w-0">
                                    <span className={cn("font-medium", isSelected ? "text-primary" : "text-foreground")}>
                                        {trigger.name}
                                    </span>
                                    <span className="text-xs text-muted-foreground">
                                        {trigger.subtitle}
                                    </span>
                                </div>
                                {isSelected && (
                                    <Check className="h-4 w-4 text-primary flex-shrink-0" />
                                )}
                            </CustomDropdownItem>
                        );
                    })}
                </CustomDropdownContent>
            </CustomDropdown>
        </div>
    );
}

export type { FieldChangedConfig } from './TriggerConfig';
