import { forwardRef, useImperativeHandle, useState } from 'react';
import { ModalField, ModalLabel } from '@/components/ui/Modal';
import { X, Plus, ChevronDown } from 'lucide-react';
import {
    CustomDropdown,
    CustomDropdownContent,
    CustomDropdownItem,
} from "@/components/ui/dropdown-menu";
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/Input';
import { Checkbox } from '@/components/ui/Checkbox';
import { DEFAULT_IMAGE_COMPRESSION_QUALITY } from '@/lib/client/image-compression';
import { IMAGE_EXTENSIONS, areImageOnlyExtensions } from '@/lib/shared/attachment-image';

const FILE_PRESETS: Record<string, { label: string, extensions: string[] }> = {
    'any': { label: 'Any File Type', extensions: [] },
    'image': { label: 'Images', extensions: [...IMAGE_EXTENSIONS] },
    'document': { label: 'Documents', extensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'rtf', 'odt'] },
    'video': { label: 'Videos', extensions: ['mp4', 'webm', 'ogg', 'mov', 'avi', 'mkv', 'flv', 'wmv', 'm4v', '3gp'] },
    'audio': { label: 'Audio', extensions: ['mp3', 'wav', 'aac', 'flac', 'm4a', 'wma'] },
    'custom': { label: 'Custom', extensions: [] }
};

const DEFAULT_IMAGE_COMPRESSION_QUALITY_PERCENT = Math.round(DEFAULT_IMAGE_COMPRESSION_QUALITY * 100);

export interface AttachmentConfigProps {
    initialConfig?: {
        allowedFileTypes?: string[]; // Legacy compatibility (if needed)
        allowedExtensions?: string[];
        maxFileSize?: number; // In MB
        enableImageCompression?: boolean;
        compressionQuality?: number;
    };
}

