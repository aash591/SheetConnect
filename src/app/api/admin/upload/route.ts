import { NextRequest, NextResponse } from 'next/server';
import { getStorageService } from '@/lib/storage';
import { v4 as uuidv4 } from 'uuid';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tableColumns } from '@/lib/drizzle/schema/table-columns';
import { eq } from 'drizzle-orm';
import { verifyPublicFormAccess } from '@/lib/services/public-form-security';
import { getCurrentUser } from '@/lib/shared/get-current-user';

// Sanitize name for filesystem use (lowercase, replace spaces and special chars with hyphens)
function sanitizeName(name: string): string {
    return name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9-]/g, '-') // Replace non-alphanumeric (except hyphens) with hyphens
        .replace(/-+/g, '-') // Replace multiple hyphens with single hyphen
        .replace(/^-|-$/g, ''); // Remove leading/trailing hyphens
}

// Dangerous file extensions that should always be blocked
const DANGEROUS_EXTENSIONS = [
    'exe', 'bat', 'cmd', 'com', 'pif', 'scr', 'vbs', 'js', 'jar',
    'php', 'php3', 'php4', 'php5', 'phtml', 'asp', 'aspx', 'jsp',
    'sh', 'bash', 'zsh', 'csh', 'ps1', 'psm1', 'psd1',
    'dll', 'so', 'dylib', 'deb', 'rpm', 'msi', 'app',
    'scpt', 'applescript', 'vb', 'vbe', 'wsf', 'wsh'
];

// Default allowed extensions if no restrictions (safe defaults)
const DEFAULT_ALLOWED_EXTENSIONS = [
    // Images
    'jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'tiff', 'ico', 'heic', 'avif',
    // Documents
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'rtf', 'odt',
    // Archives (with caution)
    'zip', 'rar', '7z', 'tar', 'gz'
];

// Maximum file size (50MB default, can be overridden by column config)
const MAX_FILE_SIZE_MB = 10;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

