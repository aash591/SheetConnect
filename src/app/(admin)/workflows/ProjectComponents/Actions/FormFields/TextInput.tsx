import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { FormFieldProps } from './types';
import { useCallback } from 'react';
import { cn } from '@/lib/utils';
import { TextValidationOptions } from '@workflows/grid/ColumnActions/DataTypes/TextConfig';

const countWords = (str: string) => {
    if (!str) return 0;
    return str.trim().split(/\s+/).filter(Boolean).length;
};

const getValidationFeedback = (value: string, validation?: TextValidationOptions) => {
    if (!validation) return [];

    const messages: { text: string; color: string }[] = [];
    const charCount = value.length;
    const wordCount = countWords(value);

    // Character validation feedback
    if (validation.minLetters && charCount < validation.minLetters) {
        messages.push({
            text: `Minimum ${validation.minLetters} characters required (${charCount}/${validation.minLetters})`,
            color: 'text-status-amber'
        });
    }
    if (validation.maxLetters && charCount >= validation.maxLetters) {
        messages.push({
            text: `Max ${validation.maxLetters} characters limit reached`,
            color: 'text-status-red'
        });
    }

    // Word validation feedback
    if (validation.minWords && wordCount < validation.minWords) {
        messages.push({
            text: `Minimum ${validation.minWords} words required (${wordCount}/${validation.minWords})`,
            color: 'text-status-amber'
        });
    }
    if (validation.maxWords && wordCount >= validation.maxWords) {
        messages.push({
            text: `Max ${validation.maxWords} words limit reached`,
            color: 'text-status-red'
        });
    }

    return messages;
};

export function TextInput({ field, value, onChange }: FormFieldProps) {
    const handleTextChange = useCallback((newValue: string) => {
        const validation = field.textValidation;
        if (!validation) {
            onChange(newValue);
            return;
        }

        // Check Max Characters (Blocking)
        if (validation.maxLetters && newValue.length > validation.maxLetters) {
            return;
        }

        // Check Max Words (Blocking)
        if (validation.maxWords) {
            const currentWords = countWords(newValue);
            if (currentWords > validation.maxWords) {
                return;
            }
        }

        onChange(newValue);
    }, [field.textValidation, onChange]);

    const validationMessages = getValidationFeedback(value || '', field.textValidation);

    const displayStyle = field.displayStyle || field.config?.displayStyle;
    const isTextarea = field.dataType === 'textarea' ||
        field.dataType === 'long_text' ||
        field.dataType === 'Long Text' ||
        displayStyle === 'textarea';

    return (
        <div className="space-y-1.5">
            {isTextarea ? (
                <Textarea
                    aria-label={field.columnName}
                    aria-required={field.required || undefined}
                    className="premium-input min-h-[80px]"
                    rows={3}
                    value={value || ''}
                    onChange={(e) => handleTextChange(e.target.value)}
                />
            ) : (
                <Input
                    aria-label={field.columnName}
                    aria-required={field.required || undefined}
                    className="premium-input"
                    value={value || ''}
                    onChange={(e) => handleTextChange(e.target.value)}
                />
            )}

            {validationMessages.length > 0 && (
                <div className="space-y-0.5">
                    {validationMessages.map((msg, i) => (
                        <p key={i} className={cn("text-[11px] font-medium transition-colors duration-200", msg.color)}>
                            {msg.text}
                        </p>
                    ))}
                </div>
            )}
        </div>
    );
}