export const AttachmentConfig = forwardRef<{ getConfig: () => any }, AttachmentConfigProps>(({ initialConfig }, ref) => {
    // Helper to determine initial category
    const getInitialState = () => {
        let initExtensions: string[] = [];
        let initCategory = 'any';
        let initMaxFileSize = '';
        let initEnableImageCompression = false;
        let initCompressionQuality = DEFAULT_IMAGE_COMPRESSION_QUALITY_PERCENT;

        if (initialConfig?.allowedExtensions && initialConfig.allowedExtensions.length > 0) {
            initExtensions = initialConfig.allowedExtensions;
            const match = Object.entries(FILE_PRESETS).find(([key, preset]) => {
                if (key === 'any' || key === 'custom') return false;
                if (preset.extensions.length !== initExtensions.length) return false;
                return preset.extensions.every(ext => initExtensions.includes(ext));
            });
            initCategory = match ? match[0] : 'custom';
        } else if (initialConfig?.allowedFileTypes && initialConfig.allowedFileTypes.length > 0) {
            // Legacy mapping
            if (initialConfig.allowedFileTypes.includes('any')) {
                initCategory = 'any';
                initExtensions = [];
            } else {
                const mappedExts = new Set<string>();
                initialConfig.allowedFileTypes.forEach(type => {
                    const preset = FILE_PRESETS[type];
                    if (preset) {
                        preset.extensions.forEach(e => mappedExts.add(e));
                    } else if (type === 'pdf') mappedExts.add('pdf');
                    else if (type === 'word') ['doc', 'docx'].forEach(e => mappedExts.add(e));
                    else if (type === 'excel') ['xls', 'xlsx'].forEach(e => mappedExts.add(e));
                });
                initExtensions = Array.from(mappedExts);
                initCategory = 'custom';
            }
        } else {
            // Default to 'any'
            initCategory = 'any';
            initExtensions = [];
        }

        if (initialConfig?.maxFileSize) {
            initMaxFileSize = String(initialConfig.maxFileSize);
        }

        if (typeof initialConfig?.enableImageCompression === 'boolean') {
            initEnableImageCompression = initialConfig.enableImageCompression;
        }

        if (typeof initialConfig?.compressionQuality === 'number' && Number.isFinite(initialConfig.compressionQuality)) {
            initCompressionQuality = Math.round(initialConfig.compressionQuality * 100);
        }

        return {
            initCategory,
            initExtensions,
            initMaxFileSize,
            initEnableImageCompression,
            initCompressionQuality,
        };
    };

    const {
        initCategory,
        initExtensions,
        initMaxFileSize,
        initEnableImageCompression,
        initCompressionQuality,
    } = getInitialState();

    const [category, setCategory] = useState<string>(initCategory);
    const [extensions, setExtensions] = useState<string[]>(initExtensions);
    const [maxFileSize, setMaxFileSize] = useState<string>(initMaxFileSize);
    const [isAdding, setIsAdding] = useState(false);
    const [newExt, setNewExt] = useState('');
    const [enableImageCompression, setEnableImageCompression] = useState(initEnableImageCompression);
    const [compressionQuality, setCompressionQuality] = useState(initCompressionQuality);
    const showsImageUploadCompression = category === 'image' || areImageOnlyExtensions(extensions);

    useImperativeHandle(ref, () => ({
        getConfig: () => ({
            // If category is 'any', allowedExtensions is empty, which can imply 'any' in backend logic
            // providing we stick to that convention.
            allowedExtensions: category === 'any' ? [] : extensions,
            maxFileSize: maxFileSize ? parseFloat(maxFileSize) : null,
            enableImageCompression: showsImageUploadCompression ? enableImageCompression : false,
            compressionQuality: showsImageUploadCompression && enableImageCompression
                ? Math.max(0.4, Math.min(1, compressionQuality / 100))
                : null
        })
    }));

    // Helper to check if all extensions are part of a specific preset
    const areExtensionsInPreset = (exts: string[], presetKey: string): boolean => {
        const preset = FILE_PRESETS[presetKey];
        if (!preset || presetKey === 'any' || presetKey === 'custom') return false;
        return exts.length > 0 && exts.every(ext => preset.extensions.includes(ext));
    };

    // Helper to find which preset category matches the extensions (if any)
    const findMatchingCategory = (exts: string[]): string | null => {
        for (const [key] of Object.entries(FILE_PRESETS)) {
            if (key === 'any' || key === 'custom') continue;
            if (areExtensionsInPreset(exts, key)) {
                return key;
            }
        }
        return null;
    };

    const handleCategoryChange = (value: string) => {
        setCategory(value);
        if (value !== 'custom') {
            setExtensions([...FILE_PRESETS[value].extensions]);
        } else if (value === 'custom' && extensions.length === 0) {
            setExtensions([]);
        }
    };

    const removeExtension = (extToRemove: string) => {
        const newExts = extensions.filter(e => e !== extToRemove);
        setExtensions(newExts);

        // If removing from a preset category, check if remaining extensions still belong to that category
        if (category !== 'custom' && category !== 'any') {
            if (areExtensionsInPreset(newExts, category)) {
                // Still matches the current category, keep it
                setCategory(category);
            } else if (newExts.length === 0) {
                // No extensions left, change to 'any'
                setCategory('any');
            } else {
                // Check if it matches another preset
                const matchingCategory = findMatchingCategory(newExts);
                setCategory(matchingCategory || 'custom');
            }
        } else {
            // Already custom or any, determine new category
            if (newExts.length === 0) {
                setCategory('any');
            } else {
                const matchingCategory = findMatchingCategory(newExts);
                setCategory(matchingCategory || 'custom');
            }
        }
    };

    const addExtension = () => {
        if (!newExt.trim()) {
            setIsAdding(false);
            return;
        }
        // Sanitize: remove leading dots, spaces, lowercase
        const cleanExt = newExt.trim().toLowerCase().replace(/^\./, '');
        if (cleanExt && !extensions.includes(cleanExt)) {
            const newExts = [...extensions, cleanExt];
            setExtensions(newExts);

            // Check if the new extension is part of the current category's preset
            if (category !== 'custom' && category !== 'any') {
                const currentPreset = FILE_PRESETS[category];
                if (currentPreset && currentPreset.extensions.includes(cleanExt)) {
                    // New extension is part of current category, keep the category
                    setCategory(category);
                } else {
                    // New extension is not in current preset, check if it's in any preset
                    const isInAnyPreset = Object.entries(FILE_PRESETS).some(([key, preset]) => {
                        if (key === 'any' || key === 'custom') return false;
                        return preset.extensions.includes(cleanExt);
                    });

                    if (isInAnyPreset) {
                        // Extension is in a preset but not current one, check if all extensions match a preset
                        const matchingCategory = findMatchingCategory(newExts);
                        setCategory(matchingCategory || 'custom');
                    } else {
                        // Custom extension, change to custom
                        setCategory('custom');
                    }
                }
            } else {
                // Currently custom or any, check if all extensions now match a preset
                const matchingCategory = findMatchingCategory(newExts);
                setCategory(matchingCategory || 'custom');
            }
        }
        setNewExt('');
        setIsAdding(false);
    };

    return (
        <div className="space-y-4">
            <ModalField>
                <ModalLabel>Allowed File Types</ModalLabel>
                <CustomDropdown
                    trigger={
                        <button
                            type="button"
                            className="flex h-10 w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-left hover:bg-slate-100 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/20 active:scale-[0.99]"
                        >
                            <span className="block truncate">{FILE_PRESETS[category]?.label || 'Select allowed files'}</span>
                            <ChevronDown className="h-4 w-4 opacity-50" />
                        </button>
                    }
                    matchWidth={true}
                    className="w-full"
                >
                    <CustomDropdownContent className="w-full p-1 bg-card border border-slate-100 shadow-xl rounded-xl">
                        {Object.entries(FILE_PRESETS).map(([key, preset]) => (
                            <CustomDropdownItem
                                key={key}
                                onClick={() => handleCategoryChange(key)}
                                className={cn(
                                    "rounded-lg px-3 py-2 text-sm",
                                    category === key ? "bg-slate-50 text-slate-900 font-medium" : "text-slate-600"
                                )}
                            >
                                {preset.label}
                            </CustomDropdownItem>
                        ))}
                    </CustomDropdownContent>
                </CustomDropdown>

                {category !== 'any' && (
                    <div className="mt-3">
                        <div className="text-xs font-semibold text-slate-500 mb-2 uppercase tracking-wide">Extensions</div>
                        <div className="flex flex-wrap gap-2">
                            {extensions.map(ext => (
                                <div key={ext} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-medium text-slate-700 animate-in fade-in zoom-in duration-200">
                                    <span>.{ext}</span>
                                    <button
                                        type="button"
                                        onClick={() => removeExtension(ext)}
                                        className="text-slate-400 hover:text-status-red transition-colors focus:outline-none"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            ))}

                            {isAdding ? (
                                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-blue-300 bg-blue-50 text-xs font-medium text-status-blue w-[110px] h-[26px]">
                                    <span className="text-blue-400">.</span>
                                    <input
                                        value={newExt}
                                        onChange={(e) => setNewExt(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                addExtension();
                                            } else if (e.key === 'Escape') {
                                                setIsAdding(false);
                                                setNewExt('');
                                            }
                                        }}
                                        onBlur={addExtension}
                                        autoFocus
                                        className="bg-transparent border-none outline-none p-0 w-full text-xs placeholder:text-blue-300 text-status-blue leading-none h-auto"
                                        placeholder="type..."
                                    />
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => setIsAdding(true)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-dashed border-slate-300 text-xs font-medium text-slate-500 hover:text-status-blue hover:border-blue-300 hover:bg-blue-50 transition-all"
                                >
                                    <Plus className="w-3.5 h-3.5" />
                                    Add extension
                                </button>
                            )}
                        </div>
                        <p className="text-[10px] text-slate-400 mt-2">
                            Only files with these extensions will be uploaded. The list updates to &quot;Custom&quot; if you manually change extensions.
                        </p>
                    </div>
                )}
                {category === 'any' && (
                    <p className="text-[10px] text-slate-500 mt-2 italic">
                        Users can upload any file type.
                    </p>
                )}

                {showsImageUploadCompression && (
                    <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/70 p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-status-emerald">
                            Image Uploads
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-status-emerald/90">
                            Enable client-side image compression for this field. HEIC images are converted in the browser before upload.
                        </p>

                        <div className="mt-3 rounded-lg border border-emerald-200/80 bg-card/70 p-3">
                            <label className="flex items-start gap-3 text-sm text-slate-700">
                                <Checkbox
                                    checked={enableImageCompression}
                                    onChange={(event) => setEnableImageCompression(event.target.checked)}
                                    className="mt-0.5"
                                />
                                <span className="min-w-0">
                                    <span className="font-medium">Compress images before upload</span>
                                    <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                                        When enabled, image uploads are compressed on the client before they are sent to storage.
                                    </span>
                                </span>
                            </label>

                            {enableImageCompression && (
                                <div className="mt-4 space-y-2">
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="text-xs font-medium text-slate-600">Compression ratio</span>
                                        <span className="text-xs font-semibold text-status-emerald">{compressionQuality}%</span>
                                    </div>
                                    <Input
                                        type="range"
                                        min="40"
                                        max="100"
                                        step="1"
                                        value={compressionQuality}
                                        onChange={(event) => setCompressionQuality(Number(event.target.value))}
                                        className="h-auto cursor-pointer border-none bg-transparent px-0 py-0 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
                                    />
                                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                                        <span>Smaller file</span>
                                        <span>Higher quality</span>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </ModalField>

            <ModalField>
                <ModalLabel>Max File Size (MB)</ModalLabel>
                <div className="relative">
                    <Input
                        type="number"
                        min="0"
                        step="1"
                        value={maxFileSize}
                        onChange={(e) => setMaxFileSize(e.target.value)}
                        placeholder="e.g. 10"
                        className="pr-12"
                    />
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 pointer-events-none">
                        MB
                    </div>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                    Maximum size per file. Leave empty for no limit (server limits may apply).
                </p>
            </ModalField>
        </div>
    );
});

AttachmentConfig.displayName = 'AttachmentConfig';
