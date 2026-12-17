'use client';

import { FileText, Bell, Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CustomDropdown, CustomDropdownContent, CustomDropdownItem } from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/Label';

export type ActionType = 'form' | 'notification';

interface ActionTypeOption {
    id: ActionType;
    name: string;
    description: string;
    icon: React.ElementType;
    iconBgColor: string;
    available: boolean;
    comingSoon?: boolean;
}

const actionTypes: ActionTypeOption[] = [
    {
        id: 'form',
        name: 'Form Action',
        description: 'Users fill a form with data from the source sheet',
        icon: FileText,
        iconBgColor: 'bg-blue-500',
        available: true,
    },
    {
        id: 'notification',
        name: 'Notification',
        description: 'Send a notification to users when triggered',
        icon: Bell,
        iconBgColor: 'bg-amber-500',
        available: true,
        comingSoon: false,
    },
];

interface ActionTypeSelectorProps {
    value: ActionType;
    onChange: (value: ActionType) => void;
    className?: string;
}

export function ActionTypeSelector({ value, onChange, className }: ActionTypeSelectorProps) {
    const selectedActionType = actionTypes.find(type => type.id === value) || actionTypes[0];
    const Icon = selectedActionType.icon;

    return (
        <div className={cn('space-y-2 w-full', className)}>
            <div className="flex items-center gap-2">
                <div className="flex items-center justify-center w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-semibold">
                    2
                </div>
                <Label className="popup-label !mb-0 text-sm font-semibold">Select Action Type</Label>
            </div>

            <CustomDropdown
                trigger={
                    <button
                        type="button"
                        className={cn(
                            'flex h-12 w-full items-center justify-between rounded-xl border border-red-100 bg-red-50/30 px-3 py-2 text-left text-xs sm:h-16 sm:rounded-2xl sm:px-4 sm:py-3 sm:text-sm',
                            'focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/10',
                            'hover:border-red-200 hover:bg-red-50/50 transition-all duration-300 shadow-sm'
                        )}
                    >
                        <div className="flex truncate items-center gap-3 sm:gap-4">
                            <div className={cn('flex h-8 w-8 items-center justify-center rounded-lg text-white shadow-md sm:h-10 sm:w-10 sm:rounded-xl', selectedActionType.iconBgColor)}>
                                <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                            </div>
                            <div className="flex flex-col truncate">
                                <span className="mb-0.5 text-sm font-bold leading-tight text-slate-900 sm:text-[15px]">{selectedActionType.name}</span>
                                <span className="truncate text-[10px] font-medium leading-tight text-slate-500 sm:text-xs">{selectedActionType.description}</span>
                            </div>
                        </div>
                        <ChevronDown className="h-4 w-4 text-primary opacity-60 sm:h-5 sm:w-5" />
                    </button>
                }
                matchWidth={true}
                className="w-full"
            >
                <CustomDropdownContent className="p-1 w-full">
                    {actionTypes.map((type) => {
                        const TypeIcon = type.icon;
                        const isSelected = value === type.id;

                        return (
                            <CustomDropdownItem
                                key={type.id}
                                onClick={() => type.available && onChange(type.id)}
                                className={cn('flex items-center gap-3 py-3', !type.available && 'opacity-50 cursor-not-allowed')}
                            >
                                <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center text-white flex-shrink-0 shadow-sm', type.iconBgColor)}>
                                    <TypeIcon className="w-4 h-4" />
                                </div>
                                <div className="flex flex-col flex-1 min-w-0">
                                    <span className={cn('font-medium', isSelected ? 'text-primary' : 'text-slate-900')}>
                                        {type.name}
                                    </span>
                                    <span className="text-[10px] text-slate-500">
                                        {type.description}
                                    </span>
                                </div>
                                {type.comingSoon && !isSelected && (
                                    <div className="px-2 py-0.5 bg-amber-100 text-status-amber text-[10px] font-semibold rounded-full">
                                        SOON
                                    </div>
                                )}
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
