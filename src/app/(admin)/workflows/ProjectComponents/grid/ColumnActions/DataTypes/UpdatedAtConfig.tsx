import { ModalField, ModalLabel } from '@/components/ui/Modal';
import { RadioGroup, RadioGroupItem } from '@/components/ui/RadioGroup';
import { forwardRef, useState, useImperativeHandle } from 'react';
import { cn } from '@/lib/utils';

export type UpdatedAtFormat = 'date-only' | 'date-with-time';

export const UPDATED_AT_FORMAT_OPTIONS: { value: UpdatedAtFormat; label: string; description: string }[] = [
    { value: 'date-only', label: 'Date Only', description: 'Show only the date (e.g., 15 Jan 2025)' },
    { value: 'date-with-time', label: 'Date with Time', description: 'Show date and time (e.g., 15 Jan 2025 10:30 AM)' },
];

export const UPDATED_AT_DESC_DATE_ONLY = "Automatically records the date when the entry is updated.";
export const UPDATED_AT_DESC_DATETIME = "Automatically records the date and time when the entry is updated.";
export const UPDATED_AT_FIELD_DESCRIPTION = UPDATED_AT_DESC_DATE_ONLY; // Default

interface UpdatedAtConfigProps {
    initialConfig?: Record<string, any>;
}

export const UpdatedAtConfig = forwardRef<{ getConfig: () => any }, UpdatedAtConfigProps>(({
    initialConfig = {}
}, ref) => {
    const [dateFormat, setDateFormat] = useState<UpdatedAtFormat>(initialConfig.updatedAtDateFormat || 'date-only');

    useImperativeHandle(ref, () => ({
        getConfig: () => ({ updatedAtDateFormat: dateFormat })
    }));

    return (
        <div className="space-y-6">
            <ModalField>
                <ModalLabel>Date Format</ModalLabel>
                <RadioGroup
                    value={dateFormat}
                    onValueChange={(val) => setDateFormat(val as UpdatedAtFormat)}
                    className="space-y-2"
                >
                    {UPDATED_AT_FORMAT_OPTIONS.map((option) => (
                        <div
                            key={option.value}
                            onClick={() => setDateFormat(option.value)}
                            className={cn(
                                "flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all duration-200 relative",
                                dateFormat === option.value
                                    ? 'border-primary bg-primary/5 shadow-[0_0_0_1px_rgba(var(--primary),1)] shadow-primary/20'
                                    : 'border-gray-200 hover:border-border hover:bg-slate-50'
                            )}
                        >
                            <RadioGroupItem value={option.value} className="mt-0.5" />
                            <div className="flex-1">
                                <div className="text-sm font-medium text-gray-900">
                                    {option.label}
                                </div>
                                <div className="text-xs text-gray-500 mt-0.5">
                                    {option.description}
                                </div>
                            </div>
                        </div>
                    ))}
                </RadioGroup>
                <p className="text-xs text-gray-500 mt-2">Choose how the update date should be displayed</p>
            </ModalField>
        </div>
    );
});

UpdatedAtConfig.displayName = 'UpdatedAtConfig';
