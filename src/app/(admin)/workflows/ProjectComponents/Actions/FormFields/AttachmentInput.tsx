import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { FormFieldProps } from './types';
import { cn, getProtectedFileUrl } from '@/lib/utils';
import { Upload, X, File as FileIcon, Image as ImageIcon, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { getSafeDisplayImageUrl } from '@/lib/shared/image-security';
import { ImageViewModal } from './ImageViewModal';
import {
    areImageOnlyExtensions,
    getAttachmentFileExtension,
    isCanvasOutputExtension,
    isCompressibleImageExtension,
    isImageExtension,
} from '@/lib/shared/attachment-image';
import {
    compressImageFile,
    DEFAULT_IMAGE_COMPRESSION_MAX_DIMENSION,
    DEFAULT_IMAGE_COMPRESSION_QUALITY,
    type ImageCompressionOutputExtension,
} from '@/lib/client/image-compression';

interface AttachmentConfig {
    allowedExtensions?: string[];
    maxFileSize?: number; // In MB
    enableImageCompression?: boolean;
    compressionQuality?: number;
}

// Type guard to check if value is a File object
const isFileObject = (value: any): value is File => {
    return value != null &&
        typeof value === 'object' &&
        typeof value.name === 'string' &&
        typeof value.size === 'number' &&
        typeof value.type === 'string' &&
        'lastModified' in value;
};

/**
 * Format bytes to human readable size
 */
const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 B';

    const units = ['B', 'KB', 'MB', 'GB'];
    const k = 1024;
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    const size = bytes / Math.pow(k, i);

    // Show 2 decimal places for MB and above, 1 for KB, none for bytes
    const decimals = i >= 2 ? 2 : i === 1 ? 1 : 0;
    return `${size.toFixed(decimals)} ${units[i]}`;
};

const EMPTY_ALLOWED_EXTENSIONS: string[] = [];

const resolveCompressionOutputExtension = (
    fileName: string,
    allowedExtensions: string[],
): ImageCompressionOutputExtension => {
    const sourceExtension = getAttachmentFileExtension(fileName);
    const allowedCanvasTargets = allowedExtensions
        .map((extension) => extension.toLowerCase())
        .filter((extension): extension is ImageCompressionOutputExtension => isCanvasOutputExtension(extension));

    const candidates = allowedCanvasTargets.length > 0
        ? allowedCanvasTargets
        : ['jpg', 'jpeg', 'png', 'webp'];

    if (sourceExtension && candidates.includes(sourceExtension as ImageCompressionOutputExtension)) {
        return sourceExtension as ImageCompressionOutputExtension;
    }

    if (sourceExtension === 'png' && candidates.includes('png')) {
        return 'png';
    }

    if (sourceExtension === 'webp' && candidates.includes('webp')) {
        return 'webp';
    }

    if (candidates.includes('jpg')) {
        return 'jpg';
    }

    if (candidates.includes('jpeg')) {
        return 'jpeg';
    }

    if (candidates.includes('webp')) {
        return 'webp';
    }

    if (candidates.includes('png')) {
        return 'png';
    }

    throw new Error('This field does not allow a compressed image format. Add .jpg, .jpeg, .png, or .webp to enable compression.');
};

const isImageValue = (urlOrFile: string | File) => {
    if (isFileObject(urlOrFile)) {
        return isImageExtension(getAttachmentFileExtension(urlOrFile.name));
    }

    return isImageExtension(getAttachmentFileExtension(urlOrFile));
};

const isCompressibleImageFile = (file: File) => {
    return isImageValue(file) && isCompressibleImageExtension(getAttachmentFileExtension(file.name));
};

// Extended props to include upload progress control
interface AttachmentInputProps extends FormFieldProps {
    uploadProgress?: number; // 0-100
    isUploading?: boolean;
}

