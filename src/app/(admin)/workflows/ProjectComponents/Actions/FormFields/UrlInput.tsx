import { Input } from '@/components/ui/Input';
import { FormFieldProps } from './types';
import { cn } from '@/lib/utils';
import { UrlValidationOptions } from '@workflows/grid/ColumnActions/DataTypes/UrlConfig';
import { useState, useEffect } from 'react';

type ValidationMessage = { text: string; color: string };

export function UrlInput({ field, value, onChange }: FormFieldProps) {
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
            const validation = field.urlValidation;

            let url: URL | null = null;
            let isValidFormat = false;

            // 1. Basic Format Check
            try {
                // Prepend https:// if missing for parsing attempt, but we'll validate protocol separately
                const toParse = currentValue.match(/^https?:\/\//) ? currentValue : `https://${currentValue}`;
                url = new URL(toParse);

                // Simple dot check to ensure it looks like a domain at least
                if (url.hostname.includes('.')) {
                    isValidFormat = true;
                } else {
                    isValidFormat = false; // "localhost" might pass but usually we want "something.com"
                }

            } catch (e) {
                isValidFormat = false;
            }

            if (!isValidFormat) {
                // If it's completely invalid structure
                if (currentValue.length > 0) {
                    newMessages.push({
                        text: "Invalid URL format",
                        color: 'text-status-red'
                    });
                }
                setMessages(newMessages);
                return;
            }

            // 2. HTTPS Check (If url needs to start with https://)
            // We check the raw value for this requirement
            if (validation?.requireHttps) {
                if (!currentValue.toLowerCase().startsWith('https://')) {
                    newMessages.push({
                        text: "URL must start with https://",
                        color: 'text-status-red'
                    });
                }
            }

            // 3. Domain Checks
            if (url && validation) {
                const domain = url.hostname.toLowerCase();

                // Allowed Domains
                if (validation.allowedDomains && validation.allowedDomains.length > 0) {
                    const isAllowed = validation.allowedDomains.some(d => {
                        const cleanD = d.toLowerCase().trim();
                        // Enable exact match or subdomain
                        return domain === cleanD || domain.endsWith('.' + cleanD);
                    });

                    if (!isAllowed) {
                        newMessages.push({
                            text: `Warning: Domain must be one of: ${validation.allowedDomains.join(', ')}`,
                            color: 'text-status-amber'
                        });
                    }
                }

                // Blocked Domains
                if (validation.excludedDomains && validation.excludedDomains.length > 0) {
                    const isExcluded = validation.excludedDomains.some(d => {
                        const cleanD = d.toLowerCase().trim();
                        return domain === cleanD || domain.endsWith('.' + cleanD);
                    });

                    if (isExcluded) {
                        newMessages.push({
                            text: `Warning: URLs from '${domain}' are not allowed`,
                            color: 'text-status-amber'
                        });
                    }
                }
            }

            setMessages(newMessages);

        }, 500); // 500ms debounce

        return () => clearTimeout(timer);
    }, [currentValue, field.urlValidation, touched]);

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
        // Only green if valid format (try/catch passed in effect implies it was parsed)
        // We can re-check simple non-empty logic here for UI
        borderColorClass = "border-green-500 focus:border-green-500 focus:ring-green-100";
    }

    return (
        <div className="space-y-1.5">
            <Input
                aria-label={field.columnName}
                aria-required={field.required || undefined}
                type="url"
                placeholder="https://example.com"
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
