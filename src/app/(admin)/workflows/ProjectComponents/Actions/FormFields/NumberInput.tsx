import { Input } from '@/components/ui/Input';
import { FormFieldProps } from './types';

function formatWithCommas(rawValue: string): string {
    if (rawValue === '' || rawValue === '-' || rawValue === '.' || rawValue === '-.') {
        return rawValue;
    }

    const isNegative = rawValue.startsWith('-');
    const unsignedValue = isNegative ? rawValue.slice(1) : rawValue;
    const [integerPart, decimalPart] = unsignedValue.split('.');
    const formattedIntegerPart = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const formattedValue = decimalPart !== undefined
        ? `${formattedIntegerPart}.${decimalPart}`
        : formattedIntegerPart;

    return isNegative ? `-${formattedValue}` : formattedValue;
}

function parseConfiguredLimit(limit: unknown): number | undefined {
    if (limit === '' || limit === null || limit === undefined) {
        return undefined;
    }

    const parsed = typeof limit === 'number' ? limit : Number(limit);
    return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizeNumberLikeValue(value: unknown): string {
    if (value === null || value === undefined) {
        return '';
    }

    if (typeof value === 'number') {
        return Number.isFinite(value) ? String(value) : '';
    }

    return String(value).replace(/,/g, '').replace(/\s+/g, '');
}

export function NumberInput({ field, value, onChange }: FormFieldProps) {
    const rawValue = normalizeNumberLikeValue(value);
    const shouldShowCommas = field.showCommas === true;
    const minLimit = parseConfiguredLimit(field.min);
    const maxLimit = parseConfiguredLimit(field.max);
    const displayValue = shouldShowCommas
        ? formatWithCommas(rawValue)
        : rawValue;

    return (
        <div className="space-y-1">
            <Input
                aria-label={field.columnName}
                aria-required={field.required || undefined}
                type="text"
                inputMode="decimal"
                className="premium-input"
                value={displayValue}
                onChange={(e) => {
                    const val = e.target.value.replace(/,/g, '').replace(/\s+/g, '');
                    // Allow empty string, minus sign, or valid number format
                    if (val === '' || val === '-') {
                        onChange(val);
                        return;
                    }

                    // Regex to allow digits and one decimal point
                    if (!/^-?\d*\.?\d*$/.test(val)) return;

                    // Enforce Max strictly (Length/Count)
                    if (maxLimit !== undefined) {
                        if (val.length > maxLimit) return;
                    }

                    onChange(val);
                }}
            />
            <div className="mt-1.5">
                {(() => {
                    const len = rawValue.length;
                    const hasValue = rawValue !== '';

                    // Dynamic Validation Feedback
                    if (hasValue) {
                        if (minLimit !== undefined && len < minLimit) {
                            return <p className="text-xs text-status-amber font-medium">Must be at least {minLimit} digits</p>;
                        }
                        return null; // Valid
                    }

                    // Initial Help Text
                    if (minLimit !== undefined && maxLimit !== undefined && minLimit === maxLimit) {
                        return <p className="text-xs text-slate-500">Must be exactly {minLimit} digits</p>;
                    }
                    if (minLimit !== undefined && maxLimit !== undefined) {
                        return <p className="text-xs text-slate-500">Enter between {minLimit} and {maxLimit} digits</p>;
                    }
                    if (minLimit !== undefined) return <p className="text-xs text-slate-500">Min {minLimit} digits</p>;
                    if (maxLimit !== undefined) return <p className="text-xs text-slate-500">Max {maxLimit} digits</p>;
                    return null;
                })()}
            </div>
        </div>
    );
}
