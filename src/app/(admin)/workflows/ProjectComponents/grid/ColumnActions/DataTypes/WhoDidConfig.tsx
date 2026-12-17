import { ModalField, ModalLabel } from '@/components/ui/Modal';
import { RadioGroup, RadioGroupItem } from '@/components/ui/RadioGroup';
import { forwardRef, useState, useImperativeHandle } from 'react';
import { cn } from '@/lib/utils';

export type WhoDidType = 'created_by' | 'updated_by';

export const WHO_DID_TYPE_OPTIONS: { value: WhoDidType; label: string; description: string }[] = [
    { value: 'created_by', label: 'Created By', description: 'Track who created the entry' },
    { value: 'updated_by', label: 'Updated By', description: 'Track who last updated the entry' },
];

export const WHO_DID_DESC_CREATED = "Automatically records who created this entry.";
export const WHO_DID_DESC_UPDATED = "Automatically records who last updated this entry.";

interface WhoDidConfigProps {
    initialConfig?: Record<string, any>;
}

export const WhoDidConfig = forwardRef<{ getConfig: () => any }, WhoDidConfigProps>(({
    initialConfig = {}
}, ref) => {
    const [whoDidType, setWhoDidType] = useState<WhoDidType>(initialConfig.whoDidType || 'created_by');

    useImperativeHandle(ref, () => ({
        getConfig: () => ({ whoDidType })
    }));

    return (
        <div className="space-y-6">
            <ModalField>
                <ModalLabel>Track Type</ModalLabel>
                <RadioGroup
                    value={whoDidType}
                    onValueChange={(val) => setWhoDidType(val as WhoDidType)}
                    className="space-y-2"
                >
                    {WHO_DID_TYPE_OPTIONS.map((option) => (
                        <div
                            key={option.value}
                            onClick={() => setWhoDidType(option.value)}
                            className={cn(
                                "flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all duration-200 relative",
                                whoDidType === option.value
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
                <p className="text-xs text-gray-500 mt-2">Choose whether to track who created or who updated the entry</p>
            </ModalField>
        </div>
    );
});

WhoDidConfig.displayName = 'WhoDidConfig';
