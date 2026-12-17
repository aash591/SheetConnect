import { forwardRef, useState, useImperativeHandle } from 'react';
import { Input } from '@/components/ui/Input';
import { ModalField, ModalLabel } from '@/components/ui/Modal';
import { ShieldCheck, ShieldAlert, Plus, X } from 'lucide-react';

export interface EmailValidationOptions {
    allowedDomains?: string[];
    excludedDomains?: string[];
}

// Stable default so an omitted initialConfig does not look like a new config on every render
const EMPTY_CONFIG: Record<string, any> = {};

interface EmailConfigProps {
    initialConfig?: Record<string, any>;
}

export const EmailConfig = forwardRef<{ getConfig: () => any }, EmailConfigProps>(({
    initialConfig = EMPTY_CONFIG
}, ref) => {
    // Handle both nested format (emailValidation: {...}) and flattened format (allowedDomains, excludedDomains at top level)
    const getInitialOptions = (): EmailValidationOptions => {
        if (initialConfig.emailValidation) {
            // Nested format
            return initialConfig.emailValidation;
        }
        // Flattened format - check for direct properties
        return {
            allowedDomains: initialConfig.allowedDomains,
            excludedDomains: initialConfig.excludedDomains,
        };
    };

    const [options, setOptions] = useState<EmailValidationOptions>(getInitialOptions);
    const [appliedConfig, setAppliedConfig] = useState(initialConfig);

    // Update options when initialConfig changes (e.g., when switching columns in edit mode).
    // Done during render rather than in an effect so the reset lands in the same pass.
    if (appliedConfig !== initialConfig) {
        setAppliedConfig(initialConfig);
        setOptions(getInitialOptions());
    }

    // Use separate state for text inputs to allow typing before adding
    const [allowedInput, setAllowedInput] = useState('');
    const [excludedInput, setExcludedInput] = useState('');

    useImperativeHandle(ref, () => ({
        getConfig: () => ({ emailValidation: options })
    }));

    const updateOption = (key: keyof EmailValidationOptions, domains: string[]) => {
        setOptions(prev => ({
            ...prev,
            [key]: domains.length > 0 ? domains : undefined
        }));
    };

    const addDomain = (type: 'allowed' | 'excluded') => {
        const input = type === 'allowed' ? allowedInput : excludedInput;
        const setInput = type === 'allowed' ? setAllowedInput : setExcludedInput;
        const currentList = (type === 'allowed' ? options.allowedDomains : options.excludedDomains) || [];

        if (!input.trim()) return;

        // Split by comma in case user pasted a list
        const newDomains = input.split(',')
            .map(d => d.trim().toLowerCase())
            .filter(d => d && !currentList.includes(d));

        if (newDomains.length > 0) {
            updateOption(
                type === 'allowed' ? 'allowedDomains' : 'excludedDomains',
                [...currentList, ...newDomains]
            );
            setInput('');
        }
    };

    const removeDomain = (type: 'allowed' | 'excluded', domainToRemove: string) => {
        const currentList = (type === 'allowed' ? options.allowedDomains : options.excludedDomains) || [];
        updateOption(
            type === 'allowed' ? 'allowedDomains' : 'excludedDomains',
            currentList.filter(d => d !== domainToRemove)
        );
    };

    const handleKeyDown = (e: React.KeyboardEvent, type: 'allowed' | 'excluded') => {
        if (e.key === 'Enter') {
            e.preventDefault();
            addDomain(type);
        }
    };

    return (
        <div className="space-y-6">
            <ModalField>
                <ModalLabel>Email Filtering</ModalLabel>
                <div className="space-y-5">

                    {/* Allowed Domains */}
                    <div className="space-y-2">
                        <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-status-green" />
                            Allowed Domains
                        </label>

                        <div className="flex gap-2">
                            <Input
                                placeholder="e.g. company.com"
                                value={allowedInput}
                                onChange={(e) => setAllowedInput(e.target.value)}
                                onKeyDown={(e) => handleKeyDown(e, 'allowed')}
                                className="premium-input"
                            />
                            <button
                                type="button"
                                onClick={() => addDomain('allowed')}
                                className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg transition-colors"
                            >
                                <Plus className="w-4 h-4" />
                            </button>
                        </div>

                        {/* Chips */}
                        {options.allowedDomains && options.allowedDomains.length > 0 && (
                            <div className="flex flex-wrap gap-2 mt-2">
                                {options.allowedDomains.map(domain => (
                                    <span key={domain} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-green-50 text-status-green text-xs font-medium border border-green-100">
                                        {domain}
                                        <button
                                            type="button"
                                            onClick={() => removeDomain('allowed', domain)}
                                            className="hover:text-status-green focus:outline-none"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    </span>
                                ))}
                            </div>
                        )}
                        <p className="text-[10px] text-slate-400">
                            Only allow emails from these domains. Leave empty to allow all.
                        </p>
                    </div>

                    {/* Excluded Domains */}
                    <div className="space-y-2">
                        <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                            <ShieldAlert className="w-3.5 h-3.5 text-status-red" />
                            Blocked Domains
                        </label>

                        <div className="flex gap-2">
                            <Input
                                placeholder="e.g. gmail.com"
                                value={excludedInput}
                                onChange={(e) => setExcludedInput(e.target.value)}
                                onKeyDown={(e) => handleKeyDown(e, 'excluded')}
                                className="premium-input"
                            />
                            <button
                                type="button"
                                onClick={() => addDomain('excluded')}
                                className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg transition-colors"
                            >
                                <Plus className="w-4 h-4" />
                            </button>
                        </div>

                        {/* Chips */}
                        {options.excludedDomains && options.excludedDomains.length > 0 && (
                            <div className="flex flex-wrap gap-2 mt-2">
                                {options.excludedDomains.map(domain => (
                                    <span key={domain} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-50 text-status-red text-xs font-medium border border-red-100">
                                        {domain}
                                        <button
                                            type="button"
                                            onClick={() => removeDomain('excluded', domain)}
                                            className="hover:text-status-red focus:outline-none"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    </span>
                                ))}
                            </div>
                        )}
                        <p className="text-[10px] text-slate-400">
                            Block emails from these specific public domains.
                        </p>
                    </div>

                </div>
            </ModalField>
        </div>
    );
});

EmailConfig.displayName = 'EmailConfig';
