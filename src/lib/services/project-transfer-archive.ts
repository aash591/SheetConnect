import * as archiverNamespace from 'archiver';
import { openPromise as openZipFile, type Entry as ZipEntry, type ZipFile } from 'yauzl';
import { randomUUID } from 'crypto';
import { createReadStream, createWriteStream, promises as fs } from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { eq } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { projects } from '@/lib/drizzle/schema/projects';
import { getStorageService } from '@/lib/storage';
import type { ProjectTransferOptions, ProjectTransferPackage } from '@/lib/project-transfer-types';
import { exportProjectPackage, importProjectPackage, isProjectTransferPackage } from '@/lib/services/project-transfer-service';
import { rebuildProjectTasksFromActions } from '@/lib/services/workflow-trigger-service';
import {
    getProjectTransferJob,
    getProjectTransferTempDir,
    scheduleProjectTransferJobCleanup,
    updateProjectTransferJob,
} from '@/lib/services/project-transfer-jobs';

const MAX_PROJECT_JSON_BYTES = 512 * 1024 * 1024;
const MAX_MEDIA_FILE_BYTES = 100 * 1024 * 1024;
const ZipArchive = (archiverNamespace as unknown as {
    ZipArchive: new (options: { zlib: { level: number } }) => import('archiver').Archiver;
}).ZipArchive;

function safeSegment(value: string, fallback: string): string {
    const safe = value.toLowerCase().trim().replace(/[^a-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[.-]+|[.-]+$/g, '');
    return safe || fallback;
}

function safeArchivePath(value: string): boolean {
    const normalized = value.replace(/\\/g, '/');
    return !normalized.startsWith('/') && !normalized.split('/').includes('..');
}

function storagePathFromAttachmentUrl(value: unknown): string | null {
    if (typeof value !== 'string' || !value.trim()) return null;
    let pathname = value.trim();
    try {
        if (/^https?:\/\//i.test(pathname)) pathname = new URL(pathname).pathname;
    } catch {
        return null;
    }
    pathname = decodeURIComponent(pathname).replace(/\\/g, '/');
    if (pathname.startsWith('/api/file/')) pathname = pathname.slice('/api/file/'.length);
    else if (pathname.startsWith('/')) pathname = pathname.slice(1);
    if (!pathname.startsWith('uploads/') || !safeArchivePath(pathname)) return null;
    return pathname;
}

function clearAttachmentCell(cell: Record<string, unknown>) {
    cell.valueType = null;
    cell.richTextJsonb = null;
    cell.textValue = null;
    cell.numberValue = null;
    cell.dateValue = null;
    cell.boolValue = null;
    cell.formatPattern = null;
    cell.formula = null;
    cell.formulaSi = null;
    cell.formulaRefJsonb = null;
    cell.formulaXfJsonb = null;
    cell.sharedFormulaId = null;
}

function immediate(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
}

async function readZipEntryBuffer(zipFile: ZipFile, entry: ZipEntry, maxBytes: number): Promise<Buffer> {
    if (entry.uncompressedSize > maxBytes) throw new Error(`ZIP entry ${entry.fileName} is too large`);
    const stream = await zipFile.openReadStreamPromise(entry);
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of stream) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buffer.length;
        if (total > maxBytes) {
            stream.destroy();
            throw new Error(`ZIP entry ${entry.fileName} exceeds the allowed size`);
        }
        chunks.push(buffer);
    }
    return Buffer.concat(chunks, total);
}

async function appendArchiveEntry(archive: import('archiver').Archiver, input: Readable | Buffer | string, name: string) {
    await new Promise<void>((resolve, reject) => {
        const onEntry = (entry: import('archiver').EntryData) => {
            if (entry.name !== name) return;
            cleanup();
            resolve();
        };
        const onError = (error: Error) => {
            cleanup();
            reject(error);
        };
        const cleanup = () => {
            archive.off('entry', onEntry);
            archive.off('error', onError);
        };
        archive.on('entry', onEntry);
        archive.on('error', onError);
        archive.append(input, { name });
    });
}

async function getAttachmentStream(storagePath: string): Promise<Readable | null> {
    if ((process.env.STORAGE_PROVIDER || 'local') === 'supabase') {
        const storage = getStorageService();
        const signedUrl = await storage.getUrl(storagePath);
        const response = await fetch(signedUrl, { cache: 'no-store' });
        if (!response.ok || !response.body) return null;
        return Readable.fromWeb(response.body as never);
    }

    const uploadsRoot = path.resolve(process.cwd(), 'uploads');
    const resolved = path.resolve(process.cwd(), storagePath);
    const relative = path.relative(uploadsRoot, resolved);
    if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
    const stat = await fs.stat(resolved).catch(() => null);
    if (!stat?.isFile()) return null;
    return createReadStream(resolved);
}

