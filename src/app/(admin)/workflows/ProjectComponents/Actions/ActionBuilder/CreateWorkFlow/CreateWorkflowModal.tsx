'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { ArrowLeft, Bell, Eye, FileText, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';

import { ActionFormPreview } from '../../ActionForm';
import { NotificationActionConfig, defaultNotificationConfig } from '../NotificationActionConfig';
import type { NotificationConfig } from '../NotificationActionConfig';
import type { ActionType } from '../ActionTypeSelector';
import TableSelector from '../TableSelector';
import type { FormField } from '../../FormFields/types';
import { FieldList, NEW_FIELD_ID, toBuilderColumn } from './FieldList';
import type { ColumnEditorHandle } from './ColumnEditor';
import { deleteColumn } from '@workflows/grid/UniverSheet/api';
import type { SheetColumn } from '@workflows/grid/UniverSheet/types';
import { PermissionsPanel, SettingsPanel } from './SettingsPanel';
import { jiggle } from './jiggle';
import type { ActionSettings } from './SettingsPanel';

interface ActionWorkflow {
    id: string;
    name: string;
    description?: string | null;
    tableId: string | null;
    tableName: string | null;
    assignedTeamId: string | null;
    teamName: string | null;
    stageNumber: number | null;
    isActive: boolean;
    canCreate: boolean;
    canRead: boolean;
    canUpdate: boolean;
    canDelete: boolean;
    formConfig: any;
    createdAt: string;
    updatedAt: string;
}

interface CreateWorkflowModalProps {
    projectId?: string;
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    workflow?: ActionWorkflow | null;
}

/** Auto-updates a column when the form is submitted. Not editable here, but kept on save. */
interface OnSubmitActions {
    updateColumn?: {
        columnId: string;
        value: string;
    };
}

interface Draft extends ActionSettings {
    actionType: ActionType;
    name: string;
    description: string;
    /** One sheet: the trigger watches it and form responses are saved to it. */
    sheetId: string;
    fields: FormField[];
    notification: NotificationConfig;
    onSubmitActions: OnSubmitActions;
    /** The saved config, so keys this editor doesn't manage survive a save. */
    savedConfig: Record<string, unknown>;
}

type Tab = 'build' | 'settings' | 'permissions';

interface Problem {
    message: string;
    tab: Tab;
    elementId?: string;
}

const emptyDraft = (): Draft => ({
    actionType: 'form',
    name: '',
    description: '',
    sheetId: '',
    fields: [],
    notification: defaultNotificationConfig,
    triggerType: 'row_created',
    fieldChangedConfig: null,
    dueDateConfig: null,
    assignments: { teamIds: [], memberIds: [] },
    allowEditAfterSubmit: false,
    allowTeamMemberEdit: false,
    onSubmitActions: {},
    savedConfig: {},
});

const draftFromWorkflow = (workflow: ActionWorkflow): Draft => {
    const config = (workflow.formConfig || {}) as any;
    const actionType: ActionType = config.actionType || 'form';
    const triggerType = config.trigger?.type || 'row_created';
    // The trigger only fires when its sheet matches the destination sheet, so there is one.
    const sheetId = (triggerType !== 'none' && config.trigger?.tableId) || workflow.tableId || config.trigger?.tableId || '';

    let assignments = { teamIds: [] as string[], memberIds: [] as string[] };
    if (config.assignments && (config.assignments.teamIds || config.assignments.memberIds)) {
        assignments = {
            teamIds: config.assignments.teamIds || [],
            memberIds: config.assignments.memberIds || [],
        };
    } else if (workflow.assignedTeamId) {
        // Actions saved before multi-assignment only have a single team.
        assignments = { teamIds: [workflow.assignedTeamId], memberIds: [] };
    }

    return {
        actionType,
        name: workflow.name || '',
        description: workflow.description || '',
        sheetId,
        // Type and choices are read from the sheet column, not from the saved config.
        fields: (config.fields || []).map((field: any) => ({
            columnId: field.columnId || field.id || '',
            columnName: '',
            dataType: '',
            required: field.required || false,
            mode: field.mode || 'editable',
            label: field.label,
            showIf: field.showIf,
            cardDisplay: field.cardDisplay,
        })),
        notification: (actionType === 'notification' && config.notification) || defaultNotificationConfig,
        triggerType,
        fieldChangedConfig: config.trigger?.fieldChangedConfig || null,
        dueDateConfig: config.dueDateConfig || null,
        assignments,
        allowEditAfterSubmit: config.allowEditAfterSubmit ?? false,
        allowTeamMemberEdit: config.allowTeamMemberEdit ?? false,
        onSubmitActions: config.onSubmitActions || {},
        savedConfig: config,
    };
};