export async function POST(req: NextRequest) {
    try {
        const formData = await req.formData();
        const file = formData.get('file') as File;
        const projectName = formData.get('projectName') as string | null;
        const columnName = formData.get('columnName') as string | null;
        const workflowId = formData.get('workflowId') as string | null;
        const tableId = formData.get('tableId') as string | null;
        const currentUser = await getCurrentUser(req);

        if (!file) {
            return NextResponse.json({ success: false, error: 'No file provided' }, { status: 400 });
        }

        // SECURITY: Validate file extension
        const fileExt = file.name.split('.').pop()?.toLowerCase();
        if (!fileExt) {
            return NextResponse.json({ success: false, error: 'File must have an extension' }, { status: 400 });
        }

        // SECURITY: Block dangerous file types
        if (DANGEROUS_EXTENSIONS.includes(fileExt)) {
            return NextResponse.json(
                { success: false, error: `File type .${fileExt} is not allowed for security reasons` },
                { status: 400 }
            );
        }

        // SECURITY: Determine request context (public form vs authenticated admin)
        const isPublicUpload = !currentUser;
        const hasPublicUploadContext = !!(workflowId && tableId && columnName);
        const hasColumnContext = !!(tableId && columnName);

        // Public uploads must include workflow + table + column context for authorization
        if (isPublicUpload && !hasPublicUploadContext) {
            return NextResponse.json(
                { success: false, error: 'Unauthorized upload request' },
                { status: 401 }
            );
        }

        // SECURITY: Get column configuration when table/column context is available
        let allowedExtensions: string[] = [];
        let maxFileSizeMB: number = MAX_FILE_SIZE_MB;

        if (hasColumnContext && tableId && columnName) {
            // For public uploads, enforce that the workflow is publicly accessible.
            // Authenticated admin uploads skip this check.
            if (isPublicUpload) {
                const authResult = await verifyPublicFormAccess(workflowId!, tableId);
                if (!authResult.authorized) {
                    return NextResponse.json(
                        { success: false, error: authResult.error || 'Unauthorized upload' },
                        { status: 403 }
                    );
                }
            }

            // Get column configuration
            const db = getDrizzleDB();
            const columns = await db
                .select()
                .from(tableColumns)
                .where(eq(tableColumns.tableId, tableId));

            const column = columns.find(col => col.columnName === columnName);
            if (column && column.dataType === 'attachment' && column.data) {
                const config = column.data as any;
                if (config.config) {
                    allowedExtensions = config.config.allowedExtensions || [];
                    if (config.config.maxFileSize) {
                        maxFileSizeMB = config.config.maxFileSize;
                    }
                }
            }
        } else {
            // If no workflow/column config, use default safe extensions
            allowedExtensions = DEFAULT_ALLOWED_EXTENSIONS;
        }

        // SECURITY: Validate file extension against allowed list
        if (allowedExtensions.length > 0 && !allowedExtensions.includes(fileExt)) {
            return NextResponse.json(
                {
                    success: false,
                    error: `File type .${fileExt} is not allowed. Allowed types: ${allowedExtensions.map(e => `.${e}`).join(', ')}`
                },
                { status: 400 }
            );
        }

        // SECURITY: Validate file size
        const fileSizeMB = file.size / (1024 * 1024);
        if (fileSizeMB > maxFileSizeMB) {
            return NextResponse.json(
                {
                    success: false,
                    error: `File size (${fileSizeMB.toFixed(2)}MB) exceeds maximum allowed size of ${maxFileSizeMB}MB`
                },
                { status: 400 }
            );
        }

        // SECURITY: Additional size check (hard limit)
        if (file.size > MAX_FILE_SIZE_BYTES) {
            return NextResponse.json(
                { success: false, error: `File size exceeds system maximum of ${MAX_FILE_SIZE_MB}MB` },
                { status: 413 }
            );
        }

        // SECURITY: Basic file content validation (check magic bytes for common types)
        const buffer = Buffer.from(await file.arrayBuffer());

        // Check for executable signatures (basic check)
        const fileHeader = buffer.slice(0, 4).toString('hex');
        const executableSignatures = ['4d5a', '7f454c46', 'cafebabe', '504b0304']; // PE, ELF, Java class, ZIP
        if (executableSignatures.some(sig => fileHeader.startsWith(sig)) && DANGEROUS_EXTENSIONS.includes(fileExt)) {
            return NextResponse.json(
                { success: false, error: 'File appears to be an executable and is not allowed' },
                { status: 400 }
            );
        }

        const fileName = `${uuidv4()}.${fileExt}`;

        // Build path: uploads/projectname/columnname/file
        // Fall back to uploads/sheets/file if projectName/columnName not provided
        let path: string;
        if (projectName && columnName) {
            const sanitizedProjectName = sanitizeName(projectName);
            const sanitizedColumnName = sanitizeName(columnName);
            path = `uploads/${sanitizedProjectName}/${sanitizedColumnName}/${fileName}`;
        } else {
            path = `uploads/sheets/${fileName}`; // Fallback for backward compatibility
        }

        const storage = getStorageService();
        const result = await storage.upload({
            file: buffer,
            path: path,
            fileName: fileName,
            fileSize: file.size
        });

        if (!result.success) {
            throw new Error(result.error);
        }

        // Return the path-based URL instead of the raw storage URL.
        // This makes file URLs IP-independent — if the server IP changes,
        // the stored paths still work because /api/file/ resolves them at runtime.
        const fileUrl = `/api/file/${result.path || path}`;

        return NextResponse.json({
            success: true,
            url: fileUrl
        });
    } catch (error) {
        console.error('Upload error:', error);
        return NextResponse.json({
            success: false,
            error: error instanceof Error ? error.message : 'Upload failed'
        }, { status: 500 });
    }
}