export function AttachmentInput({
    field,
    value,
    onChange,
    uploadProgress: externalProgress,
    isUploading: externalUploading
}: AttachmentInputProps) {
    const [error, setError] = useState<string | null>(null);
    const [compressionMessage, setCompressionMessage] = useState<string | null>(null);
    const [compressionStats, setCompressionStats] = useState<{ originalSize: number; finalSize: number } | null>(null);
    const [imageViewOpen, setImageViewOpen] = useState(false);
    const [sourceFile, setSourceFile] = useState<File | null>(null);
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [isPreparingImage, setIsPreparingImage] = useState(false);

    // Use external progress if provided, otherwise use internal state
    const uploadProgress = externalProgress ?? 0;
    const isUploading = externalUploading ?? false;

    const fileInputRef = useRef<HTMLInputElement>(null);
    const selectionTokenRef = useRef(0);
    const processedSourceKeyRef = useRef<string | null>(null);

    // Get config from field (stored in column data.config)
    const config: AttachmentConfig = (field as any).config || {};
    const allowedExtensions = config.allowedExtensions ?? EMPTY_ALLOWED_EXTENSIONS;
    const maxFileSize = config.maxFileSize; // In MB
    const isImageOnlyField = areImageOnlyExtensions(allowedExtensions);
    const compressionEnabled = Boolean(config.enableImageCompression) && isImageOnlyField;
    const compressionQuality = typeof config.compressionQuality === 'number' && Number.isFinite(config.compressionQuality)
        ? Math.max(0.4, Math.min(1, config.compressionQuality))
        : DEFAULT_IMAGE_COMPRESSION_QUALITY;
    const emitChange = useEffectEvent((nextValue: any) => {
        onChange(nextValue);
    });

    // Keep local state in sync with existing uploaded URLs or explicit clears from the parent.
    useEffect(() => {
        if (typeof value === 'string' && value) {
            if (!sourceFile) {
                setSelectedFile(null);
                setCompressionMessage(null);
                setCompressionStats(null);
                setIsPreparingImage(false);
            }
            return;
        }

        if (!value) {
            if (!sourceFile && !selectedFile) {
                setCompressionMessage(null);
                setCompressionStats(null);
                setIsPreparingImage(false);
            }
            return;
        }

        if (isFileObject(value) && !sourceFile && !selectedFile) {
            setSourceFile(value);
            setSelectedFile(value);
        }
    }, [value, selectedFile, sourceFile]);

    // Build the preview from the active local file when present, otherwise from the stored URL value.
    useEffect(() => {
        const previewFile = selectedFile ?? sourceFile ?? (isFileObject(value) ? value : null);
        if (previewFile) {
            const objectUrl = URL.createObjectURL(previewFile);
            setPreviewUrl(objectUrl);
            return () => URL.revokeObjectURL(objectUrl);
        }

        if (typeof value === 'string' && value) {
            setPreviewUrl(value);
            return;
        }

        setPreviewUrl(null);
    }, [selectedFile, sourceFile, value]);

    const resolvedPreviewUrl = previewUrl
        ? (previewUrl.startsWith('blob:') ? previewUrl : getProtectedFileUrl(previewUrl))
        : null;

    const getFileName = (urlOrFile: string | File) => {
        if (isFileObject(urlOrFile)) {
            return urlOrFile.name;
        }
        try {
            const urlObj = new URL(urlOrFile);
            const pathParts = urlObj.pathname.split('/');
            return pathParts[pathParts.length - 1] || 'file';
        } catch {
            const pathParts = urlOrFile.split('/');
            return pathParts[pathParts.length - 1] || 'file';
        }
    };

    const validateFile = useCallback((file: File): string | null => {
        // Check file extension
        if (allowedExtensions.length > 0) {
            const fileExt = file.name.split('.').pop()?.toLowerCase();
            if (!fileExt || !allowedExtensions.includes(fileExt)) {
                return `File type not allowed. Allowed extensions: ${allowedExtensions.map(e => `.${e}`).join(', ')}`;
            }
        }

        // Check file size
        if (maxFileSize) {
            const fileSizeMB = file.size / (1024 * 1024);
            if (fileSizeMB > maxFileSize) {
                return `File size (${formatFileSize(file.size)}) exceeds maximum allowed size of ${maxFileSize}MB`;
            }
        }

        return null;
    }, [allowedExtensions, maxFileSize]);

    useEffect(() => {
        if (!sourceFile) {
            processedSourceKeyRef.current = null;
            return;
        }

        const currentToken = ++selectionTokenRef.current;
        const processingKey = [
            sourceFile.name,
            sourceFile.size,
            sourceFile.lastModified,
            compressionEnabled ? 'compress' : 'original',
            compressionQuality,
            allowedExtensions.join(','),
            maxFileSize ?? '',
        ].join('|');

        if (processedSourceKeyRef.current === processingKey) {
            return;
        }

        processedSourceKeyRef.current = processingKey;
        let cancelled = false;

        const prepareSelectedFile = async () => {
            setError(null);
            setCompressionMessage(null);
            setCompressionStats(null);

            let fileForUpload = sourceFile;

            if (compressionEnabled && isCompressibleImageFile(sourceFile)) {
                setIsPreparingImage(true);

                try {
                    const compressionResult = await compressImageFile(sourceFile, {
                        maxDimension: DEFAULT_IMAGE_COMPRESSION_MAX_DIMENSION,
                        outputExtension: resolveCompressionOutputExtension(sourceFile.name, allowedExtensions),
                        quality: compressionQuality,
                    });

                    if (cancelled || currentToken !== selectionTokenRef.current) {
                        return;
                    }

                    if (!compressionResult.convertedFromHeic && compressionResult.file.size >= sourceFile.size) {
                        setCompressionMessage('Original image kept because it was already smaller than the compressed version.');
                    } else {
                        fileForUpload = compressionResult.file;
                        setCompressionStats({
                            finalSize: compressionResult.compressedSize,
                            originalSize: compressionResult.originalSize,
                        });

                        if (compressionResult.convertedFromHeic) {
                            setCompressionMessage('Converted HEIC image in the browser before upload.');
                        }
                    }
                } catch (compressionError) {
                    if (cancelled || currentToken !== selectionTokenRef.current) {
                        return;
                    }

                    setCompressionMessage(
                        compressionError instanceof Error
                            ? `${compressionError.message} Uploading the original image instead.`
                            : 'Compression was not available for this image. Uploading the original file instead.',
                    );
                } finally {
                    if (!cancelled && currentToken === selectionTokenRef.current) {
                        setIsPreparingImage(false);
                    }
                }
            } else {
                setIsPreparingImage(false);

                if (compressionEnabled && isImageValue(sourceFile) && !isCompressibleImageFile(sourceFile)) {
                    setCompressionMessage('This file type uploads as-is to preserve animation or vector data.');
                }
            }

            const validationError = validateFile(fileForUpload);
            if (cancelled || currentToken !== selectionTokenRef.current) {
                return;
            }

            if (validationError) {
                setError(validationError);
                emitChange('');
                return;
            }

            setSelectedFile(fileForUpload);
            emitChange(fileForUpload);
        };

        void prepareSelectedFile();

        return () => {
            cancelled = true;
        };
    }, [allowedExtensions, compressionEnabled, compressionQuality, maxFileSize, sourceFile, validateFile]);

    const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;

        setError(null);
        setCompressionMessage(null);
        setCompressionStats(null);
        processedSourceKeyRef.current = null;
        setSourceFile(file);
        setSelectedFile(file);
        setIsPreparingImage(compressionEnabled && isCompressibleImageFile(file));

        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const handleRemove = () => {
        selectionTokenRef.current += 1;
        processedSourceKeyRef.current = null;
        setSourceFile(null);
        setSelectedFile(null);
        setPreviewUrl(null);
        setCompressionMessage(null);
        setCompressionStats(null);
        setIsPreparingImage(false);
        onChange('');
        setError(null);

        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const handleClick = () => {
        fileInputRef.current?.click();
    };

    const currentLocalFile = selectedFile ?? sourceFile;

    const renderCompressionStatus = () => {
        if (!compressionEnabled || (!isPreparingImage && !compressionStats && !compressionMessage)) {
            return null;
        }

        return (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                <p className="text-xs font-medium text-slate-700">
                    Client-side image compression is enabled for this field.
                </p>

                {isPreparingImage && (
                    <p className="flex items-center gap-2 text-xs text-slate-500">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Preparing compressed image...
                    </p>
                )}

                {!isPreparingImage && compressionStats && (
                    <p className="text-xs text-status-emerald">
                        Reduced from {formatFileSize(compressionStats.originalSize)} to {formatFileSize(compressionStats.finalSize)} before upload.
                    </p>
                )}

                {!isPreparingImage && compressionMessage && (
                    <p className="text-xs text-slate-500">{compressionMessage}</p>
                )}
            </div>
        );
    };

    // Render file size info
    const renderFileSize = () => {
        if (!currentLocalFile) return null;
        return (
            <span className="text-xs text-slate-500">
                ({formatFileSize(currentLocalFile.size)})
            </span>
        );
    };

    // Render upload progress bar
    const renderProgress = () => {
        if (!isUploading) return null;

        return (
            <div className="w-full mt-2">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                    <span className="flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Uploading...
                    </span>
                    <span>{uploadProgress}%</span>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                    <div
                        className="bg-primary h-full rounded-full transition-all duration-300 ease-out"
                        style={{ width: `${uploadProgress}%` }}
                    />
                </div>
            </div>
        );
    };

    return (
        <div className="space-y-2">
            <input
                ref={fileInputRef}
                type="file"
                accept={allowedExtensions.length > 0 ? allowedExtensions.map(e => `.${e}`).join(',') : undefined}
                onChange={handleFileSelect}
                className="hidden"
            />

            {!previewUrl ? (
                <div className="space-y-2">
                    <button
                        type="button"
                        onClick={handleClick}
                        className={cn(
                            "w-full flex flex-col items-center justify-center gap-2 p-6 border-2 border-dashed rounded-lg transition-all",
                            "border-slate-300 bg-card hover:border-primary hover:bg-primary-soft/30 cursor-pointer"
                        )}
                    >
                        <Upload className="w-6 h-6 text-slate-400" />
                        <div className="text-center">
                            <span className="text-sm font-medium text-slate-700">Click to upload</span>
                            <p className="text-xs text-slate-500 mt-1">
                                {allowedExtensions.length > 0
                                    ? `Allowed: ${allowedExtensions.map(e => `.${e}`).join(', ')}`
                                    : 'Any file type'}
                            </p>
                            {maxFileSize && (
                                <p className="text-xs text-slate-400 mt-0.5">
                                    Max size: {maxFileSize}MB
                                </p>
                            )}
                        </div>
                    </button>
                </div>
            ) : (
                <div className="relative border border-slate-200 rounded-lg p-4 bg-slate-50">
                    {isImageValue(currentLocalFile || previewUrl || '') ? (
                        <div className="space-y-2">
                            <div
                                className="relative w-full aspect-video bg-slate-100 rounded overflow-hidden cursor-pointer hover:opacity-90 transition-opacity"
                                onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setImageViewOpen(true);
                                }}
                            >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                    src={getSafeDisplayImageUrl(resolvedPreviewUrl!)}
                                    alt="Uploaded file"
                                    className="w-full h-full object-contain pointer-events-none"
                                    draggable="false"
                                    onError={(e) => {
                                        // Fallback if image fails to load
                                        (e.target as HTMLImageElement).style.display = 'none';
                                    }}
                                />
                            </div>
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2 text-sm text-slate-600 min-w-0">
                                    <ImageIcon className="w-4 h-4 flex-shrink-0" />
                                    <span className="truncate">{getFileName(currentLocalFile || previewUrl || '')}</span>
                                    {renderFileSize()}
                                    {currentLocalFile && !isUploading && (
                                        <span className="text-xs text-status-amber flex-shrink-0">
                                            {isPreparingImage ? '(Preparing image)' : '(Pending upload)'}
                                        </span>
                                    )}
                                </div>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={handleRemove}
                                    disabled={isUploading}
                                    className="h-8 px-2 text-status-red hover:text-status-red hover:bg-red-50 flex-shrink-0"
                                >
                                    <X className="w-4 h-4" />
                                </Button>
                            </div>
                            {renderProgress()}
                            <ImageViewModal
                                open={imageViewOpen}
                                onOpenChange={setImageViewOpen}
                                imageUrl={resolvedPreviewUrl!}
                                alt={getFileName(currentLocalFile || previewUrl || '')}
                            />
                        </div>
                    ) : (
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2 text-sm text-slate-600 min-w-0">
                                    <FileIcon className="w-4 h-4 flex-shrink-0" />
                                    <span className="truncate">{getFileName(currentLocalFile || previewUrl || '')}</span>
                                    {renderFileSize()}
                                    {currentLocalFile && !isUploading && (
                                        <span className="text-xs text-status-amber flex-shrink-0">(Pending upload)</span>
                                    )}
                                </div>
                                <div className="flex items-center gap-2 flex-shrink-0">
                                    {!currentLocalFile && previewUrl && (
                                        <a
                                            href={getSafeDisplayImageUrl(resolvedPreviewUrl!)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-xs text-status-blue hover:text-status-blue underline"
                                        >
                                            View
                                        </a>
                                    )}
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={handleRemove}
                                        disabled={isUploading}
                                        className="h-8 px-2 text-status-red hover:text-status-red hover:bg-red-50"
                                    >
                                        <X className="w-4 h-4" />
                                    </Button>
                                </div>
                            </div>
                            {renderProgress()}
                        </div>
                    )}
                </div>
            )}

            {error && (
                <p className="text-xs text-status-red font-medium">{error}</p>
            )}

            {renderCompressionStatus()}
        </div>
    );
}

// Export upload progress setter for parent components
export type { AttachmentConfig };
