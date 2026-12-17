'use client';

import { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { ActionFormPreview, type ActionFormSubmitSuccessPayload } from '../ActionForm';
import { ActionWorkflow } from './AssignedWorkflowCard';

interface FormViewerModalProps {
    open: boolean;
    onClose: () => void;
    workflow: ActionWorkflow;
    projectId?: string;
    taskId?: string;
    rowId?: string;
    rowData?: Record<string, any> | null;
    onSubmitSuccess?: (payload?: ActionFormSubmitSuccessPayload) => void;
}

export default function FormViewerModal({
    open,
    onClose,
    workflow,
    projectId,
    taskId,
    rowId,
    rowData,
    onSubmitSuccess,
    readOnly = true // Default to read-only, but allow override
}: FormViewerModalProps & { readOnly?: boolean }) {
    const [fetchedRowState, setFetchedRowState] = useState<{
        key: string;
        data: Record<string, any> | null;
        error: string | null;
    } | null>(null);
    const requestKey = rowId ? `${rowId}:${taskId || ''}:${workflow?.id || ''}` : null;
    const fetchedRowData = requestKey && fetchedRowState?.key === requestKey ? fetchedRowState.data : null;
    const rowDataError = requestKey && fetchedRowState?.key === requestKey ? fetchedRowState.error : null;
    const resolvedRowData = rowData || fetchedRowData || null;
    const isLoadingInitialFormData = open && !rowData && !!requestKey && fetchedRowState?.key !== requestKey;

    useEffect(() => {
        if (!open || rowData || !rowId || !requestKey) {
            return;
        }

        if (fetchedRowState?.key === requestKey) {
            return;
        }

        const controller = new AbortController();
        let isActive = true;

        const params = new URLSearchParams();
        if (taskId) params.set('taskId', taskId);
        if (workflow?.id) params.set('workflowId', workflow.id);

        void fetch(`/api/admin/sheet/row/${rowId}${params.toString() ? `?${params.toString()}` : ''}`, {
            credentials: 'include',
            signal: controller.signal,
        })
            .then(async (response) => {
                const data = await response.json().catch(() => null);

                if (!response.ok || !data?.success) {
                    throw new Error(data?.error || 'Failed to load row data');
                }

                if (!isActive) {
                    return;
                }

                setFetchedRowState({
                    key: requestKey,
                    data: (data.data?.data as Record<string, any>) || null,
                    error: null,
                });
            })
            .catch((error) => {
                if (!isActive || controller.signal.aborted) {
                    return;
                }

                console.error('Failed to load submitted entry row data:', error);
                setFetchedRowState({
                    key: requestKey,
                    data: null,
                    error: error instanceof Error ? error.message : 'Failed to load row data',
                });
            });

        return () => {
            isActive = false;
            controller.abort();
        };
    }, [open, rowData, rowId, requestKey, taskId, workflow?.id, fetchedRowState?.key]);

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            title={workflow.name}
            hideHeader={true}
            size="2xl"
            className="bg-transparent shadow-none border-0 h-[85vh] p-0"
            noPadding={true}
        >
            {rowDataError ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 rounded-2xl bg-card px-6 py-10 text-center">
                    <p className="text-sm font-medium text-slate-900">Unable to load this submission.</p>
                    <p className="max-w-md text-sm text-slate-600">{rowDataError}</p>
                    <button
                        onClick={onClose}
                        className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                    >
                        Close
                    </button>
                </div>
            ) : (
                <ActionFormPreview
                    workflow={workflow}
                    projectId={projectId}
                    readOnly={readOnly}
                    loadingExistingRowData={isLoadingInitialFormData}
                    onSubmitSuccess={onSubmitSuccess || onClose}
                    hideRequiredToggle={true}
                    disableDrag={true}
                    taskId={taskId}
                    rowId={rowId}
                    existingRowData={resolvedRowData}
                    onCancel={onClose}
                />
            )}
        </Modal>
    );
}
