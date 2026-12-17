import {
    getAttachmentFileExtension,
    isHeicLikeExtension,
} from '@/lib/shared/attachment-image';

const OUTPUT_MIME_TYPES = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
} as const;

export const DEFAULT_IMAGE_COMPRESSION_MAX_DIMENSION = 1920;
export const DEFAULT_IMAGE_COMPRESSION_QUALITY = 0.82;

export type ImageCompressionOutputExtension = keyof typeof OUTPUT_MIME_TYPES;

export interface ImageCompressionOptions {
    maxDimension?: number;
    outputExtension?: ImageCompressionOutputExtension;
    quality?: number;
}

export interface ImageCompressionResult {
    file: File;
    originalSize: number;
    compressedSize: number;
    originalDimensions: {
        width: number;
        height: number;
    };
    outputDimensions: {
        width: number;
        height: number;
    };
    convertedFromHeic: boolean;
}

function clampQuality(value: number): number {
    if (!Number.isFinite(value)) {
        return DEFAULT_IMAGE_COMPRESSION_QUALITY;
    }

    return Math.min(1, Math.max(0.1, value));
}

function replaceFileExtension(fileName: string, extension: ImageCompressionOutputExtension): string {
    const sanitizedExtension = extension === 'jpeg' ? 'jpg' : extension;

    if (!fileName.includes('.')) {
        return `${fileName}.${sanitizedExtension}`;
    }

    return fileName.replace(/\.[^.]+$/, `.${sanitizedExtension}`);
}

function calculateDimensions(width: number, height: number, maxDimension: number) {
    if (width <= maxDimension && height <= maxDimension) {
        return { width, height };
    }

    const scale = Math.min(maxDimension / width, maxDimension / height);
    return {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    };
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(blob);
        const image = new Image();

        image.onload = () => {
            URL.revokeObjectURL(objectUrl);
            resolve(image);
        };

        image.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Unable to load the selected image for compression.'));
        };

        image.src = objectUrl;
    });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (!blob) {
                reject(new Error('Unable to create a compressed image in this browser.'));
                return;
            }

            resolve(blob);
        }, type, quality);
    });
}

async function getCompressionSource(file: File, quality: number): Promise<{ blob: Blob; convertedFromHeic: boolean }> {
    const extension = getAttachmentFileExtension(file.name);
    const mimeType = file.type.toLowerCase();

    if (!isHeicLikeExtension(extension) && mimeType !== 'image/heic' && mimeType !== 'image/heif') {
        return { blob: file, convertedFromHeic: false };
    }

    const { default: heic2any } = await import('heic2any');
    const converted = await heic2any({
        blob: file,
        quality,
        toType: OUTPUT_MIME_TYPES.jpg,
    });

    const convertedBlob = Array.isArray(converted) ? converted[0] : converted;
    if (!(convertedBlob instanceof Blob)) {
        throw new Error('Unable to convert the selected HEIC image.');
    }

    return { blob: convertedBlob, convertedFromHeic: true };
}

export async function compressImageFile(
    file: File,
    options: ImageCompressionOptions = {},
): Promise<ImageCompressionResult> {
    const maxDimension = Math.max(320, Math.round(options.maxDimension ?? DEFAULT_IMAGE_COMPRESSION_MAX_DIMENSION));
    const outputExtension = options.outputExtension ?? 'jpg';
    const quality = clampQuality(options.quality ?? DEFAULT_IMAGE_COMPRESSION_QUALITY);
    const outputMimeType = OUTPUT_MIME_TYPES[outputExtension];

    const { blob: sourceBlob, convertedFromHeic } = await getCompressionSource(file, quality);
    const image = await loadImageElement(sourceBlob);
    const originalDimensions = {
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
    };
    const outputDimensions = calculateDimensions(
        originalDimensions.width,
        originalDimensions.height,
        maxDimension,
    );

    const canvas = document.createElement('canvas');
    canvas.width = outputDimensions.width;
    canvas.height = outputDimensions.height;

    const context = canvas.getContext('2d');
    if (!context) {
        throw new Error('Canvas-based image compression is not available in this browser.');
    }

    if (outputExtension === 'jpg' || outputExtension === 'jpeg') {
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
    }

    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const outputBlob = await canvasToBlob(canvas, outputMimeType, quality);
    const outputFile = new File(
        [outputBlob],
        replaceFileExtension(file.name, outputExtension),
        {
            lastModified: file.lastModified,
            type: outputMimeType,
        },
    );

    return {
        file: outputFile,
        originalSize: file.size,
        compressedSize: outputFile.size,
        originalDimensions,
        outputDimensions,
        convertedFromHeic,
    };
}
