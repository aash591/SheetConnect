'use client';

import { useState, useEffect } from 'react';
import { Workflow, Plus, Edit, Trash2, Play, Pause, Loader2, X, Globe, Copy, Check, ShieldAlert } from 'lucide-react';
import SidebarWithTable, { SidebarItem } from '../workflow/SidebarWithTable';
import { Button } from '@/components/ui/Button';
import CreateWorkflowModal from './ActionBuilder/CreateWorkFlow/CreateWorkflowModal';
import { ActionFormPreview } from './ActionForm';
import { DeleteConfirmationDialog, DeleteDataCard } from '@/components/ui/DeleteConfirmationDialog';
import { useToast } from '@/components/ui/Toast';
import { useProjectPermissions } from '@/hooks/useProjectPermissions';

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

interface ActionsSidebarProps {
    projectId?: string;
}

interface AssignedUser {
    id: string;
    name: string;
    email?: string;
}

export default function ActionsSidebar({ projectId }: ActionsSidebarProps) {
    const { can, loading: permissionsLoading } = useProjectPermissions(projectId);
    const toast = useToast();
    const [workflows, setWorkflows] = useState<ActionWorkflow[]>([]);
    const [selectedWorkflow, setSelectedWorkflow] = useState<ActionWorkflow | null>(null);
    const [showCreateWorkflow, setShowCreateWorkflow] = useState(false);
    const [editingWorkflow, setEditingWorkflow] = useState<ActionWorkflow | null>(null);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [workflowToDelete, setWorkflowToDelete] = useState<ActionWorkflow | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [assignedUsers, setAssignedUsers] = useState<AssignedUser[]>([]);
    const [loadingUsers, setLoadingUsers] = useState(false);
    const [assignedTeams, setAssignedTeams] = useState<{ id: string; name: string }[]>([]);
    const [loadingTeams, setLoadingTeams] = useState(false);
    const [isPublicAccessEnabled, setIsPublicAccessEnabled] = useState(false);
    const [updatingPublicAccess, setUpdatingPublicAccess] = useState(false);
    const [copiedUrl, setCopiedUrl] = useState(false);

    // Helper to safely parse formConfig (handles both string and object)
    const getFormConfig = (formConfig: any) => {
        if (!formConfig) return {};
        if (typeof formConfig === 'string') {
            try {
                return JSON.parse(formConfig);
            } catch (e) {
                return {};
            }
        }
        return formConfig || {};
    };

    useEffect(() => {
        if (projectId) {
            fetchWorkflows();
        }
    }, [projectId]);

    const fetchAssignedTeams = async () => {
        if (!selectedWorkflow || !projectId) {
            setAssignedTeams([]);
            return;
        }

        const formConfig = getFormConfig(selectedWorkflow.formConfig);
        const teamIds = formConfig?.assignments?.teamIds || [];

        if (!Array.isArray(teamIds) || teamIds.length === 0) {
            setAssignedTeams([]);
            return;
        }

        setLoadingTeams(true);
        try {
            const teamPromises = teamIds.map((teamId: string) =>
                fetch(`/api/admin/teams/${teamId}`, { credentials: 'include' })
                    .then(res => res.json())
                    .then(data => {
                        if (data.success && data.data) {
                            return { id: data.data.id, name: data.data.name };
                        }
                        return null;
                    })
                    .catch(() => null)
            );

            const teams = (await Promise.all(teamPromises)).filter((t): t is { id: string; name: string } => t !== null);
            setAssignedTeams(teams);
        } catch (err) {
            console.error('Failed to fetch assigned teams:', err);
            setAssignedTeams([]);
        } finally {
            setLoadingTeams(false);
        }
    };

    const fetchAssignedUsers = async () => {
        if (!selectedWorkflow || !projectId) {
            setAssignedUsers([]);
            return;
        }

        const formConfig = getFormConfig(selectedWorkflow.formConfig);
        const memberIds = formConfig?.assignments?.memberIds || [];
        const teamIds = formConfig?.assignments?.teamIds || [];

        if (!Array.isArray(memberIds) || memberIds.length === 0) {
            setAssignedUsers([]);
            return;
        }

        setLoadingUsers(true);
        try {
            // Get teams to search - prioritize assigned teams, then all teams
            let teamsToSearch: any[] = [];

            if (teamIds.length > 0) {
                // Fetch assigned teams first
                const teamPromises = teamIds.map((teamId: string) =>
                    fetch(`/api/admin/teams/${teamId}`, { credentials: 'include' })
                        .then(res => res.json())
                        .then(data => data.success ? data.data : null)
                        .catch(() => null)
                );
                const assignedTeams = (await Promise.all(teamPromises)).filter(Boolean);
                teamsToSearch = assignedTeams;
            }

            // If no teams found, get all teams from project
            if (teamsToSearch.length === 0) {
                const teamsResponse = await fetch(`/api/admin/projects/${projectId}/teams`, {
                    credentials: 'include',
                });
                const teamsData = await teamsResponse.json();
                if (teamsData.success && teamsData.data) {
                    teamsToSearch = teamsData.data;
                }
            }

            if (teamsToSearch.length === 0) {
                setAssignedUsers([]);
                return;
            }

            // Fetch all members from relevant teams in parallel
            const memberPromises = teamsToSearch.map(async (team) => {
                try {
                    const membersResponse = await fetch(`/api/admin/teams/${team.id}/members`, {
                        credentials: 'include',
                    });
                    const membersData = await membersResponse.json();
                    if (membersData.success && membersData.data) {
                        return membersData.data;
                    }
                    return [];
                } catch (err) {
                    console.error(`Failed to fetch members for team ${team.id}:`, err);
                    return [];
                }
            });

            const allMembersArrays = await Promise.all(memberPromises);
            const allMembers = allMembersArrays.flat();

            // Filter members by memberIds (these are USER IDs, not team member IDs)
            // MultiTeamMemberSelector stores userId in memberIds
            const users = allMembers
                .filter((member: any) => memberIds.includes(member.userId))
                .map((member: any) => ({
                    id: member.userId,
                    name: member.userName || member.name,
                    email: member.userEmail || member.email,
                }));

            setAssignedUsers(users);
        } catch (err) {
            console.error('Failed to fetch assigned users:', err);
            setAssignedUsers([]);
        } finally {
            setLoadingUsers(false);
        }
    };

    // Fetch assigned users and teams when selected workflow changes
    useEffect(() => {
        if (selectedWorkflow && projectId) {
            fetchAssignedUsers();
            fetchAssignedTeams();

            // Load public access setting
            const formConfig = getFormConfig(selectedWorkflow.formConfig);
            setIsPublicAccessEnabled(formConfig?.publicAccess === true);
        } else {
            setAssignedUsers([]);
            setAssignedTeams([]);
            setIsPublicAccessEnabled(false);
        }
    }, [selectedWorkflow, projectId]);


    const fetchWorkflows = async (): Promise<ActionWorkflow[] | null> => {
        if (!projectId) return null;

        setLoading(true);
        setError(null);
        try {
            const response = await fetch(`/api/admin/projects/${projectId}/workflows`, {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                setWorkflows(data.data);
                return data.data;
            } else {
                setError(data.error || 'Failed to fetch actions');
                return null;
            }
        } catch (err) {
            console.error('Failed to fetch actions:', err);
            setError('Failed to fetch actions. Please try again.');
            return null;
        } finally {
            setLoading(false);
        }
    };

    // Compute formConfig for display (used in JSX)
    const displayFormConfig = selectedWorkflow ? getFormConfig(selectedWorkflow.formConfig) : {};
    const hasTeamIds = Array.isArray(displayFormConfig?.assignments?.teamIds) && displayFormConfig.assignments.teamIds.length > 0;
    const hasMemberIds = Array.isArray(displayFormConfig?.assignments?.memberIds) && displayFormConfig.assignments.memberIds.length > 0;

    // Parse workflow configuration from formConfig
    const getTriggerCondition = (formConfig: any): string => {
        const trigger = formConfig?.trigger;
        if (!trigger) return 'No triggers';

        const triggerType = trigger.type || 'none';
        switch (triggerType) {
            case 'row_created':
                return 'When new entry is added';
            case 'field_changed':
                return 'When a value changes';
            case 'none':
            default:
                return 'No triggers';
        }
    };

    const workflowConfig = selectedWorkflow ? {
        trigger: {
            type: displayFormConfig?.trigger?.type || 'none',
            table: selectedWorkflow.tableName || 'N/A',
            condition: getTriggerCondition(displayFormConfig)
        },
        assignment: {
            team: selectedWorkflow.teamName || 'Unassigned',
            method: 'all_members' // TODO: Add assignment method to workflow schema
        },
        formFields: displayFormConfig?.fields || [],
        permissions: {
            canCreate: selectedWorkflow.canCreate,
            canRead: selectedWorkflow.canRead,
            canUpdate: selectedWorkflow.canUpdate,
            canDelete: selectedWorkflow.canDelete
        }
    } : null;

    // Keep the sidebar order independent from edits: manual actions come first,
    // while connected actions follow their configured step number.
    const sortedWorkflows = [...workflows].sort((left, right) => {
        const leftTriggerType = getFormConfig(left.formConfig)?.trigger?.type;
        const rightTriggerType = getFormConfig(right.formConfig)?.trigger?.type;
        const leftIsManual = !leftTriggerType || leftTriggerType === 'none';
        const rightIsManual = !rightTriggerType || rightTriggerType === 'none';

        if (leftIsManual !== rightIsManual) {
            return leftIsManual ? -1 : 1;
        }

        // Only connected actions are ordered by their workflow step. Manual
        // actions retain their original creation order instead.
        if (!leftIsManual) {
            const leftStep = left.stageNumber ?? Number.MAX_SAFE_INTEGER;
            const rightStep = right.stageNumber ?? Number.MAX_SAFE_INTEGER;
            if (leftStep !== rightStep) {
                return leftStep - rightStep;
            }
        }

        const leftCreatedAt = Date.parse(left.createdAt) || 0;
        const rightCreatedAt = Date.parse(right.createdAt) || 0;
        if (leftCreatedAt !== rightCreatedAt) {
            return leftCreatedAt - rightCreatedAt;
        }

        const nameOrder = left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
        return nameOrder || left.id.localeCompare(right.id);
    });

    const sidebarItems: SidebarItem[] = sortedWorkflows.map((workflow, index) => ({
        id: workflow.id,
        label: workflow.name,
        icon: Workflow,
        badge: index + 1,
        active: selectedWorkflow?.id === workflow.id,
        onClick: () => setSelectedWorkflow(workflow),
    }));

    const canCreateAction = can('actions', 'create');
    const canEditAction = can('actions', 'edit');
    const canDeleteAction = can('actions', 'delete');

    const sidebarFooter = canCreateAction ? (
        <Button
            variant="outline"
            size="sm"
            className="w-full justify-start"
            onClick={() => setShowCreateWorkflow(true)}
        >
            <Plus className="h-4 w-4 mr-2" />
            Create Action
        </Button>
    ) : null;

    const handleToggleActive = async () => {
        if (!selectedWorkflow || !projectId) return;

        try {
            const response = await fetch(`/api/admin/projects/${projectId}/workflows/${selectedWorkflow.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    isActive: !selectedWorkflow.isActive
                })
            });

            const data = await response.json();
            if (data.success) {
                await fetchWorkflows();
                // Update selected workflow
                const updated = workflows.find(w => w.id === selectedWorkflow.id);
                if (updated) {
                    setSelectedWorkflow({ ...updated, isActive: !selectedWorkflow.isActive });
                }
            } else {
                setError(data.error || 'Failed to update action');
            }
        } catch (err) {
            console.error('Failed to toggle action:', err);
            setError('Failed to update action. Please try again.');
        }
    };

    const handleDeleteClick = (workflow: ActionWorkflow) => {
        setWorkflowToDelete(workflow);
        setShowDeleteConfirm(true);
    };

    const handleTogglePublicAccess = async (enabled: boolean) => {
        if (!selectedWorkflow || !projectId) return;

        setUpdatingPublicAccess(true);
        try {
            const formConfig = getFormConfig(selectedWorkflow.formConfig);
            const updatedFormConfig = {
                ...formConfig,
                publicAccess: enabled,
            };

            const response = await fetch(`/api/admin/projects/${projectId}/workflows/${selectedWorkflow.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    formConfig: updatedFormConfig,
                }),
            });

            const data = await response.json();
            if (data.success) {
                setIsPublicAccessEnabled(enabled);
                // Update the selected workflow with new formConfig
                setSelectedWorkflow({
                    ...selectedWorkflow,
                    formConfig: updatedFormConfig,
                });
            } else {
                setError(data.error || 'Failed to update public access setting');
            }
        } catch (err) {
            console.error('Failed to update public access:', err);
            setError('Failed to update public access setting. Please try again.');
        } finally {
            setUpdatingPublicAccess(false);
        }
    };

    const handleDeleteAction = async () => {
        if (!workflowToDelete || !projectId) return;

        setIsDeleting(true);
        setError(null);

        try {
            const response = await fetch(`/api/admin/projects/${projectId}/workflows/${workflowToDelete.id}`, {
                method: 'DELETE',
                credentials: 'include',
            });

            const data = await response.json();
            if (data.success) {
                // If we deleted the currently selected workflow, clear selection
                if (selectedWorkflow?.id === workflowToDelete.id) {
                    setSelectedWorkflow(null);
                }
                await fetchWorkflows();
                setShowDeleteConfirm(false);
                setWorkflowToDelete(null);
            } else {
                setError(data.error || 'Failed to delete action');
            }
        } catch (err) {
            console.error('Failed to delete action:', err);
            setError('Failed to delete action. Please try again.');
        } finally {
            setIsDeleting(false);
        }
    };

    const tableActions = selectedWorkflow && (
        <div className="flex w-full flex-nowrap items-center gap-1.5 sm:w-auto sm:gap-2">
            {canEditAction && (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={handleToggleActive}
                    className="h-8 min-w-0 flex-1 justify-center px-2 text-xs sm:h-9 sm:flex-none sm:px-3 sm:text-sm"
                >
                    {selectedWorkflow.isActive ? (
                        <>
                            <Pause className="mr-1.5 h-4 w-4 sm:mr-2" />
                            Deactivate
                        </>
                    ) : (
                        <>
                            <Play className="mr-1.5 h-4 w-4 sm:mr-2" />
                            Activate
                        </>
                    )}
                </Button>
            )}
            {canEditAction && (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEditingWorkflow(selectedWorkflow)}
                    className="h-8 min-w-0 flex-1 justify-center px-2 text-xs sm:h-9 sm:flex-none sm:px-3 sm:text-sm"
                >
                    <Edit className="mr-1.5 h-4 w-4 sm:mr-2" />
                    Edit<span className="hidden sm:inline"> Action</span>
                </Button>
            )}
            {canDeleteAction && (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleDeleteClick(selectedWorkflow)}
                    className="h-8 min-w-0 flex-1 justify-center border-red-200 px-2 text-xs text-status-red hover:bg-red-50 hover:text-status-red sm:h-9 sm:flex-none sm:px-3 sm:text-sm"
                >
                    <Trash2 className="mr-1.5 h-4 w-4 sm:mr-2" />
                    Delete<span className="hidden sm:inline"> Action</span>
                </Button>
            )}
            {!canEditAction && !canDeleteAction && (
                <span className="flex items-center gap-1.5 text-xs text-status-amber bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Read-only access
                </span>
            )}
        </div>
    );

    if (loading) {
        return (
            <div className="flex items-center justify-center h-full">
                <div className="text-center">
                    <Loader2 className="h-8 w-8 animate-spin text-status-blue mx-auto mb-4" />
                    <p className="text-slate-500">Loading actions...</p>
                </div>
            </div>
        );
    }

    return (
        <>
            {error && (
                <div className="bg-red-50 border border-red-200 text-status-red px-4 py-3 rounded-lg mb-4 mx-4">
                    {error}
                </div>
            )}
            <SidebarWithTable
                sidebarTitle="Actions"
                sidebarItems={sidebarItems}
                sidebarFooter={sidebarFooter}
                tableTitle={selectedWorkflow ? `${selectedWorkflow.name} - Configuration` : 'Select an action to view configuration'}
                tableActions={tableActions}
                tableContent={
                    selectedWorkflow && workflowConfig ? (
                        <div className="mx-auto w-full max-w-3xl space-y-4 sm:space-y-6">
                            {/* Action Overview */}
                            <div className="space-y-3 rounded-xl border border-slate-200 bg-gradient-to-br from-slate-50 to-slate-100 p-4 sm:space-y-4 sm:p-5">
                                <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center">
                                    <h3 className="text-base font-semibold text-slate-900">Overview</h3>
                                    <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${selectedWorkflow.isActive
                                        ? 'bg-green-100 text-status-green'
                                        : 'bg-slate-200 text-slate-600'
                                        }`}>
                                        {selectedWorkflow.isActive ? 'Active' : 'Inactive'}
                                    </span>
                                </div>

                                <div className="space-y-2.5 sm:space-y-3">
                                    {/* Table */}
                                    <div className="flex items-start gap-2 sm:gap-3">
                                        <span className="w-16 shrink-0 text-xs font-medium text-slate-500 sm:w-20">Table</span>
                                        <span className="text-sm font-medium text-slate-900 flex-1">{selectedWorkflow.tableName || 'Not set'}</span>
                                    </div>

                                    {/* Trigger */}
                                    <div className="flex items-start gap-2 sm:gap-3">
                                        <span className="w-16 shrink-0 text-xs font-medium text-slate-500 sm:w-20">Trigger</span>
                                        <span className="text-sm font-medium text-slate-900 flex-1">{workflowConfig.trigger.condition}</span>
                                    </div>

                                    {/* Assigned Teams */}
                                    {(hasTeamIds || assignedTeams.length > 0 || loadingTeams) && (
                                        <div className="flex items-start gap-2 sm:gap-3">
                                            <span className="w-16 shrink-0 pt-0.5 text-xs font-medium text-slate-500 sm:w-20">Teams</span>
                                            <div className="flex-1 min-w-0">
                                                {loadingTeams ? (
                                                    <div className="flex items-center gap-2">
                                                        <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />
                                                        <span className="text-xs text-slate-500">Loading...</span>
                                                    </div>
                                                ) : assignedTeams.length > 0 ? (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {assignedTeams.map((team) => (
                                                            <span
                                                                key={team.id}
                                                                className="inline-flex items-center px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-xs font-medium text-status-blue shadow-sm"
                                                            >
                                                                {team.name}
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : selectedWorkflow.teamName ? (
                                                    <span className="text-sm font-medium text-slate-900">{selectedWorkflow.teamName}</span>
                                                ) : (
                                                    <span className="text-xs text-slate-500 italic">No teams assigned</span>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Assigned Users */}
                                    {(hasMemberIds || assignedUsers.length > 0 || loadingUsers) && (
                                        <div className="flex items-start gap-2 sm:gap-3">
                                            <span className="w-20 shrink-0 pt-0.5 text-xs font-medium text-slate-500 sm:w-24">Assigned Users</span>
                                            <div className="flex-1 min-w-0">
                                                {loadingUsers ? (
                                                    <div className="flex items-center gap-2">
                                                        <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />
                                                        <span className="text-xs text-slate-500">Loading...</span>
                                                    </div>
                                                ) : assignedUsers.length > 0 ? (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {assignedUsers.map((user) => (
                                                            <span
                                                                key={user.id}
                                                                className="inline-flex items-center px-2.5 py-1 rounded-md bg-card border border-slate-300 text-xs font-medium text-slate-700 shadow-sm"
                                                            >
                                                                {user.name || user.email || 'Unknown'}
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <span className="text-xs text-slate-500 italic">No users assigned</span>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Public Access Section - Only for manual form actions (no trigger) */}
                            {displayFormConfig?.actionType === 'form' && (!displayFormConfig?.trigger?.type || displayFormConfig?.trigger?.type === 'none') && (
                                <div className="space-y-3 rounded-xl border border-slate-200 bg-gradient-to-br from-slate-50 to-slate-100 p-4 sm:space-y-4 sm:p-5">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <Globe className="h-4 w-4 text-slate-600" />
                                            <h3 className="text-base font-semibold text-slate-900">Public Access</h3>
                                        </div>
                                    </div>

                                    <div className="space-y-3">
                                        {/* Toggle Switch */}
                                        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-card p-3">
                                            <div className="flex-1">
                                                <p className="text-sm font-medium text-slate-900">Make this form publicly accessible</p>
                                                <p className="text-xs text-slate-500 mt-0.5">
                                                    Allow anyone with the link to submit this form
                                                </p>
                                            </div>
                                            <label className="relative inline-flex items-center cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={isPublicAccessEnabled}
                                                    onChange={(e) => handleTogglePublicAccess(e.target.checked)}
                                                    disabled={updatingPublicAccess}
                                                    className="sr-only peer"
                                                />
                                                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-primary/20 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-card after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
                                            </label>
                                        </div>

                                        {/* Public URL */}
                                        {isPublicAccessEnabled && selectedWorkflow && (() => {
                                            const formSlug = selectedWorkflow.name
                                                .toLowerCase()
                                                .replace(/[^a-z0-9]+/g, '-')
                                                .replace(/^-+|-+$/g, '');
                                            const publicUrl = typeof window !== 'undefined'
                                                ? `${window.location.origin}/forms/${formSlug}`
                                                : `/forms/${formSlug}`;

                                            return (
                                                <div className="p-3 bg-card rounded-lg border border-slate-200 space-y-2">
                                                    <p className="text-xs font-medium text-slate-600">Public Form URL</p>
                                                    <div className="flex items-center gap-2">
                                                        <input
                                                            type="text"
                                                            readOnly
                                                            value={publicUrl}
                                                            className="flex-1 text-sm font-mono bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-slate-700"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                navigator.clipboard.writeText(publicUrl);
                                                                setCopiedUrl(true);
                                                                setTimeout(() => setCopiedUrl(false), 2000);
                                                            }}
                                                            className="p-2 rounded-md border border-slate-200 hover:bg-slate-50 transition-colors"
                                                            title="Copy URL"
                                                        >
                                                            {copiedUrl ? (
                                                                <Check className="h-4 w-4 text-status-green" />
                                                            ) : (
                                                                <Copy className="h-4 w-4 text-slate-600" />
                                                            )}
                                                        </button>
                                                    </div>
                                                    <p className="text-xs text-slate-500">
                                                        Share this link to allow public form submissions. Who_did fields will be excluded.
                                                    </p>
                                                </div>
                                            );
                                        })()}
                                    </div>
                                </div>
                            )}

                            {/* Form Preview */}
                            <ActionFormPreview workflow={selectedWorkflow} projectId={projectId} showColumnInfo={true} hideFooter />
                        </div>
                    ) : (
                        <div className="flex items-center justify-center h-full">
                            <div className="text-center">
                                <Workflow className="h-16 w-16 text-gray-300 mx-auto mb-4" />
                                <h3 className="text-lg font-medium text-gray-900 mb-2">No action selected</h3>
                                <p className="text-gray-500">Select an action from the sidebar or create a new one.</p>
                            </div>
                        </div>
                    )
                }
            />

            {/* Create Workflow Modal */}
            <CreateWorkflowModal
                projectId={projectId}
                open={showCreateWorkflow}
                onClose={() => setShowCreateWorkflow(false)}
                onSuccess={() => {
                    setShowCreateWorkflow(false);
                    fetchWorkflows();
                }}
            />

            {/* Edit Workflow Modal */}
            <CreateWorkflowModal
                projectId={projectId}
                workflow={editingWorkflow}
                open={!!editingWorkflow}
                onClose={() => setEditingWorkflow(null)}
                onSuccess={async () => {
                    const workflowId = editingWorkflow?.id;
                    setEditingWorkflow(null);

                    // Fetch fresh workflows data
                    const updatedWorkflows = await fetchWorkflows();

                    // Update selected workflow if it was the one being edited
                    if (selectedWorkflow && workflowId && updatedWorkflows) {
                        const updated = updatedWorkflows.find(w => w.id === workflowId);
                        if (updated) {
                            setSelectedWorkflow(updated);
                        }
                    }
                }}
            />

            {/* Delete Action Confirmation */}
            <DeleteConfirmationDialog
                isOpen={showDeleteConfirm}
                onClose={() => {
                    setShowDeleteConfirm(false);
                    setWorkflowToDelete(null);
                }}
                onConfirm={handleDeleteAction}
                title="Delete Action"
                description={workflowToDelete ? `Are you sure you want to delete the action "${workflowToDelete.name}"?` : ''}
                itemName="Action"
                isDeleting={isDeleting}
                error={error}
                warningMessage="This will permanently delete the action and all associated configuration. This action cannot be undone."
            >
                {workflowToDelete && (
                    <DeleteDataCard
                        title="Action Details:"
                        data={{
                            'Name': workflowToDelete.name,
                            'Table': workflowToDelete.tableName || 'Not set',
                            'Team': workflowToDelete.teamName || 'Unassigned',
                            'Status': workflowToDelete.isActive ? 'Active' : 'Inactive',
                        }}
                    />
                )}
            </DeleteConfirmationDialog>
        </>
    );
}
