import { useState } from 'react';
import { Dialog, DialogTitle } from '@/components/ui/Dialog';
import { X, Download, ExternalLink, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { cn, getProtectedFileUrl } from '@/lib/utils';
import { getSafeDisplayImageUrl } from '@/lib/shared/image-security';

interface ImageViewModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    imageUrl: string;
    alt?: string;
}

export function ImageViewModal({ open, onOpenChange, imageUrl, alt = 'Image' }: ImageViewModalProps) {
    const [scale, setScale] = useState(1);
    const [position, setPosition] = useState({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
    const [wasOpen, setWasOpen] = useState(open);
    const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);

    if (wasOpen !== open) {
        setWasOpen(open);
        if (open) {
            setScale(1);
            setPosition({ x: 0, y: 0 });
            setIsDragging(false);
            setFailedImageUrl(null);
        }
    }

    const normalizedImageUrl = imageUrl.startsWith('blob:')
        ? imageUrl
        : getProtectedFileUrl(imageUrl);

    const displayUrl = getSafeDisplayImageUrl(normalizedImageUrl);

    const fileName = alt || 'Image Preview';

    const handleZoomIn = () => {
        setScale(prev => Math.min(prev + 0.5, 4));
    };

    const handleZoomOut = () => {
        setScale(prev => Math.max(prev - 0.5, 1));
        if (scale <= 1.5) {
            setPosition({ x: 0, y: 0 });
        }
    };

    const handleReset = () => {
        setScale(1);
        setPosition({ x: 0, y: 0 });
    };

    const handleWheel = (e: React.WheelEvent) => {
        e.stopPropagation();
        if (e.deltaY < 0) {
            handleZoomIn();
        } else {
            handleZoomOut();
        }
    };

    const onMouseDown = (e: React.MouseEvent) => {
        if (scale > 1) {
            setIsDragging(true);
            setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
            e.preventDefault();
        }
    };

    const onMouseMove = (e: React.MouseEvent) => {
        if (isDragging && scale > 1) {
            setPosition({
                x: e.clientX - dragStart.x,
                y: e.clientY - dragStart.y
            });
        }
    };

    const onMouseUp = () => {
        setIsDragging(false);
    };

    const viewerControl = "inline-flex size-9 shrink-0 items-center justify-center rounded-md text-white transition-colors hover:bg-white/10 focus-visible:outline-white disabled:opacity-40";

    return (
        <Dialog open={open} onOpenChange={onOpenChange} hasDescription={false} className="fixed inset-0 max-w-none bg-black/90">
            <DialogTitle className="sr-only">{fileName}</DialogTitle>
            <div
                className="relative flex h-full w-full select-none flex-col items-center justify-center overflow-hidden"
                onClick={(event) => { if (event.target === event.currentTarget) onOpenChange(false); }}
                onMouseUp={onMouseUp}
                onMouseLeave={onMouseUp}
                onWheel={handleWheel}
            >
                <div className="relative">
                    {/* Zoom/Pan Container */}
                    <div
                        className={cn(
                            "flex flex-col items-center justify-center",
                            scale > 1 && "cursor-grab active:cursor-grabbing",
                            !isDragging && "motion-safe:transition-transform motion-safe:duration-150"
                        )}
                        onMouseDown={onMouseDown}
                        onMouseMove={onMouseMove}
                        style={{
                            transform: `translate(${position.x}px, ${position.y}px) scale(${scale})`
                        }}
                    >
                        {failedImageUrl === displayUrl ? (
                            <p role="status" className="rounded-md bg-neutral-900 px-4 py-3 text-sm text-white">Image unavailable.</p>
                        ) : (
                            <img
                                src={displayUrl}
                                alt={alt}
                                draggable={false}
                                className="block max-h-[calc(100dvh-6rem)] max-w-[94vw] rounded-md object-contain"
                                onError={() => setFailedImageUrl(displayUrl)}
                            />
                        )}
                    </div>
                </div>

                <div className="fixed bottom-4 left-1/2 flex max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-1 rounded-md border border-white/20 bg-neutral-900 p-1.5 sm:bottom-6">
                    <span className="hidden max-w-[16rem] truncate px-2 text-sm text-white sm:block">{fileName}</span>
                    {/* Zoom Controls */}
                    <button
                        onClick={handleZoomIn}
                        className={viewerControl}
                        title="Zoom In"
                    >
                        <ZoomIn className="w-4 h-4" />
                    </button>
                    <button
                        onClick={handleZoomOut}
                        className={viewerControl}
                        title="Zoom Out"
                        disabled={scale <= 1}
                    >
                        <ZoomOut className={cn("w-4 h-4", scale <= 1 && "opacity-50")} />
                    </button>
                    <button
                        onClick={handleReset}
                        className={viewerControl}
                        title="Reset View"
                        disabled={scale === 1 && position.x === 0 && position.y === 0}
                    >
                        <RotateCcw className={cn("w-4 h-4", scale === 1 && position.x === 0 && position.y === 0 && "opacity-50")} />
                    </button>

                    <a
                        href={displayUrl}
                        download={fileName}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={viewerControl}
                        title="Download"
                    >
                        <Download className="w-4 h-4" />
                    </a>

                    <a
                        href={normalizedImageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={viewerControl}
                        title="Open Original"
                    >
                        <ExternalLink className="w-4 h-4" />
                    </a>

                    <button
                        onClick={() => onOpenChange(false)}
                        className={viewerControl}
                        title="Close"
                        aria-label="Close image"
                        data-dialog-initial-focus
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </div>
        </Dialog>
    );
}