export function startProjectExportJob(params: {
    jobId: string;
    projectId: string;
    options: ProjectTransferOptions;
}) {
    setImmediate(() => void runProjectExportJob(params));
}

async function runProjectExportJob(params: {
    jobId: string;
    projectId: string;
    options: ProjectTransferOptions;
}) {
    let outputPath: string | undefined;
    try {
        updateProjectTransferJob(params.jobId, { state: 'running', progress: 3, message: 'Reading project structure...' });
        const packageData = await exportProjectPackage(params.projectId, params.options);
        updateProjectTransferJob(params.jobId, { progress: 15, message: 'Preparing sparse sheet data...' });

        const attachmentColumnIds = new Set(packageData.content.columns
            .filter((column) => typeof column.id === 'string' && String(column.dataType).toLowerCase() === 'attachment')
            .map((column) => String(column.id)));
        const candidates = new Map<string, Array<{ cellId: string; columnId: string; originalFileName: string }>>();

        for (const cell of packageData.content.cells) {
            const cellId = typeof cell.id === 'string' ? cell.id : null;
            const columnId = typeof cell.columnId === 'string' ? cell.columnId : null;
            if (!cellId || !columnId || !attachmentColumnIds.has(columnId)) continue;
            const storagePath = storagePathFromAttachmentUrl(cell.textValue);
            clearAttachmentCell(cell);
            if (!params.options.attachments || !storagePath) continue;
            const originalFileName = path.posix.basename(storagePath);
            const references = candidates.get(storagePath) || [];
            references.push({ cellId, columnId, originalFileName });
            candidates.set(storagePath, references);
        }

        const tempDirectory = await getProjectTransferTempDir();
        outputPath = path.join(tempDirectory, `${params.jobId}.zip`);
        const output = createWriteStream(outputPath, { flags: 'wx' });
        const archive = new ZipArchive({ zlib: { level: 6 } });
        const completed = new Promise<void>((resolve, reject) => {
            output.on('close', resolve);
            output.on('error', reject);
            archive.on('error', reject);
        });
        archive.pipe(output);

        const entries = Array.from(candidates.entries());
        let missingMedia = 0;
        for (let index = 0; index < entries.length; index += 1) {
            const [storagePath, references] = entries[index];
            const extension = path.posix.extname(storagePath).replace(/[^.a-z0-9]/gi, '').slice(0, 12);
            const archivePath = `media/${randomUUID()}${extension}`;
            const stream = await getAttachmentStream(storagePath).catch(() => null);
            if (!stream) {
                missingMedia += 1;
            } else {
                await appendArchiveEntry(archive, stream, archivePath);
                for (const reference of references) {
                    packageData.content.attachments.push({ ...reference, archivePath });
                }
            }
            const progress = entries.length === 0 ? 80 : 18 + Math.round(((index + 1) / entries.length) * 67);
            updateProjectTransferJob(params.jobId, {
                progress,
                message: `Adding attachment media ${index + 1} of ${entries.length}...`,
            });
            await immediate();
        }

        updateProjectTransferJob(params.jobId, { progress: 88, message: 'Writing project manifest...' });
        await appendArchiveEntry(archive, JSON.stringify(packageData), 'project.json');
        await archive.finalize();
        await completed;

        const date = new Date().toISOString().slice(0, 10);
        const fileName = `${safeSegment(packageData.project.name, 'project')}_${date}.zip`;
        updateProjectTransferJob(params.jobId, {
            state: 'completed',
            progress: 100,
            message: missingMedia > 0
                ? `Export complete. ${missingMedia} missing media file(s) were omitted.`
                : 'Export complete.',
            filePath: outputPath,
            fileName,
            projectName: packageData.project.name,
        });
        scheduleProjectTransferJobCleanup(params.jobId);
    } catch (error) {
        if (outputPath) await fs.unlink(outputPath).catch(() => undefined);
        const message = error instanceof Error ? error.message : 'Project export failed';
        updateProjectTransferJob(params.jobId, { state: 'failed', progress: 100, message, error: message });
        scheduleProjectTransferJobCleanup(params.jobId);
    }
}

export function startProjectImportJob(params: {
    jobId: string;
    zipPath: string;
    ownerId: string;
    requestedName?: string;
}) {
    setImmediate(() => void runProjectImportJob(params));
}

