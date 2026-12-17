'use client';

import { CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Modal, ModalButtonPrimary } from '@/components/ui/Modal';
import type { ActionFormSubmittedField } from '../ActionForm';
import { AttachmentViewer } from '../FormFields/AttachmentViewer';

interface SubmissionSuccessModalProps {
    open: boolean;
    onClose: () => void;
    submittedFields?: ActionFormSubmittedField[];
    title?: string;
    description?: string;
    emptyMessage?: string;
}

export default function SubmissionSuccessModal({
    open,
    onClose,
    submittedFields = [],
    title = 'Submission Successful',
    description = 'Your response has been submitted.',
    emptyMessage = 'Submission completed successfully.',
}: SubmissionSuccessModalProps) {
    const isAttachmentField = (entry: ActionFormSubmittedField) =>
        entry.dataType?.toLowerCase() === 'attachment';

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            title={title}
            description={description}
            icon={<CheckCircle2 className="w-5 h-5" />}
            size="lg"
            footer={
                <ModalButtonPrimary onClick={onClose} className="w-full sm:w-auto">
                    Done
                </ModalButtonPrimary>
            }
        >
            {submittedFields.length === 0 ? (
                <p className="text-sm text-slate-600">{emptyMessage}</p>
            ) : (
                <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50">
                    {submittedFields.map((entry, index) => (
                        <div
                            key={`${entry.label}-${index}`}
                            className={cn(
                                "px-4 py-3",
                                index < submittedFields.length - 1 && "border-b border-slate-200"
                            )}
                        >
                            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                                {entry.label}
                            </p>
                            {isAttachmentField(entry) ? (
                                <div className="mt-1">
                                    {entry.attachmentUrl || entry.value ? (
                                        <AttachmentViewer
                                            value={entry.attachmentUrl || entry.value}
                                            className="bg-card"
                                        />
                                    ) : (
                                        <p className="text-sm text-slate-900 break-words">Attachment uploaded</p>
                                    )}
                                </div>
                            ) : (
                                <p className="text-sm text-slate-900 break-words mt-1">
                                    {entry.value}
                                </p>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </Modal>
    );
}
