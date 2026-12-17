'use client';

import { useEffect, useId, useState } from 'react';
import {
    Modal,
    ModalButtonPrimary,
    ModalButtonSecondary,
    ModalFields,
    ModalField,
    ModalLabel,
    ModalError,
} from '@/components/ui/Modal';
import {
    cloneTeamPermissions,
    PermissionAction,
    PermissionScope,
    TeamPermissions,
    TEAM_PERMISSION_DEFAULTS,
} from '@/lib/shared/permission-model';

interface CreateTeamModalProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    initialData?: { id: string; name: string; description?: string | null; permissions?: TeamPermissions };
    isEdit?: boolean;
    projectId?: string;
}

export default function CreateTeamModal({
    open,
    onClose,
    onSuccess,
    initialData,
    isEdit = false,
    projectId
}: CreateTeamModalProps) {
    const formId = useId();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [permissions, setPermissions] = useState<TeamPermissions>(cloneTeamPermissions(TEAM_PERMISSION_DEFAULTS));

    const updatePermission = <TScope extends PermissionScope>(
        scope: TScope,
        action: PermissionAction<TScope>,
        value: boolean
    ) => {
        setPermissions((prev) => ({
            ...prev,
            [scope]: {
                ...prev[scope],
                [action]: value,
            },
        }));
    };

    // Reset or populate form when modal opens/changes
    useEffect(() => {
        if (open) {
            setName(initialData?.name || '');
            setDescription(initialData?.description || '');
            setPermissions(
                initialData?.permissions
                    ? cloneTeamPermissions(initialData.permissions)
                    : cloneTeamPermissions(TEAM_PERMISSION_DEFAULTS)
            );
            setError('');
        }
    }, [open, initialData]);

    const handleSubmit = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!name.trim()) return;

        setLoading(true);
        setError('');

        try {
            let url: string;
            let method: string;
            let body: any;

            if (isEdit) {
                // For editing, use the team-specific endpoint
                url = `/api/admin/teams/${initialData?.id}`;
                method = 'PUT';
                body = {
                    name: name.trim(),
                    description: description.trim() || null,
                    permissions,
                };
            } else {
                // For creating, use the project-specific endpoint
                if (!projectId) {
                    setError('Project ID is required to create a team');
                    setLoading(false);
                    return;
                }
                url = `/api/admin/projects/${projectId}/teams`;
                method = 'POST';
                body = {
                    name: name.trim(),
                    description: description.trim() || null,
                    permissions,
                };
            }

            const response = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify(body),
            });

            const data = await response.json();
            if (data.success) {
                onSuccess();
                onClose();
            } else {
                setError(data.error || `Failed to ${isEdit ? 'update' : 'create'} team`);
            }
        } catch (err) {
            console.error(`Failed to ${isEdit ? 'update' : 'create'} team:`, err);
            setError(`Failed to ${isEdit ? 'update' : 'create'} team. Please try again.`);
        } finally {
            setLoading(false);
        }
    };

    const renderPermissionGroup = <TScope extends PermissionScope>(
        scope: TScope,
        title: string,
        options: readonly (readonly [PermissionAction<TScope>, string])[],
    ) => {
        const titleId = `${formId}-${scope}`;

        return (
            <section
                aria-labelledby={titleId}
                role="group"
                className="grid gap-1.5 border-t border-border py-2 sm:gap-0.5 sm:py-1.5"
            >
                <h3 id={titleId} className="text-sm font-semibold">
                    {title}
                </h3>
                <div className="grid grid-cols-2 gap-x-2 sm:grid-cols-4">
                    {options.map(([action, label]) => (
                        <label key={String(action)} className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
                            <input
                                type="checkbox"
                                className="size-4 shrink-0 cursor-pointer accent-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                checked={permissions[scope][action] === true}
                                onChange={(e) => updatePermission(scope, action, e.target.checked)}
                            />
                            <span>{label}</span>
                        </label>
                    ))}
                </div>
            </section>
        );
    };

    return (
        <Modal
            isOpen={open}
            onClose={() => { if (!loading) onClose(); }}
            title={isEdit ? 'Edit team' : 'Create team'}
            size="xl"
            headerClassName="items-center"
            contentClassName="[scrollbar-color:hsl(var(--muted-foreground))_transparent] [scrollbar-width:thin]"
            footerClassName="py-2"
            footer={
                <>
                    <ModalButtonSecondary className="flex-1 px-3 sm:flex-none sm:px-6" onClick={onClose} disabled={loading}>
                        Cancel
                    </ModalButtonSecondary>
                    <ModalButtonPrimary
                        onClick={handleSubmit}
                        disabled={loading || !name.trim()}
                        loading={loading}
                        loadingText={isEdit ? 'Updating...' : 'Creating...'}
                        className="flex-1 px-3 sm:flex-none sm:px-6"
                    >
                        {isEdit ? 'Save changes' : 'Create team'}
                    </ModalButtonPrimary>
                </>
            }
        >
            <form onSubmit={handleSubmit}>
                <ModalFields className="space-y-3">
                    {error && <ModalError>{error}</ModalError>}

                    <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                        <ModalField>
                            <ModalLabel htmlFor={`${formId}-name`} required>Team name</ModalLabel>
                            <input
                                id={`${formId}-name`}
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                required
                                className="premium-input"
                                autoFocus
                            />
                        </ModalField>

                        <ModalField>
                            <ModalLabel htmlFor={`${formId}-description`}>Description</ModalLabel>
                            <textarea
                                id={`${formId}-description`}
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                rows={2}
                                className="premium-input block h-auto resize-y py-1.5 leading-5"
                            />
                        </ModalField>
                    </div>

                    <section aria-labelledby={`${formId}-permissions`}>
                        <h2 id={`${formId}-permissions`} className="text-sm font-semibold">Workflow permissions</h2>
                        <p className="mb-2 mt-1 text-xs leading-relaxed text-muted-foreground">
                            Control access to workflow tabs and what the team can do in each.
                            Sheet protection can further restrict cell edits. Assigned action forms have separate access rules.
                        </p>
                        {renderPermissionGroup('sheets', 'Data sheet', [
                            ['read', 'View tab'],
                            ['edit', 'Edit cells'],
                            ['create', 'Create sheets'],
                            ['delete', 'Delete sheets'],
                        ])}
                        {renderPermissionGroup('charts', 'Charts', [
                            ['read', 'View tab'],
                            ['create', 'Create charts'],
                            ['edit', 'Edit charts'],
                            ['delete', 'Delete charts'],
                        ])}
                        {renderPermissionGroup('actions', 'Actions', [
                            ['read', 'View tab'],
                            ['create', 'Create actions'],
                            ['edit', 'Edit actions'],
                            ['delete', 'Delete actions'],
                        ])}
                        {renderPermissionGroup('projects', 'Projects', [
                            ['read', 'View settings'],
                            ['create', 'Create projects'],
                            ['update', 'Edit projects'],
                            ['delete', 'Delete projects'],
                        ])}
                        {renderPermissionGroup('teams', 'Teams', [
                            ['read', 'View tab'],
                            ['create', 'Create teams'],
                            ['edit', 'Edit teams'],
                            ['delete', 'Delete teams'],
                            ['manageMembers', 'Manage members'],
                        ])}
                    </section>
                </ModalFields>
            </form>
        </Modal>
    );
}