async function runProjectImportJob(params: {
    jobId: string;
    zipPath: string;
    ownerId: string;
    requestedName?: string;
}) {
    const uploadedPaths: string[] = [];
    const storage = getStorageService();
    let zipFile: ZipFile | undefined;
    let importedProjectId: string | undefined;
    try {
        updateProjectTransferJob(params.jobId, { state: 'running', progress: 3, message: 'Opening project archive...' });
        zipFile = await openZipFile(params.zipPath, { lazyEntries: true, autoClose: false, validateEntrySizes: true });
        const entries: ZipEntry[] = [];
        for await (const entry of zipFile.eachEntry()) entries.push(entry);
        const manifestEntry = entries.find((entry) => entry.fileName === 'project.json');
        if (!manifestEntry) throw new Error('The ZIP does not contain project.json');
        if (manifestEntry.uncompressedSize > MAX_PROJECT_JSON_BYTES) throw new Error('Project manifest is too large');

        const parsed = JSON.parse((await readZipEntryBuffer(zipFile, manifestEntry, MAX_PROJECT_JSON_BYTES)).toString('utf8')) as unknown;
        if (!isProjectTransferPackage(parsed)) throw new Error('Invalid or unsupported SheetConnect project archive');
        const packageData: ProjectTransferPackage = parsed;
        const projectName = (params.requestedName?.trim() || `${packageData.project.name} (Imported)`).slice(0, 255);
        const entryMap = new Map(entries.filter((entry) => safeArchivePath(entry.fileName)).map((entry) => [entry.fileName, entry]));
        const columnMap = new Map(packageData.content.columns.map((column) => [String(column.id || ''), column]));
        const attachmentUrls = new Map<string, string>();
        const attachments = packageData.content.attachments || [];

        for (let index = 0; index < attachments.length; index += 1) {
            const attachment = attachments[index];
            if (!safeArchivePath(attachment.archivePath) || !attachment.archivePath.startsWith('media/')) continue;
            const entry = entryMap.get(attachment.archivePath);
            if (!entry || entry.uncompressedSize > MAX_MEDIA_FILE_BYTES) continue;
            const column = columnMap.get(attachment.columnId);
            const columnName = String(column?.displayName || column?.columnName || 'attachments');
            const originalExtension = path.extname(attachment.originalFileName).replace(/[^.a-z0-9]/gi, '').slice(0, 12);
            const newFileName = `${randomUUID()}${originalExtension}`;
            const storagePath = `uploads/${safeSegment(projectName, 'project')}/${safeSegment(columnName, 'attachments')}/${newFileName}`;
            const buffer = await readZipEntryBuffer(zipFile, entry, MAX_MEDIA_FILE_BYTES);
            const result = await storage.upload({
                file: buffer,
                path: storagePath,
                fileName: attachment.originalFileName || newFileName,
                fileSize: buffer.length,
            });
            if (!result.success) throw new Error(result.error || `Failed to restore ${attachment.originalFileName}`);
            const resolvedPath = result.path || storagePath;
            uploadedPaths.push(resolvedPath);
            attachmentUrls.set(attachment.cellId, `/api/file/${resolvedPath}`);
            updateProjectTransferJob(params.jobId, {
                progress: 8 + Math.round(((index + 1) / Math.max(1, attachments.length)) * 42),
                message: `Restoring attachment media ${index + 1} of ${attachments.length}...`,
            });
            await immediate();
        }

        updateProjectTransferJob(params.jobId, { progress: 52, message: 'Creating project structure...' });
        const project = await importProjectPackage({
            packageData,
            ownerId: params.ownerId,
            name: projectName,
            attachmentUrls,
            onProgress: (progress, message) => {
                updateProjectTransferJob(params.jobId, {
                    progress: 52 + Math.round(progress * 33),
                    message,
                });
            },
        });
        importedProjectId = project.id;

        updateProjectTransferJob(params.jobId, { progress: 86, message: 'Creating tasks from imported Actions...' });
        const taskResult = await rebuildProjectTasksFromActions({
            projectId: project.id,
            fallbackUserId: params.ownerId,
            onProgress: (progress, message) => {
                updateProjectTransferJob(params.jobId, {
                    progress: 86 + Math.round(progress * 13),
                    message,
                });
            },
        });

        zipFile.close();
        zipFile = undefined;
        await fs.unlink(params.zipPath).catch(() => undefined);
        updateProjectTransferJob(params.jobId, {
            state: 'completed',
            progress: 100,
            message: `Import complete. Created ${taskResult.createdTasks} task${taskResult.createdTasks === 1 ? '' : 's'}.`,
            filePath: undefined,
            projectId: project.id,
            projectName: project.name,
        });
        scheduleProjectTransferJobCleanup(params.jobId);
    } catch (error) {
        zipFile?.close();
        if (importedProjectId) {
            await getDrizzleDB().delete(projects).where(eq(projects.id, importedProjectId)).catch(() => undefined);
        }
        for (const uploadedPath of uploadedPaths) {
            await storage.delete(uploadedPath).catch(() => false);
        }
        await fs.unlink(params.zipPath).catch(() => undefined);
        const message = error instanceof Error ? error.message : 'Project import failed';
        updateProjectTransferJob(params.jobId, { state: 'failed', progress: 100, message, error: message, filePath: undefined });
        scheduleProjectTransferJobCleanup(params.jobId);
    }
}
