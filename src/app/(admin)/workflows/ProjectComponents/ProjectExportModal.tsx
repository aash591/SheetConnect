'use client';

import { useState } from 'react';
import { BarChart3, Database, Download, LayoutTemplate, Paperclip, Sheet, Users } from 'lucide-react';
import {
    Modal,
    ModalButtonPrimary,
    ModalButtonSecondary,
    ModalError,
} from '@/components/ui/Modal';
import {
    DEFAULT_PROJECT_TRANSFER_OPTIONS,
    type ProjectTransferOptions,
} from '@/lib/project-transfer-types';

interface ProjectExportModalProps {
    open: boolean;
    projectName?: string;
    loading: boolean;
    progress: number;
    progressMessage: string;
    onClose: () => void;
    onExport: (options: ProjectTransferOptions) => Promise<void>;
}

const EXPORT_ITEMS = [
    { key: 'sheetStructure', label: 'Sheet structure', description: 'Sheets, columns, layout and formatting', icon: Sheet },
    { key: 'actionStructure', label: 'Action structure', description: 'Actions, forms and their configuration', icon: LayoutTemplate },
    { key: 'teamStructure', label: 'Team structure', description: 'Teams and permissions; members are excluded', icon: Users },
    { key: 'charts', label: 'Charts', description: 'Chart definitions, filters and dashboard settings', icon: BarChart3 },
    { key: 'data', label: 'Data', description: 'Rows, sparse cells and formulas; old attachment links are removed', icon: Database },
    { key: 'attachments', label: 'Attachment media', description: 'Include the actual files and rebuild their links during import', icon: Paperclip },
] as const;

export default function ProjectExportModal({
    open,
    projectName,
    loading,
    progress,
    progressMessage,
    onClose,
    onExport,
}: ProjectExportModalProps) {
    const [options, setOptions] = useState<ProjectTransferOptions>({ ...DEFAULT_PROJECT_TRANSFER_OPTIONS });
    const [error, setError] = useState('');

    const handleClose = () => {
        setOptions({ ...DEFAULT_PROJECT_TRANSFER_OPTIONS });
        setError('');
        onClose();
    };

    const updateOption = (key: keyof ProjectTransferOptions, checked: boolean) => {
        setOptions((previous) => {
            const next = { ...previous, [key]: checked };
            if (checked && (key === 'actionStructure' || key === 'charts' || key === 'data' || key === 'attachments')) {
                next.sheetStructure = true;
            }
            if (checked && key === 'attachments') next.data = true;
            if (!checked && key === 'data') next.attachments = false;
            if (!checked && key === 'sheetStructure') {
                next.actionStructure = false;
                next.charts = false;
                next.data = false;
                next.attachments = false;
            }
            return next;
        });
    };

    const handleExport = async () => {
        if (!Object.values(options).some(Boolean)) {
            setError('Select at least one item to export.');
            return;
        }
        setError('');
        try {
            await onExport(options);
            setOptions({ ...DEFAULT_PROJECT_TRANSFER_OPTIONS });
        } catch (exportError) {
            setError(exportError instanceof Error ? exportError.message : 'Failed to export project');
        }
    };

    return (
        <Modal
            isOpen={open}
            onClose={handleClose}
            title="Export project"
            description={projectName ? `Choose what to include from ${projectName}.` : 'Choose what to include.'}
            icon={<Download className="h-5 w-5" />}
            size="lg"
            footer={
                <>
                    <ModalButtonSecondary onClick={handleClose} disabled={loading}>Cancel</ModalButtonSecondary>
                    <ModalButtonPrimary onClick={handleExport} loading={loading} loadingText="Exporting...">
                        Export project
                    </ModalButtonPrimary>
                </>
            }
        >
            <div className="space-y-3">
                {error && <ModalError>{error}</ModalError>}
                {EXPORT_ITEMS.map(({ key, label, description, icon: Icon }) => (
                    <label
                        key={key}
                        className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3.5 transition-colors hover:border-red-200 hover:bg-red-50/30"
                    >
                        <input
                            type="checkbox"
                            checked={options[key]}
                            onChange={(event) => updateOption(key, event.target.checked)}
                            className="mt-1 h-4 w-4 accent-primary"
                        />
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                            <Icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0">
                            <span className="block text-sm font-semibold text-slate-900">{label}</span>
                            <span className="block text-xs text-slate-500">{description}</span>
                        </span>
                    </label>
                ))}
                {loading && (
                    <div className="rounded-xl border border-red-100 bg-red-50/40 p-3">
                        <div className="mb-2 flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-700">{progressMessage || 'Preparing export...'}</span>
                            <span className="text-slate-500">{Math.round(progress)}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-red-100">
                            <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${progress}%` }} />
                        </div>
                    </div>
                )}
                <p className="px-1 text-xs text-slate-500">
                    Old attachment links are always removed. Selecting Attachment media embeds the files so new links can be created during import.
                </p>
            </div>
        </Modal>
    );
}
