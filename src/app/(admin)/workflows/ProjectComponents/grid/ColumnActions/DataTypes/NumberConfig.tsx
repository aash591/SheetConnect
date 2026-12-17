import { ModalField, ModalLabel } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Checkbox } from '@/components/ui/Checkbox';
import { forwardRef, useState, useImperativeHandle } from 'react';

interface NumberConfigProps {
    initialConfig?: Record<string, any>;
}

export const NumberConfig = forwardRef<{ getConfig: () => any }, NumberConfigProps>(({ initialConfig = {} }, ref) => {
    const [min, setMin] = useState<string>(initialConfig.min ?? '');
    const [max, setMax] = useState<string>(initialConfig.max ?? '');
    const [showCommas, setShowCommas] = useState<boolean>(
        typeof initialConfig.showCommas === 'boolean' ? initialConfig.showCommas : true
    );

    useImperativeHandle(ref, () => ({
        getConfig: () => ({ min, max, showCommas })
    }));

    return (
        <div className="space-y-6">
            <ModalField>
                <ModalLabel>Number Range</ModalLabel>
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label htmlFor="min" className="block text-xs font-medium text-gray-600 mb-1.5">
                            Minimum
                        </label>
                        <Input
                            id="min"
                            type="number"
                            step="any"
                            value={min}
                            onChange={(e) => setMin(e.target.value)}
                            placeholder="No limit"
                            className="premium-input"
                        />
                    </div>
                    <div>
                        <label htmlFor="max" className="block text-xs font-medium text-gray-600 mb-1.5">
                            Maximum
                        </label>
                        <Input
                            id="max"
                            type="number"
                            step="any"
                            value={max}
                            onChange={(e) => setMax(e.target.value)}
                            placeholder="No limit"
                            className="premium-input"
                        />
                    </div>
                </div>
                <p className="text-xs text-gray-500 mt-2">Set minimum and/or maximum values to constrain the number range</p>
                {min && max && parseFloat(min) > parseFloat(max) && (
                    <p className="text-xs text-status-red mt-1 font-medium">
                        Warning: Minimum value cannot be greater than maximum value
                    </p>
                )}
            </ModalField>

            <ModalField>
                <ModalLabel>Display Format</ModalLabel>
                <div className="flex items-center gap-2 mt-1">
                    <Checkbox
                        id="showCommas"
                        checked={showCommas}
                        onChange={(e) => setShowCommas(e.target.checked)}
                    />
                    <label
                        htmlFor="showCommas"
                        className="text-sm font-medium leading-none cursor-pointer text-slate-600 select-none"
                    >
                        Show comma separators (e.g. 12,345)
                    </label>
                </div>
            </ModalField>
        </div>
    );
});

NumberConfig.displayName = 'NumberConfig';
