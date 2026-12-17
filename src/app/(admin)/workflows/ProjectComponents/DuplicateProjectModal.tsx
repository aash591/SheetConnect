'use client';

import { Copy, Database, Layers3, Loader2 } from 'lucide-react';
import { Modal, ModalButtonPrimary, ModalButtonSecondary, ModalField, ModalFields } from '@/components/ui/Modal';
import { cn } from '@/lib/utils';

type DuplicateProjectMode = 'withData' | 'structureOnly';

interface ProjectLike {
    id: string;
    name: string;
}

interface DuplicateProjectModalProps {
    open: boolean;
    project: ProjectLike | null;
    mode: DuplicateProjectMode;
    loading?: boolean;
    onModeChange: (mode: DuplicateProjectMode) => void;
    onClose: () => void;
    onConfirm: () => void;
}

const options: Array<{
    mode: DuplicateProjectMode;
    title: string;
    description: string;
    icon: typeof Database;
}> = [
    {
        mode: 'withData',
        title: 'With data',
        description: 'Copies sheets, columns, charts, and action configs with all row data. Team setup and assignments are reset.',
        icon: Database,
    },
    {
        mode: 'structureOnly',
        title: 'Without data',
        description: 'Copies sheets, columns, charts, and action configs only. Team setup, assignments, and row data are skipped.',
        icon: Layers3,
    },
];

export default function DuplicateProjectModal({
    open,
    project,
    mode,
    loading = false,
    onModeChange,
    onClose,
    onConfirm,
}: DuplicateProjectModalProps) {
    return (
        <Modal
            isOpen={open}
            onClose={() => {
                if (!loading) {
                    onClose();
                }
            }}
            title="Duplicate Project"
            description={project ? `Choose how to duplicate "${project.name}".` : 'Choose how to duplicate this project.'}
            icon={<Copy className="h-5 w-5" />}
            size="lg"
            footer={
                <>
                    <ModalButtonSecondary onClick={onClose} disabled={loading} className="flex-1 sm:flex-none">
                        Cancel
                    </ModalButtonSecondary>
                    <ModalButtonPrimary
                        onClick={onConfirm}
                        disabled={!project}
                        loading={loading}
                        loadingText="Duplicating..."
                        className="flex-1 sm:flex-none"
                    >
                        Duplicate
                    </ModalButtonPrimary>
                </>
            }
        >
            <ModalFields>
                <ModalField className="space-y-3">
                    {options.map((option) => {
                        const Icon = option.icon;
                        const isSelected = mode === option.mode;

                        return (
                            <button
                                key={option.mode}
                                type="button"
                                onClick={() => onModeChange(option.mode)}
                                disabled={loading}
                                className={cn(
                                    'w-full rounded-2xl border p-4 text-left transition-all',
                                    isSelected
                                        ? 'border-primary bg-primary-soft/60 shadow-sm'
                                        : 'border-slate-200 bg-card hover:border-slate-300 hover:bg-slate-50',
                                    loading && 'cursor-not-allowed opacity-70'
                                )}
                            >
                                <div className="flex items-start gap-3">
                                    <div
                                        className={cn(
                                            'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                                            isSelected ? 'bg-primary text-primary-foreground' : 'bg-slate-100 text-slate-600'
                                        )}
                                    >
                                        <Icon className="h-5 w-5" />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="text-sm font-semibold text-slate-900">{option.title}</div>
                                        <div className="mt-1 text-sm text-slate-500">{option.description}</div>
                                    </div>
                                </div>
                            </button>
                        );
                    })}
                </ModalField>

                {loading && (
                    <div className="rounded-2xl border border-red-100 bg-red-50/70 px-4 py-3">
                        <div className="flex items-center gap-2 text-sm font-medium text-primary">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Duplicating project...
                        </div>
                        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-red-100">
                            <div className="duplicate-progress-indeterminate h-full w-[38%] rounded-full bg-primary" />
                        </div>
                        <style jsx>{`
                            .duplicate-progress-indeterminate {
                                animation: duplicate-progress-slide 1.15s cubic-bezier(0.4, 0, 0.2, 1) infinite;
                            }

                            @keyframes duplicate-progress-slide {
                                0% {
                                    transform: translateX(-120%);
                                }
                                100% {
                                    transform: translateX(320%);
                                }
                            }
                        `}</style>
                    </div>
                )}
            </ModalFields>
        </Modal>
    );
}
