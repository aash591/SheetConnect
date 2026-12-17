import { Input } from '@/components/ui/Input';
import { FormFieldProps } from './types';
import { cn } from '@/lib/utils';
import { EmailValidationOptions } from '@workflows/grid/ColumnActions/DataTypes/EmailConfig';
import { useState, useEffect } from 'react';

// Basic email regex
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type ValidationMessage = { text: string; color: string };

export function EmailInput({ field, value, onChange }: FormFieldProps) {
    const [messages, setMessages] = useState<ValidationMessage[]>([]);
    const [touched, setTouched] = useState(false);

    const currentValue = value || '';

    useEffect(() => {
        const timer = setTimeout(() => {
            if (!currentValue && !touched) {
                setMessages([]);
                return;
            }

            const newMessages: ValidationMessage[] = [];
            const validation = field.emailValidation;

            // 1. Basic Format Check
            if (currentValue && !EMAIL_REGEX.test(currentValue)) {
                newMessages.push({
                    text: "Invalid email format",
                    color: 'text-status-red'
                });
                // If invalid format, stop here
                setMessages(newMessages);
                return;
            }

            if (!currentValue) {
                setMessages([]);
                return;
            }

            // 2. Domain Checks (only if format is valid)
            const domain = currentValue.split('@')[1]?.toLowerCase();

            if (domain && validation) {
                // Check Allowed Domains
                if (validation.allowedDomains && validation.allowedDomains.length > 0) {
                    const isAllowed = validation.allowedDomains.some(d => {
                        const cleanD = d.toLowerCase().trim();
                        return domain === cleanD || domain.endsWith('.' + cleanD);
                    });

                    if (!isAllowed) {
                        newMessages.push({
                            text: `Warning: Email domain must be one of: ${validation.allowedDomains.join(', ')}`,
                            color: 'text-status-amber'
                        });
                    }
                }

                // Check Excluded Domains
                if (validation.excludedDomains && validation.excludedDomains.length > 0) {
                    const isExcluded = validation.excludedDomains.some(d => {
                        const cleanD = d.toLowerCase().trim();
                        return domain === cleanD || domain.endsWith('.' + cleanD);
                    });

                    if (isExcluded) {
                        newMessages.push({
                            text: `Warning: Emails from '${domain}' are not allowed`,
                            color: 'text-status-amber'
                        });
                    }
                }
            }

            setMessages(newMessages);

        }, 500); // 500ms debounce

        return () => clearTimeout(timer);
    }, [currentValue, field.emailValidation, touched]);

    // Handle input change
    const handleChange = (newValue: string) => {
        setTouched(true);
        onChange(newValue);
    };

    // Determine Border Color based on current messages
    let borderColorClass = "";
    if (messages.some(m => m.color.includes('red'))) {
        borderColorClass = "border-red-300 focus:border-red-400 focus:ring-red-100";
    } else if (messages.some(m => m.color.includes('amber'))) {
        borderColorClass = "border-amber-400 focus:border-amber-500 focus:ring-amber-100";
    } else if (currentValue && messages.length === 0 && touched) {
        // Only show green if it's valid format
        if (EMAIL_REGEX.test(currentValue)) {
            borderColorClass = "border-green-500 focus:border-green-500 focus:ring-green-100";
        }
    }

    return (
        <div className="space-y-1.5">
            <Input
                aria-label={field.columnName}
                aria-required={field.required || undefined}
                type="email"
                placeholder="name@example.com"
                className={cn(
                    "premium-input transition-all duration-200",
                    borderColorClass
                )}
                value={currentValue}
                onChange={(e) => handleChange(e.target.value)}
                onBlur={() => setTouched(true)}
            />

            {messages.length > 0 && (
                <div className="space-y-1 animate-in fade-in slide-in-from-top-1 duration-200">
                    {messages.map((msg, i) => (
                        <p key={i} className={cn("text-[11px] font-medium flex items-center gap-1", msg.color)}>
                            {msg.text}
                        </p>
                    ))}
                </div>
            )}
        </div>
    );
}