/** Only the column reference and per-field choices are saved. */
const toSavedFields = (fields: FormField[]) => fields.map(field => {
    const viewOnly = field.mode === 'readonly';
    return {
        columnId: field.columnId,
        required: viewOnly ? false : field.required,
        mode: field.mode || 'editable',
        label: field.label?.trim() || undefined,
        cardDisplay: field.cardDisplay,
        showIf: viewOnly ? undefined : field.showIf,
    };
});

const buildFormConfig = (draft: Draft) => {
    const { notification: _savedNotification, ...savedConfig } = draft.savedConfig;
    return {
        ...savedConfig,
        ...(draft.actionType === 'form'
            ? { actionType: 'form', fields: toSavedFields(draft.fields) }
            : { actionType: 'notification', notification: draft.notification, fields: [] }),
        trigger: {
            type: draft.triggerType,
            tableId: draft.triggerType !== 'none' ? draft.sheetId : null,
            fieldChangedConfig: draft.triggerType === 'field_changed' ? draft.fieldChangedConfig : null,
        },
        // Independent of the trigger: the trigger creates the card, this only decides when it reads as due.
        dueDateConfig: draft.dueDateConfig?.sourceColumnId ? draft.dueDateConfig : null,
        assignments: draft.assignments,
        allowEditAfterSubmit: draft.allowEditAfterSubmit,
        allowTeamMemberEdit: draft.allowEditAfterSubmit ? draft.allowTeamMemberEdit : false,
        onSubmitActions: draft.onSubmitActions?.updateColumn?.columnId ? draft.onSubmitActions : undefined,
    };
};

const findProblem = (draft: Draft, columnIds: Set<string>): Problem | null => {
    if (!draft.sheetId) {
        return { message: 'Choose a sheet.', tab: 'build', elementId: 'action-sheet' };
    }
    if (!draft.name.trim()) {
        return { message: 'Give the action a name.', tab: 'build', elementId: 'action-name' };
    }
    if (draft.actionType === 'form') {
        if (draft.fields.length === 0) {
            return { message: 'Add at least one field.', tab: 'build' };
        }
        const missing = draft.fields.find(f => !columnIds.has(f.columnId));
        if (missing) {
            return { message: 'A field points to a column that is not in this sheet.', tab: 'build', elementId: `question-${missing.columnId}` };
        }
        const viewOnly = draft.triggerType === 'none' && draft.fields.find(f => f.mode === 'readonly');
        if (viewOnly) {
            return { message: 'Manual actions cannot have view-only fields.', tab: 'build', elementId: `question-${viewOnly.columnId}` };
        }
    } else {
        if (!draft.notification.title.trim()) {
            return { message: 'Notification title is required.', tab: 'build', elementId: 'action-notification' };
        }
        if (!draft.notification.message.trim()) {
            return { message: 'Notification message is required.', tab: 'build', elementId: 'action-notification' };
        }
    }
    if (draft.triggerType === 'field_changed' && !draft.fieldChangedConfig?.columnId) {
        return { message: 'Choose which column the trigger should watch.', tab: 'settings', elementId: 'settings-trigger' };
    }
    return null;
};

