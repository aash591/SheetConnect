'use client';

import { useMemo, useState } from 'react';
import { ExternalLink, File as FileIcon, Image as ImageIcon } from 'lucide-react';
import { cn, getProtectedFileUrl } from '@/lib/utils';
import { getSafeDisplayImageUrl, isAbsoluteHttpUrl } from '@/lib/shared/image-security';
import { ImageViewModal } from './ImageViewModal';

interface AttachmentViewerProps {
    value: string;
    className?: string;
}

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'tiff', 'ico', 'heic', 'avif'];

function isExternalUrl(value: string): boolean {
    return isAbsoluteHttpUrl(value);
}

function getImageSource(value: string): string {
    if (value.startsWith('/api/file/')) return value;
    return isExternalUrl(value) ? getSafeDisplayImageUrl(value) : value;
}

function getFileExtension(value: string): string | null {
    const clean = value.split('?')[0].split('#')[0];
    const ext = clean.split('.').pop()?.toLowerCase();
    return ext || null;
}

function isImageAttachment(value: string): boolean {
    const ext = getFileExtension(value);
    return !!ext && IMAGE_EXTENSIONS.includes(ext);
}

function getFileName(value: string): string {
    try {
        const parsed = new URL(value, 'http://localhost');
        const parts = parsed.pathname.split('/').filter(Boolean);
        const file = parts[parts.length - 1] || 'attachment';
        return decodeURIComponent(file);
    } catch {
        const parts = value.split('/').filter(Boolean);
        return parts[parts.length - 1] || 'attachment';
    }
}

export function AttachmentViewer({ value, className }: AttachmentViewerProps) {
    const [imageViewOpen, setImageViewOpen] = useState(false);
    const [imageLoadFailed, setImageLoadFailed] = useState(false);

    const resolvedValue = useMemo(() => getProtectedFileUrl(value), [value]);
    const fileName = useMemo(() => getFileName(value), [value]);
    const imageSrc = useMemo(() => getImageSource(resolvedValue), [resolvedValue]);
    const showImagePreview = useMemo(
        () => isImageAttachment(value) && !imageLoadFailed,
        [value, imageLoadFailed]
    );

    return (
        <div className={cn("border border-slate-200 rounded-lg p-3 bg-slate-50", className)}>
            {showImagePreview ? (
                <div className="space-y-3">
                    <div className="flex justify-center">
                        <button
                            type="button"
                            onClick={() => setImageViewOpen(true)}
                            className="relative flex aspect-video w-full max-w-md items-center justify-center overflow-hidden rounded bg-slate-100 cursor-pointer transition-opacity hover:opacity-90"
                        >
                            <img
                                src={imageSrc}
                                alt={fileName}
                                className="max-h-full max-w-full object-contain"
                                draggable="false"
                                onError={() => setImageLoadFailed(true)}
                            />
                        </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm text-slate-700 min-w-0">
                            <ImageIcon className="w-4 h-4 flex-shrink-0" />
                            <span className="truncate" title={fileName}>{fileName}</span>
                        </div>
                        <a
                            href={resolvedValue}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-status-blue hover:text-status-blue underline flex-shrink-0"
                        >
                            View
                            <ExternalLink className="w-3 h-3" />
                        </a>
                    </div>

                    <ImageViewModal
                        open={imageViewOpen}
                        onOpenChange={setImageViewOpen}
                        imageUrl={resolvedValue}
                        alt={fileName}
                    />
                </div>
            ) : (
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm text-slate-700 min-w-0">
                        <FileIcon className="w-4 h-4 flex-shrink-0" />
                        <span className="truncate" title={fileName}>{fileName}</span>
                    </div>
                    <a
                        href={resolvedValue}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-status-blue hover:text-status-blue underline flex-shrink-0"
                    >
                        View
                        <ExternalLink className="w-3 h-3" />
                    </a>
                </div>
            )}
        </div>
    );
}
