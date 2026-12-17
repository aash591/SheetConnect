import { ModalField, ModalLabel } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { forwardRef, useState, useImperativeHandle } from 'react';

export interface TextValidationOptions {
    minLetters?: number;
    maxLetters?: number;
    minWords?: number;
    maxWords?: number;
}

export const getTextValidationRules = (options?: TextValidationOptions): string[] => {
    if (!options) return [];

    const rules: string[] = [];

    if (options.minLetters !== undefined || options.maxLetters !== undefined) {
        if (options.minLetters && options.maxLetters) {
            rules.push(`${options.minLetters}-${options.maxLetters} characters`);
        } else if (options.minLetters) {
            rules.push(`At least ${options.minLetters} characters`);
        } else if (options.maxLetters) {
            rules.push(`Up to ${options.maxLetters} characters`);
        }
    }

    if (options.minWords !== undefined || options.maxWords !== undefined) {
        if (options.minWords && options.maxWords) {
            rules.push(`${options.minWords}-${options.maxWords} words`);
        } else if (options.minWords) {
            rules.push(`At least ${options.minWords} words`);
        } else if (options.maxWords) {
            rules.push(`Up to ${options.maxWords} words`);
        }
    }

    return rules;
};

// Stable default so an omitted initialConfig does not look like a new config on every render
const EMPTY_CONFIG: Record<string, any> = {};

interface TextConfigProps {
    initialConfig?: Record<string, any>;
}

export const TextConfig = forwardRef<{ getConfig: () => any }, TextConfigProps>(({ initialConfig = EMPTY_CONFIG }, ref) => {
    // Handle both nested format (textValidation: {...}) and flattened format (minLetters, maxLetters, etc. at top level)
    const getInitialOptions = (): TextValidationOptions => {
        if (initialConfig.textValidation) {
            // Nested format
            return initialConfig.textValidation;
        }
        // Flattened format - check for direct properties
        return {
            minLetters: initialConfig.minLetters,
            maxLetters: initialConfig.maxLetters,
            minWords: initialConfig.minWords,
            maxWords: initialConfig.maxWords,
        };
    };

    const [options, setOptions] = useState<TextValidationOptions>(getInitialOptions);
    const [appliedConfig, setAppliedConfig] = useState(initialConfig);

    // Update options when initialConfig changes (e.g., when switching columns in edit mode).
    // Done during render rather than in an effect so the reset lands in the same pass.
    if (appliedConfig !== initialConfig) {
        setAppliedConfig(initialConfig);
        setOptions(getInitialOptions());
    }

    useImperativeHandle(ref, () => ({
        getConfig: () => ({ textValidation: options })
    }));

    const updateOption = <K extends keyof TextValidationOptions>(key: K, value: TextValidationOptions[K]) => {
        setOptions(prev => ({ ...prev, [key]: value }));
    };

    return (
        <div className="space-y-6">
            {/* Character limits */}
            <ModalField>
                <ModalLabel>Character Limits</ModalLabel>
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="text-xs text-gray-500 mb-1 block">Min Characters</label>
                        <Input
                            type="number"
                            min={0}
                            placeholder="No minimum"
                            value={options.minLetters ?? ''}
                            onChange={(e) => updateOption('minLetters', e.target.value ? Number(e.target.value) : undefined)}
                            className="premium-input"
                        />
                    </div>
                    <div>
                        <label className="text-xs text-gray-500 mb-1 block">Max Characters</label>
                        <Input
                            type="number"
                            min={0}
                            placeholder="No maximum"
                            value={options.maxLetters ?? ''}
                            onChange={(e) => updateOption('maxLetters', e.target.value ? Number(e.target.value) : undefined)}
                            className="premium-input"
                        />
                    </div>
                </div>
            </ModalField>

            {/* Word limits */}
            <ModalField>
                <ModalLabel>Word Limits</ModalLabel>
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="text-xs text-gray-500 mb-1 block">Min Words</label>
                        <Input
                            type="number"
                            min={0}
                            placeholder="No minimum"
                            value={options.minWords ?? ''}
                            onChange={(e) => updateOption('minWords', e.target.value ? Number(e.target.value) : undefined)}
                            className="premium-input"
                        />
                    </div>
                    <div>
                        <label className="text-xs text-gray-500 mb-1 block">Max Words</label>
                        <Input
                            type="number"
                            min={0}
                            placeholder="No maximum"
                            value={options.maxWords ?? ''}
                            onChange={(e) => updateOption('maxWords', e.target.value ? Number(e.target.value) : undefined)}
                            className="premium-input"
                        />
                    </div>
                </div>
            </ModalField>
        </div>
    );
});

TextConfig.displayName = 'TextConfig';
