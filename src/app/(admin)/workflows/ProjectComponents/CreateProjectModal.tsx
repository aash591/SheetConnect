'use client';

import { useState, useEffect } from 'react';
import { FileArchive, FolderPlus, Upload } from 'lucide-react';
import { uploadProjectArchive, waitForProjectTransferJob } from '@/lib/project-transfer-client';
import {
    Modal,
    ModalButtonPrimary,
    ModalButtonSecondary,
    ModalFields,
    ModalField,
    ModalLabel,
    ModalError,
} from '@/components/ui/Modal';

interface CreateProjectModalProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    initialData?: { id: string; name: string; description: string };
    isEdit?: boolean;
}

export default function CreateProjectModal({ open, onClose, onSuccess, initialData, isEdit = false }: CreateProjectModalProps) {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [mode, setMode] = useState<'blank' | 'import'>('blank');
    const [archiveFile, setArchiveFile] = useState<File | null>(null);
    const [fileName, setFileName] = useState('');
    const [progress, setProgress] = useState(0);
    const [progressMessage, setProgressMessage] = useState('');

    const [name, setName] = useState(initialData?.name || '');
    const [description, setDescription] = useState(initialData?.description || '');

    useEffect(() => {
        if (open) {
            setName(initialData?.name || '');
            setDescription(initialData?.description || '');
            setError('');
            setMode('blank');
            setArchiveFile(null);
            setFileName('');
            setProgress(0);
            setProgressMessage('');
        }
    }, [open, initialData]);

    const handleFileChange = (file?: File) => {
        setError('');
        setArchiveFile(null);
        setFileName('');
        if (!file) return;
        if (!file.name.toLowerCase().endsWith('.zip')) {
            setError('Choose a SheetConnect project ZIP file.');
            return;
        }
        setArchiveFile(file);
        setFileName(file.name);
        const inferredName = file.name
            .replace(/\.zip$/i, '')
            .replace(/_\d{4}-\d{2}-\d{2}$/i, '')
            .replace(/[-_]+/g, ' ')
            .trim();
        if (inferredName) setName(`${inferredName} (Imported)`);
    };

    const handleSubmit = async () => {
        if (!name.trim() || (mode === 'import' && !archiveFile)) return;

        setLoading(true);
        setError('');

        try {
            const importing = !isEdit && mode === 'import';
            if (importing && archiveFile) {
                setProgress(0);
                setProgressMessage('Uploading project archive...');
                const jobId = await uploadProjectArchive(archiveFile, name.trim(), (uploadProgress) => {
                    setProgress(Math.round(uploadProgress * 0.25));
                    setProgressMessage(`Uploading project archive... ${uploadProgress}%`);
                });
                await waitForProjectTransferJob(jobId, (job) => {
                    setProgress(25 + Math.round(job.progress * 0.75));
                    setProgressMessage(job.message);
                });
            } else {
                const url = isEdit ? `/api/admin/projects/${initialData?.id}` : '/api/admin/projects';
                const response = await fetch(url, {
                    method: isEdit ? 'PUT' : 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name, description }),
                });
                const data = await response.json();
                if (!response.ok || !data.success) throw new Error(data.error || 'Operation failed');
            }

            onSuccess();
            onClose();
        } catch (err) {
            setError(err instanceof Error ? err.message : `Failed to ${isEdit ? 'update' : mode === 'import' ? 'import' : 'create'} project`);
        } finally {
            setLoading(false);
        }
    };

    return (
        <Modal
            isOpen={open}
            onClose={() => { if (!loading) onClose(); }}
            title={isEdit ? 'Edit project' : 'New project'}
            description={!isEdit && mode === 'import' ? 'Import a project from a Sheet Connect ZIP file.' : undefined}
            icon={mode === 'import' && !isEdit ? <Upload className="h-5 w-5" /> : <FolderPlus className="h-5 w-5" />}
            footer={
                <>
                    <ModalButtonSecondary onClick={onClose} disabled={loading}>
                        Cancel
                    </ModalButtonSecondary>
                    <ModalButtonPrimary
                        onClick={handleSubmit}
                        disabled={loading || !name.trim() || (mode === 'import' && !archiveFile)}
                        loading={loading}
                        loadingText={isEdit ? 'Updating...' : mode === 'import' ? 'Importing...' : 'Creating...'}
                    >
                        {isEdit ? 'Update Project' : mode === 'import' ? 'Import Project' : 'Create Project'}
                    </ModalButtonPrimary>
                </>
            }
        >
            <ModalFields>
                {error && <ModalError>{error}</ModalError>}

                {!isEdit && (
                    <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-background p-0.5">
                        <button
                            type="button"
                            onClick={() => setMode('blank')}
                            aria-pressed={mode === 'blank'}
                            className="min-h-8 rounded border border-transparent px-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-pressed:border-primary-line aria-pressed:bg-primary-soft aria-pressed:text-primary"
                        >
                            Blank project
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode('import')}
                            aria-pressed={mode === 'import'}
                            className="min-h-8 rounded border border-transparent px-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-pressed:border-primary-line aria-pressed:bg-primary-soft aria-pressed:text-primary"
                        >
                            Import project
                        </button>
                    </div>
                )}

                {!isEdit && mode === 'import' && (
                    <ModalField>
                        <ModalLabel htmlFor="project-import-file" required>Project Export File</ModalLabel>
                        <label
                            htmlFor="project-import-file"
                            className="flex cursor-pointer items-center gap-3 rounded-md border border-dashed border-input bg-background p-3 transition-colors hover:border-primary hover:bg-primary-soft"
                        >
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-card text-primary shadow-sm">
                                <FileArchive className="h-5 w-5" />
                            </span>
                            <span className="min-w-0">
                                <span className="block truncate text-sm font-medium text-slate-800">{fileName || 'Choose SheetConnect project ZIP'}</span>
                                <span className="block text-xs text-slate-500">Included media is restored under this new project. Team members are excluded.</span>
                            </span>
                        </label>
                        <input
                            id="project-import-file"
                            type="file"
                            accept=".zip,application/zip"
                            className="sr-only"
                            onChange={(event) => handleFileChange(event.target.files?.[0])}
                        />
                    </ModalField>
                )}

                {!isEdit && mode === 'import' && loading && (
                    <div className="rounded-xl border border-red-100 bg-red-50/40 p-3">
                        <div className="mb-2 flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-700">{progressMessage || 'Preparing import...'}</span>
                            <span className="text-slate-500">{Math.round(progress)}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-red-100">
                            <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${progress}%` }} />
                        </div>
                    </div>
                )}

                <ModalField>
                    <ModalLabel htmlFor="name" required>Project name</ModalLabel>
                    <input
                        id="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={mode === 'import' ? 'Imported project name' : 'e.g. Wedding Season 2025'}
                        aria-required="true"
                        data-dialog-initial-focus
                        className="premium-input"
                    />
                </ModalField>

                {(isEdit || mode === 'blank') && <ModalField>
                    <ModalLabel htmlFor="description">Description</ModalLabel>
                    <textarea
                        id="description"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="What is this workbook for?"
                        rows={2}
                        className="premium-input h-auto min-h-16 resize-none py-2 sm:resize-y"
                    />
                </ModalField>}
            </ModalFields>
        </Modal>
    );
}
