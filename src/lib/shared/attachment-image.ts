const IMAGE_EXTENSION_LIST = [
    'jpg',
    'jpeg',
    'png',
    'gif',
    'webp',
    'svg',
    'bmp',
    'tiff',
    'ico',
    'heic',
    'avif',
] as const;

const COMPRESSIBLE_IMAGE_EXTENSION_LIST = [
    'jpg',
    'jpeg',
    'png',
    'webp',
    'bmp',
    'tiff',
    'heic',
    'heif',
    'avif',
] as const;

const HEIC_LIKE_EXTENSION_LIST = ['heic', 'heif'] as const;
const CANVAS_OUTPUT_EXTENSION_LIST = ['jpg', 'jpeg', 'png', 'webp'] as const;

const imageExtensionSet = new Set<string>(IMAGE_EXTENSION_LIST);
const compressibleImageExtensionSet = new Set<string>(COMPRESSIBLE_IMAGE_EXTENSION_LIST);
const heicLikeExtensionSet = new Set<string>(HEIC_LIKE_EXTENSION_LIST);
const canvasOutputExtensionSet = new Set<string>(CANVAS_OUTPUT_EXTENSION_LIST);

export const IMAGE_EXTENSIONS = [...IMAGE_EXTENSION_LIST];

export function normalizeAttachmentExtension(value?: string | null): string | null {
    if (!value) {
        return null;
    }

    const normalized = value.trim().toLowerCase().replace(/^\./, '');
    return normalized || null;
}

export function getAttachmentFileExtension(value: string): string | null {
    const cleanValue = value.split('?')[0].split('#')[0];
    const extension = cleanValue.split('.').pop();
    return normalizeAttachmentExtension(extension);
}

export function isImageExtension(value?: string | null): boolean {
    const extension = normalizeAttachmentExtension(value);
    return extension ? imageExtensionSet.has(extension) : false;
}

export function areImageOnlyExtensions(extensions?: string[] | null): boolean {
    return Array.isArray(extensions) && extensions.length > 0 && extensions.every((extension) => isImageExtension(extension));
}

export function isCompressibleImageExtension(value?: string | null): boolean {
    const extension = normalizeAttachmentExtension(value);
    return extension ? compressibleImageExtensionSet.has(extension) : false;
}

export function isHeicLikeExtension(value?: string | null): boolean {
    const extension = normalizeAttachmentExtension(value);
    return extension ? heicLikeExtensionSet.has(extension) : false;
}

export function isCanvasOutputExtension(value?: string | null): value is typeof CANVAS_OUTPUT_EXTENSION_LIST[number] {
    const extension = normalizeAttachmentExtension(value);
    return extension ? canvasOutputExtensionSet.has(extension) : false;
}
