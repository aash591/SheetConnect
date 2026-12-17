import { forwardRef, useState, useImperativeHandle } from 'react';
import { Input } from '@/components/ui/Input';
import { ModalField, ModalLabel } from '@/components/ui/Modal';
import { Globe, Lock, ShieldAlert, Plus, X } from 'lucide-react';
import { Checkbox } from '@/components/ui/Checkbox';

export interface UrlValidationOptions {
    allowedDomains?: string[];
    excludedDomains?: string[];
    requireHttps?: boolean;
}

// Stable default so an omitted initialConfig does not look like a new config on every render
const EMPTY_CONFIG: Record<string, any> = {};

interface UrlConfigProps {
    initialConfig?: Record<string, any>;
}

export const UrlConfig = forwardRef<{ getConfig: () => any }, UrlConfigProps>(({
    initialConfig = EMPTY_CONFIG
}, ref) => {
    // Handle both nested format (urlValidation: {...}) and flattened format (allowedDomains, excludedDomains, requireHttps at top level)
    const getInitialOptions = (): UrlValidationOptions => {
        if (initialConfig.urlValidation) {
            // Nested format
            return initialConfig.urlValidation;
        }
        // Flattened format - check for direct properties
        return {
            allowedDomains: initialConfig.allowedDomains,
            excludedDomains: initialConfig.excludedDomains,
            requireHttps: initialConfig.requireHttps,
        };
    };

    // Internal state management
    const [options, setOptions] = useState<UrlValidationOptions>(getInitialOptions);
    const [appliedConfig, setAppliedConfig] = useState(initialConfig);

    // Update options when initialConfig changes (e.g., when switching columns in edit mode).
    // Done during render rather than in an effect so the reset lands in the same pass.
    if (appliedConfig !== initialConfig) {
        setAppliedConfig(initialConfig);
        setOptions(getInitialOptions());
    }

    // Input state
    const [allowedInput, setAllowedInput] = useState('');
    const [excludedInput, setExcludedInput] = useState('');

    useImperativeHandle(ref, () => ({
        getConfig: () => ({ urlValidation: options })
    }));

    const updateOption = <K extends keyof UrlValidationOptions>(key: K, value: UrlValidationOptions[K]) => {
        setOptions(prev => ({
            ...prev,
            [key]: value,
        }));
    };

    const addDomain = (type: 'allowed' | 'excluded') => {
        const input = type === 'allowed' ? allowedInput : excludedInput;
        const setInput = type === 'allowed' ? setAllowedInput : setExcludedInput;
        const currentList = (type === 'allowed' ? options.allowedDomains : options.excludedDomains) || [];

        if (!input.trim()) return;

        // Split by comma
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
                <ModalLabel>URL Validation</ModalLabel>
                <div className="space-y-4">

                    {/* HTTPS Force */}
                    <div className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 bg-slate-50">
                        <Checkbox
                            id="requireHttps"
                            checked={!!options.requireHttps}
                            onChange={(e) => updateOption('requireHttps', e.target.checked)}
                        />
                        <label htmlFor="requireHttps" className="text-sm font-medium text-slate-700 cursor-pointer flex items-center gap-1.5 select-none">
                            <Lock className="w-3.5 h-3.5 text-status-green" />
                            Require HTTPS (Secure)
                        </label>
                    </div>

                    {/* Allowed Domains */}
                    <div className="space-y-2">
                        <label className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5 text-status-blue" />
                            Allowed Domains
                        </label>
                        <div className="flex gap-2">
                            <Input
                                placeholder="e.g. youtube.com, github.com"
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
                                    <span key={domain} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-50 text-status-blue text-xs font-medium border border-blue-100">
                                        {domain}
                                        <button
                                            type="button"
                                            onClick={() => removeDomain('allowed', domain)}
                                            className="hover:text-status-blue focus:outline-none"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    </span>
                                ))}
                            </div>
                        )}
                        <p className="text-[10px] text-slate-400">
                            Only allow URLs from these domains. Leave empty to allow all.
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
                                placeholder="e.g. facebook.com"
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
                            Block URLs containing these specific domains.
                        </p>
                    </div>

                </div>
            </ModalField>
        </div>
    );
});

UrlConfig.displayName = 'UrlConfig';
