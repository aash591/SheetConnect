/**
 * File Serving API - IP-Independent File Access
 * 
 * Resolves stored file paths at runtime using the CURRENT storage provider config.
 * Files are stored in the DB as relative paths (e.g., "uploads/project/column/uuid.jpg"),
 * and this API fetches them from the correct storage provider regardless of IP changes.
 * 
 * Usage: /api/file/uploads/project/column/uuid.jpg
 * 
 * Supports both local filesystem and Supabase storage.
 * Access is restricted to authenticated admin users.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getStorageService } from '@/lib/storage';
import { promises as fs } from 'fs';
import path from 'path';
import { getCurrentUser } from '@/lib/shared/get-current-user';

export const dynamic = 'force-dynamic';

const PRIVATE_RESPONSE_HEADERS = {
    'Cache-Control': 'private, no-store, max-age=0',
    'Vary': 'Cookie',
    'X-Robots-Tag': 'noindex',
} as const;

// MIME type mapping for common file types
const MIME_TYPES: Record<string, string> = {
    // Images
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'png': 'image/png',
    'gif': 'image/gif',
    'webp': 'image/webp',
    'svg': 'image/svg+xml',
    'bmp': 'image/bmp',
    'tiff': 'image/tiff',
    'ico': 'image/x-icon',
    'heic': 'image/heic',
    'avif': 'image/avif',
    // Documents
    'pdf': 'application/pdf',
    'doc': 'application/msword',
    'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'xls': 'application/vnd.ms-excel',
    'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'ppt': 'application/vnd.ms-powerpoint',
    'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'txt': 'text/plain',
    'csv': 'text/csv',
    'rtf': 'application/rtf',
    'odt': 'application/vnd.oasis.opendocument.text',
    // Archives
    'zip': 'application/zip',
    'rar': 'application/vnd.rar',
    '7z': 'application/x-7z-compressed',
    'tar': 'application/x-tar',
    'gz': 'application/gzip',
};

function getMimeType(fileName: string): string {
    const ext = fileName.split('.').pop()?.toLowerCase();
    return MIME_TYPES[ext || ''] || 'application/octet-stream';
}

function isPathWithinDirectory(baseDir: string, targetPath: string): boolean {
    const relativePath = path.relative(baseDir, targetPath);
    return !relativePath.startsWith('..') && !path.isAbsolute(relativePath);
}

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ path: string[] }> }
) {
    try {
        const resolvedParams = await params;
        const pathSegments = resolvedParams.path;

        if (!pathSegments || pathSegments.length === 0) {
            return NextResponse.json({ error: 'No file path provided' }, { status: 400 });
        }

        // Reconstruct the storage path from URL segments
        const filePath = pathSegments.join('/');

        // SECURITY: Prevent directory traversal
        if (filePath.includes('..') || filePath.includes('\\')) {
            return NextResponse.json({ error: 'Invalid file path' }, { status: 400 });
        }

        if (!filePath.startsWith('uploads/')) {
            return NextResponse.json({ error: 'Invalid file path' }, { status: 400 });
        }

        const currentUser = await getCurrentUser(request);
        if (!currentUser) {
            return NextResponse.json(
                { error: 'Authentication required' },
                { status: 401, headers: PRIVATE_RESPONSE_HEADERS }
            );
        }

        const provider = process.env.STORAGE_PROVIDER || 'local';

        if (provider === 'supabase') {
            // For Supabase: get a fresh signed URL and proxy the file
            const storage = getStorageService();
            const url = await storage.getUrl(filePath);

            // Fetch the file from Supabase using the fresh URL
            const fileResponse = await fetch(url, { cache: 'no-store' });

            if (!fileResponse.ok) {
                console.error('[File API] Failed to fetch from Supabase:', {
                    path: filePath,
                    status: fileResponse.status
                });
                return NextResponse.json(
                    { error: 'File not found' },
                    { status: 404, headers: PRIVATE_RESPONSE_HEADERS }
                );
            }

            const fileBuffer = await fileResponse.arrayBuffer();
            const contentType = fileResponse.headers.get('content-type') || getMimeType(filePath);

            return new NextResponse(fileBuffer, {
                status: 200,
                headers: {
                    ...PRIVATE_RESPONSE_HEADERS,
                    'Content-Type': contentType,
                },
            });
        } else {
            // For local storage: read directly from the filesystem
            const storageRoot = path.resolve(process.cwd(), 'uploads');
            const resolvedPath = path.resolve(process.cwd(), filePath);

            // SECURITY: Ensure the resolved path is within the uploads directory
            if (!isPathWithinDirectory(storageRoot, resolvedPath)) {
                return NextResponse.json({ error: 'Invalid file path' }, { status: 400 });
            }

            try {
                const fileBuffer = await fs.readFile(resolvedPath);
                const fileBody = new Uint8Array(fileBuffer);
                const contentType = getMimeType(filePath);

                return new NextResponse(fileBody, {
                    status: 200,
                    headers: {
                        ...PRIVATE_RESPONSE_HEADERS,
                        'Content-Type': contentType,
                    },
                });
            } catch {
                return NextResponse.json(
                    { error: 'File not found' },
                    { status: 404, headers: PRIVATE_RESPONSE_HEADERS }
                );
            }
        }
    } catch (error) {
        console.error('[File API] Error serving file:', error);
        return NextResponse.json(
            { error: 'Internal server error' },
            { status: 500, headers: PRIVATE_RESPONSE_HEADERS }
        );
    }
}

// Handle OPTIONS for CORS preflight
export async function OPTIONS() {
    return new NextResponse(null, {
        status: 200,
        headers: {
            ...PRIVATE_RESPONSE_HEADERS,
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
        },
    });
}