export default function CreateWorkflowModal({ projectId, open, onClose, onSuccess, workflow }: CreateWorkflowModalProps) {
    const [draft, setDraft] = useState<Draft>(emptyDraft);
    // What was loaded, to tell whether closing would throw work away.
    const [pristine, setPristine] = useState('');
    // Held in state so the title doesn't change during the close animation.
    const [workflowId, setWorkflowId] = useState<string | null>(null);
    const [loadingWorkflow, setLoadingWorkflow] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [tab, setTab] = useState<Tab>('build');
    const [activeField, setActiveField] = useState<string | null>(null);
    const [newFieldRequired, setNewFieldRequired] = useState(false);
    // Changes for every new card, so back-to-back fields each start blank.
    const [newFieldKey, setNewFieldKey] = useState(0);
    // Runs after the open field is saved, once the new state has rendered.
    const [pendingAction, setPendingAction] = useState<'publish' | 'preview' | 'close' | null>(null);
    const [columnToDelete, setColumnToDelete] = useState<string | null>(null);
    const [deletingColumn, setDeletingColumn] = useState(false);
    const editorRef = useRef<ColumnEditorHandle>(null);
    const [showPreview, setShowPreview] = useState(false);
    const [confirmDiscard, setConfirmDiscard] = useState(false);
    const [pendingSheetId, setPendingSheetId] = useState<string | null>(null);
    const [sheet, setSheet] = useState<{ id: string; columns: any[]; failed: boolean }>({ id: '', columns: [], failed: false });
    const [columnsRequest, setColumnsRequest] = useState(0);
    const scrollRef = useRef<HTMLDivElement>(null);

    const isEditMode = !!workflowId;
    const isDirty = !loadingWorkflow && JSON.stringify(draft) !== pristine;
    const update = (patch: Partial<Draft>) => {
        setDraft(current => ({ ...current, ...patch }));
        setError('');
    };

    const load = (next: Draft) => {
        setDraft(next);
        setPristine(JSON.stringify(next));
    };

    useEffect(() => {
        if (!open) return;
        let cancelled = false;

        setWorkflowId(workflow?.id || null);
        setError('');
        setTab('build');
        setActiveField(null);
        setNewFieldRequired(false);
        setPendingAction(null);
        setColumnToDelete(null);
        setDeletingColumn(false);
        setShowPreview(false);
        setConfirmDiscard(false);
        setPendingSheetId(null);
        setSaving(false);
        setColumnsRequest(n => n + 1);

        if (!workflow) {
            load(emptyDraft());
            setLoadingWorkflow(false);
            return;
        }

        // Edit the latest saved version, falling back to what the list already has.
        setLoadingWorkflow(true);
        (async () => {
            let latest: ActionWorkflow = workflow;
            try {
                const response = await fetch(`/api/admin/projects/${projectId}/workflows/${workflow.id}`, {
                    credentials: 'include',
                });
                const data = await response.json();
                if (data.success && data.data) latest = data.data;
            } catch (err) {
                console.error('Failed to fetch workflow:', err);
            }
            if (cancelled) return;
            load(draftFromWorkflow(latest));
            setLoadingWorkflow(false);
        })();

        return () => { cancelled = true; };
    }, [open, workflow?.id, projectId]);

    useEffect(() => {
        const sheetId = draft.sheetId;
        if (!open || !projectId || !sheetId) return;
        let cancelled = false;
        setSheet({ id: '', columns: [], failed: false });

        (async () => {
            try {
                const response = await fetch(`/api/admin/projects/${projectId}/tables/${sheetId}/columns`, {
                    credentials: 'include',
                });
                const data = await response.json();
                if (cancelled) return;
                const ok = !!(data.success && data.data);
                setSheet({ id: sheetId, columns: ok ? data.data : [], failed: !ok });
            } catch (err) {
                console.error('Failed to fetch columns:', err);
                if (!cancelled) setSheet({ id: sheetId, columns: [], failed: true });
            }
        })();

        return () => { cancelled = true; };
    }, [open, projectId, draft.sheetId, columnsRequest]);

    useEffect(() => {
        if (!open || !isDirty) return;
        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [open, isDirty]);

    const columnsReady = !!draft.sheetId && sheet.id === draft.sheetId && !sheet.failed;
    const columnsFailed = !!draft.sheetId && sheet.id === draft.sheetId && sheet.failed;
    const sheetColumns = columnsReady ? sheet.columns : [];
    const builderColumns = useMemo(() => (columnsReady ? sheet.columns.map(toBuilderColumn) : []), [columnsReady, sheet]);

    // Kept stable so the preview doesn't reset its answers on every render.
    const previewWorkflow = useMemo(() => ({
        id: '',
        name: draft.name.trim() || 'Untitled action',
        description: draft.description.trim() || null,
        tableId: draft.sheetId,
        tableName: null,
        teamName: null,
        stageNumber: 1,
        isActive: true,
        canCreate: false,
        canRead: true,
        canUpdate: false,
        canDelete: false,
        formConfig: { fields: toSavedFields(draft.fields) as any[] },
    }), [draft.name, draft.description, draft.sheetId, draft.fields]);

    const selectSheet = (sheetId: string) => {
        update({ sheetId, fields: [], fieldChangedConfig: null, dueDateConfig: null, onSubmitActions: {} });
        setActiveField(null);
        setPendingSheetId(null);
    };

    /** Saves the open field card to the sheet. False means it needs fixing first. */
    const commitField = async () => (editorRef.current ? editorRef.current.commit() : true);

    const activateField = async (id: string | null) => {
        // "Add field" on an open new card saves it and starts the next one.
        if (id === activeField && id !== NEW_FIELD_ID) return;
        if (!(await commitField())) return;
        if (id === NEW_FIELD_ID) {
            setNewFieldRequired(false);
            setNewFieldKey(key => key + 1);
        }
        setActiveField(id);
    };

    /**
     * Pressing the empty space around the cards saves and closes the open one. Only
     * direct hits count, so presses inside cards, menus and dialogs are ignored.
     */
    const handleBackgroundPress = (event: React.MouseEvent<HTMLDivElement>) => {
        if (!activeField || event.button !== 0 || event.target !== event.currentTarget) return;
        // Dragging the scrollbar also targets the scroll area.
        if (event.nativeEvent.offsetX >= event.currentTarget.clientWidth) return;
        // Wait for the focused input to blur first: a typed option is only added on blur.
        setTimeout(() => activateField(null), 0);
    };

    /** Saves and closes any open card before doing something else. */
    const afterSavingField = async (then: () => void) => {
        if (!(await commitField())) return;
        setActiveField(null);
        then();
    };

    // Fields and column settings belong to one sheet, so ask before dropping them.
    const requestSheet = (sheetId: string) => {
        if (sheetId === draft.sheetId) return;
        const hasColumnWork = draft.fields.length > 0
            || activeField === NEW_FIELD_ID
            || !!draft.fieldChangedConfig
            || !!draft.dueDateConfig
            || !!draft.onSubmitActions?.updateColumn;
        afterSavingField(() => {
            if (hasColumnWork) setPendingSheetId(sheetId);
            else selectSheet(sheetId);
        });
    };

    const selectActionType = (actionType: ActionType) => {
        if (actionType === draft.actionType) return;
        // Notifications are event-driven, so a manual trigger doesn't apply.
        afterSavingField(() => update(actionType === 'notification' && draft.triggerType === 'none'
            ? { actionType, triggerType: 'row_created' }
            : { actionType }));
    };

    const selectTab = (next: Tab) => {
        if (next === tab) return;
        afterSavingField(() => {
            setTab(next);
            scrollRef.current?.scrollTo({ top: 0 });
        });
    };

    const handleNewFieldCreated = (column: SheetColumn) => {
        setSheet(current => ({ ...current, columns: [...current.columns, column] }));
        setDraft(current => ({
            ...current,
            fields: [...current.fields, {
                columnId: column.id,
                columnName: column.displayName || column.columnName,
                dataType: column.dataType,
                required: newFieldRequired,
                mode: 'editable',
            }],
        }));
        setActiveField(active => (active === NEW_FIELD_ID ? null : active));
        setError('');
    };

    /** Forgets rules and settings that read a column whose values or type are gone. */
    const withoutColumnReferences = (current: Draft, columnId: string): Draft => ({
        ...current,
        fields: current.fields.map(f => (f.showIf?.fieldId === columnId ? { ...f, showIf: undefined } : f)),
        fieldChangedConfig: current.fieldChangedConfig?.columnId === columnId ? null : current.fieldChangedConfig,
        dueDateConfig: current.dueDateConfig?.sourceColumnId === columnId ? null : current.dueDateConfig,
        onSubmitActions: current.onSubmitActions?.updateColumn?.columnId === columnId ? {} : current.onSubmitActions,
    });

    const handleColumnSaved = (column: SheetColumn, typeChanged: boolean) => {
        setSheet(current => ({ ...current, columns: current.columns.map(c => (c.id === column.id ? column : c)) }));
        if (typeChanged) setDraft(current => withoutColumnReferences(current, column.id));
    };

    const handleDeleteColumn = async () => {
        const columnId = columnToDelete;
        if (!projectId || !columnId) return;
        setDeletingColumn(true);
        const deleted = await deleteColumn(projectId, draft.sheetId, columnId);
        setDeletingColumn(false);
        setColumnToDelete(null);
        if (!deleted) {
            setError('The column could not be deleted. Check that you have permission to delete in this sheet.');
            return;
        }
        // The open card belongs to the deleted column, so it is closed without saving.
        setActiveField(null);
        setSheet(current => ({ ...current, columns: current.columns.filter(c => c.id !== columnId) }));
        setDraft(current => withoutColumnReferences(
            { ...current, fields: current.fields.filter(f => f.columnId !== columnId) },
            columnId
        ));
    };

    const requestClose = () => {
        if (saving) return;
        afterSavingField(() => setPendingAction('close'));
    };

    const showProblem = (problem: Problem) => {
        setError(problem.message);
        setTab(problem.tab);
        const questionId = problem.elementId?.startsWith('question-') ? problem.elementId.slice('question-'.length) : null;
        if (questionId) setActiveField(questionId);
        // Wait for the tab to render before scrolling to the problem.
        setTimeout(() => {
            if (!problem.elementId) return;
            const element = document.getElementById(problem.elementId);
            element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            if (element instanceof HTMLInputElement) element.focus({ preventScroll: true });
            jiggle(element);
        }, 50);
    };

    const publish = async () => {
        if (!projectId) {
            setError('Project ID is required');
            return;
        }
        if (draft.actionType === 'form' && draft.sheetId && !columnsReady) {
            setError(columnsFailed ? 'The sheet columns could not be loaded. Retry before publishing.' : 'Still loading the sheet columns.');
            return;
        }
        const problem = findProblem(draft, new Set(builderColumns.map(c => c.id)));
        if (problem) {
            showProblem(problem);
            return;
        }

        setSaving(true);
        setError('');
        const verb = isEditMode ? 'update' : 'create';

        try {
            const body = {
                name: draft.name.trim(),
                description: draft.description.trim() || null,
                tableId: draft.actionType === 'form' ? draft.sheetId : null,
                assignedTeamId: draft.assignments.teamIds[0] || null, // Kept for backward compatibility
                formConfig: buildFormConfig(draft),
            };
            const response = await fetch(
                `/api/admin/projects/${projectId}/workflows${isEditMode ? `/${workflowId}` : ''}`,
                {
                    method: isEditMode ? 'PUT' : 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify(isEditMode ? body : {
                        ...body,
                        stageNumber: 1,
                        canCreate: false,
                        canRead: true,
                        canUpdate: false,
                        canDelete: false,
                        isActive: true,
                    }),
                }
            );
            const data = await response.json();
            if (data.success) {
                onSuccess();
                onClose();
            } else {
                setError(data.error || `Failed to ${verb} action`);
            }
        } catch (err) {
            console.error(`Failed to ${verb} action:`, err);
            setError(`Failed to ${verb} action. Please try again.`);
        } finally {
            setSaving(false);
        }
    };

    useEffect(() => {
        if (!pendingAction) return;
        setPendingAction(null);
        if (pendingAction === 'publish') publish();
        else if (pendingAction === 'preview') setShowPreview(true);
        else if (isDirty) setConfirmDiscard(true);
        else onClose();
    }, [pendingAction]);

    const columnToDeleteName = builderColumns.find(c => c.id === columnToDelete)?.name;

    const tabs: { id: Tab; label: string }[] = [
        { id: 'build', label: draft.actionType === 'form' ? 'Fields' : 'Message' },
        { id: 'settings', label: 'Settings' },
        { id: 'permissions', label: 'Permissions' },
    ];

    return (
        <>
            <Dialog open={open} onOpenChange={(isOpen) => !isOpen && requestClose()} closeOnBackdropClick={false} className="fixed inset-0 max-w-none">
                <div data-action-modal="true" className="flex h-full w-full flex-col bg-background text-foreground">
                    {/* Top bar: one row on wider screens; the tabs wrap below on phones. */}
                    <header className="flex flex-shrink-0 flex-wrap items-center gap-x-2 border-b border-border bg-card px-2 sm:grid sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:px-4">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5">
                            <button
                                type="button"
                                onClick={requestClose}
                                disabled={saving}
                                className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
                                aria-label="Close editor"
                            >
                                <ArrowLeft className="h-4 w-4" />
                            </button>
                            <div className="min-w-0">
                                <DialogTitle className="truncate text-sm font-semibold leading-tight sm:text-base">
                                    {draft.name.trim() || 'Untitled action'}
                                </DialogTitle>
                                <DialogDescription className="truncate text-xs leading-tight text-muted-foreground">
                                    {isEditMode ? 'Editing action' : 'New action'}{isDirty ? ' · Unsaved changes' : ''}
                                </DialogDescription>
                            </div>
                        </div>
                        <nav className="order-last flex w-full justify-center gap-3 sm:order-none sm:w-auto sm:self-stretch sm:gap-6" role="tablist" aria-label="Action editor">
                            {tabs.map(({ id, label }) => (
                                <button
                                    key={id}
                                    type="button"
                                    role="tab"
                                    id={`action-tab-${id}`}
                                    aria-controls="action-editor-panel"
                                    aria-selected={tab === id}
                                    onClick={() => selectTab(id)}
                                    className={cn(
                                        // The matching top border keeps the label centred above the underline.
                                        'border-y-2 border-t-transparent px-2 py-1.5 text-sm font-semibold transition-colors',
                                        tab === id ? 'border-b-primary text-primary' : 'border-b-transparent text-muted-foreground hover:text-foreground'
                                    )}
                                >
                                    {label}
                                </button>
                            ))}
                        </nav>
                        <div className="flex flex-shrink-0 items-center gap-2 py-1.5 sm:justify-self-end">
                            {draft.actionType === 'form' && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => afterSavingField(() => setPendingAction('preview'))}
                                    disabled={loadingWorkflow || !columnsReady || (draft.fields.length === 0 && activeField !== NEW_FIELD_ID)}
                                    className="h-8 gap-1.5 border-border bg-card px-2.5 text-xs text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring focus-visible:ring-0 focus-visible:ring-offset-0"
                                    aria-label="Preview form"
                                >
                                    <Eye className="hidden size-3.5 sm:block" aria-hidden="true" />
                                    Preview
                                </Button>
                            )}
                            <Button
                                type="button"
                                onClick={() => afterSavingField(() => setPendingAction('publish'))}
                                disabled={saving || loadingWorkflow || (isEditMode && !isDirty && !activeField)}
                                className="h-8 px-3 text-xs focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring focus-visible:ring-0 focus-visible:ring-offset-0 disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
                            >
                                {saving ? (
                                    <span className="popup-button-loading">
                                        <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
                                        {isEditMode ? 'Saving...' : 'Publishing...'}
                                    </span>
                                ) : (
                                    isEditMode ? 'Save' : 'Publish'
                                )}
                            </Button>
                        </div>
                    </header>

                    {error && (
                        <div role="alert" className="flex-shrink-0 border-b border-destructive/20 bg-destructive/10 px-4 py-2 text-center text-sm font-medium text-status-red">
                            {error}
                        </div>
                    )}

                    <div ref={scrollRef} onMouseDown={handleBackgroundPress} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-3 sm:px-5 sm:py-4">
                        <div id="action-editor-panel" role="tabpanel" aria-labelledby={`action-tab-${tab}`} onMouseDown={handleBackgroundPress} className="mx-auto w-full max-w-3xl space-y-3 pb-8">
                            {loadingWorkflow ? (
                                <div className="flex flex-col items-center gap-3 py-20">
                                    <Loader2 className="h-6 w-6 motion-safe:animate-spin text-primary" />
                                    <p role="status" className="text-sm text-muted-foreground">Loading action...</p>
                                </div>
                            ) : tab === 'settings' ? (
                                <SettingsPanel
                                    projectId={projectId}
                                    actionType={draft.actionType}
                                    sheetId={draft.sheetId}
                                    sheetColumns={sheetColumns}
                                    settings={draft}
                                    onChange={update}
                                />
                            ) : tab === 'permissions' ? (
                                <PermissionsPanel
                                    projectId={projectId}
                                    actionType={draft.actionType}
                                    settings={draft}
                                    onChange={update}
                                />
                            ) : (
                                <>
                                    <div className="rounded-lg border border-border bg-card">
                                        <div id="action-sheet" className="border-b border-border px-3 py-2.5 sm:px-4">
                                            <TableSelector
                                                projectId={projectId}
                                                value={draft.sheetId}
                                                onValueChange={requestSheet}
                                                required
                                                label={draft.actionType === 'form' ? 'Sheet' : 'Sheet to watch'}
                                                helpText={draft.actionType === 'form'
                                                    ? 'The trigger watches this sheet. Form responses are saved here.'
                                                    : undefined}
                                                className="[&_button#table-selector]:h-9 [&_button#table-selector]:rounded-md [&_button#table-selector]:border-input [&_button#table-selector:focus-visible]:outline [&_button#table-selector:focus-visible]:outline-1 [&_button#table-selector:focus-visible]:outline-ring [&_button#table-selector:focus-visible]:outline-offset-0"
                                            />
                                        </div>

                                        <div className="space-y-2.5 px-3 py-3 sm:px-4">
                                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                                <span id="action-type-label" className="text-sm font-medium">Action type</span>
                                                <div className="inline-flex rounded-md border border-border" role="radiogroup" aria-labelledby="action-type-label">
                                                    {([
                                                        { id: 'form', label: 'Form', icon: FileText },
                                                        { id: 'notification', label: 'Notification', icon: Bell },
                                                    ] as const).map(option => (
                                                        <button
                                                            key={option.id}
                                                            type="button"
                                                            role="radio"
                                                            aria-checked={draft.actionType === option.id}
                                                            onClick={() => selectActionType(option.id)}
                                                            className={cn(
                                                                'inline-flex h-8 items-center gap-1.5 px-2.5 text-sm font-medium first:rounded-l-md last:rounded-r-md [&+button]:border-l [&+button]:border-border',
                                                                draft.actionType === option.id ? 'bg-primary-soft text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                                                            )}
                                                        >
                                                            <option.icon className="size-3.5" aria-hidden="true" />
                                                            {option.label}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                            <label className="block space-y-1">
                                                <span className="block text-sm font-medium">Action name</span>
                                                <input
                                                    id="action-name"
                                                    value={draft.name}
                                                    onChange={(e) => update({ name: e.target.value })}
                                                    placeholder="Untitled action"
                                                    className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-base text-foreground placeholder:text-muted-foreground sm:text-sm"
                                                />
                                            </label>
                                            <label className="block space-y-1">
                                                <span className="block text-sm font-medium">Description <span className="font-normal text-muted-foreground">(optional)</span></span>
                                                <textarea
                                                    value={draft.description}
                                                    onChange={(e) => update({ description: e.target.value })}
                                                    rows={1}
                                                    className="block min-h-9 w-full resize-y rounded-md border border-input bg-background px-2.5 py-1.5 text-base text-foreground sm:text-sm"
                                                />
                                            </label>
                                        </div>
                                    </div>

                                    {draft.actionType === 'notification' ? (
                                        <section id="action-notification" className="rounded-lg border border-border bg-card p-3 sm:p-4">
                                            <NotificationActionConfig
                                                config={draft.notification}
                                                onChange={(notification) => update({ notification })}
                                            />
                                        </section>
                                    ) : !draft.sheetId ? (
                                        <p className="rounded-md border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
                                            Choose a sheet to start adding fields.
                                        </p>
                                    ) : columnsFailed ? (
                                        <div className="space-y-2 rounded-md border border-destructive/20 bg-destructive/10 p-3">
                                            <p className="text-sm text-status-red">Couldn&apos;t load the sheet columns.</p>
                                            <Button type="button" variant="outline" onClick={() => setColumnsRequest(n => n + 1)} className="h-9 text-sm">
                                                Retry
                                            </Button>
                                        </div>
                                    ) : (
                                        <FieldList
                                            projectId={projectId || ''}
                                            tableId={draft.sheetId}
                                            columns={builderColumns}
                                            sheetColumns={sheetColumns}
                                            loadingColumns={!columnsReady}
                                            fields={draft.fields}
                                            onChange={(fields) => update({ fields })}
                                            allowViewOnly={draft.triggerType !== 'none'}
                                            activeId={activeField}
                                            onActiveChange={activateField}
                                            editorRef={editorRef}
                                            newFieldKey={newFieldKey}
                                            newFieldRequired={newFieldRequired}
                                            onNewFieldRequiredChange={setNewFieldRequired}
                                            onColumnSaved={handleColumnSaved}
                                            onNewFieldCreated={handleNewFieldCreated}
                                            onDiscardCard={() => setActiveField(null)}
                                            onDeleteColumn={setColumnToDelete}
                                        />
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </div>
            </Dialog>

            {/* Preview: the same component staff use, with submitting switched off */}
            <Dialog open={open && showPreview} onOpenChange={setShowPreview} className="max-w-2xl" hasDescription={false}>
                <div className="flex h-[calc(100dvh-3rem)] flex-col overflow-hidden rounded-lg border border-border bg-card">
                    <div className="flex flex-shrink-0 items-center justify-between border-b border-border px-4 py-2">
                        <DialogTitle>Form preview</DialogTitle>
                        <button type="button" onClick={() => setShowPreview(false)} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close preview">
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                    <div className="min-h-0 flex-1">
                        {showPreview && (
                            <ActionFormPreview workflow={previewWorkflow} projectId={projectId} previewOnly disableDrag hideRequiredToggle />
                        )}
                    </div>
                </div>
            </Dialog>

            <Dialog open={open && confirmDiscard} onOpenChange={setConfirmDiscard} className="max-w-sm">
                <DialogContent className="max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Discard changes?</DialogTitle>
                        <DialogDescription>
                            Your changes to this action have not been {isEditMode ? 'saved' : 'published'}. Columns you added, changed or deleted are already saved in the sheet.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" onClick={() => setConfirmDiscard(false)} className="popup-button-secondary">
                            Keep editing
                        </Button>
                        <Button
                            type="button"
                            onClick={() => {
                                setConfirmDiscard(false);
                                onClose();
                            }}
                            className="popup-button-primary"
                        >
                            Discard
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={open && columnToDelete !== null} onOpenChange={(isOpen) => !isOpen && !deletingColumn && setColumnToDelete(null)} className="max-w-sm">
                <DialogContent className="max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Delete column from sheet?</DialogTitle>
                        <DialogDescription>
                            &quot;{columnToDeleteName}&quot; and its values will be removed from the sheet for everyone, right away. Other actions that use it will lose this field.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" onClick={() => setColumnToDelete(null)} disabled={deletingColumn} className="popup-button-secondary">
                            Cancel
                        </Button>
                        <Button type="button" onClick={handleDeleteColumn} disabled={deletingColumn} className="popup-button-primary">
                            {deletingColumn ? 'Deleting...' : 'Delete column'}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog open={open && pendingSheetId !== null} onOpenChange={(isOpen) => !isOpen && setPendingSheetId(null)} className="max-w-sm">
                <DialogContent className="max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Change sheet?</DialogTitle>
                        <DialogDescription>
                            Fields and column-based settings belong to the current sheet and will be removed from this action. The columns stay in their sheet.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" onClick={() => setPendingSheetId(null)} className="popup-button-secondary">
                            Cancel
                        </Button>
                        <Button type="button" onClick={() => pendingSheetId && selectSheet(pendingSheetId)} className="popup-button-primary">
                            Change sheet
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}
