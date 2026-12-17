'use client';

import { useState, useEffect } from 'react';
import { Users, Plus, UserPlus, UserMinus, Edit, Trash2, ShieldAlert } from 'lucide-react';
import SidebarWithTable, { SidebarItem } from '../SidebarWithTable';
import DataTable, { type Column } from '@/components/ui/DataTable';
import { Button } from '@/components/ui/Button';
import { CreateTeamModal, AddMemberModal, EditMemberModal } from './';
import { DeleteConfirmationDialog, DeleteDataCard } from '@/components/ui/DeleteConfirmationDialog';
import { useToast } from '@/components/ui/Toast';
import { usePersistentTablePageSize } from '@/lib/admin/usePersistentTablePageSize';
import { useProjectPermissions } from '@/hooks/useProjectPermissions';
import type { TeamPermissions } from '@/lib/shared/permission-model';

interface Team {
    id: string;
    name: string;
    description?: string | null;
    permissions?: TeamPermissions;
    memberCount?: number;
    isDefault?: boolean;
    createdAt: string;
}

interface TeamMember {
    id: string;
    userId: string;
    userName: string;
    userEmail?: string;
    role: 'member' | 'lead';
    joinedAt: string;
}

interface TeamAssignmentSidebarProps {
    projectId?: string;
}

export default function TeamAssignmentSidebar({ projectId }: TeamAssignmentSidebarProps) {
    const { can, loading: permissionsLoading } = useProjectPermissions(projectId);
    const toast = useToast();
    const [teams, setTeams] = useState<Team[]>([]);
    const [selectedTeam, setSelectedTeam] = useState<Team | null>(null);
    const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
    const [loading, setLoading] = useState(true);
    const [membersLoading, setMembersLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [currentUserId, setCurrentUserId] = useState<string | null>(null);
    const [currentUserRole, setCurrentUserRole] = useState<string | null>(null);
    const [projectOwnerId, setProjectOwnerId] = useState<string | null>(null);

    const canCreateTeam = can('teams', 'create');
    const canEditTeam = can('teams', 'edit');
    const canDeleteTeam = can('teams', 'delete');
    const canManageMembers = can('teams', 'manageMembers');

    // Modal states
    const [showCreateTeam, setShowCreateTeam] = useState(false);
    const [showEditTeam, setShowEditTeam] = useState(false);
    const [showAddMember, setShowAddMember] = useState(false);
    const [showEditMember, setShowEditMember] = useState(false);
    const [showDeleteMemberConfirm, setShowDeleteMemberConfirm] = useState(false);
    const [editingTeam, setEditingTeam] = useState<Team | null>(null);
    const [editingMember, setEditingMember] = useState<TeamMember | null>(null);
    const [memberToDelete, setMemberToDelete] = useState<TeamMember | null>(null);
    const [isRemovingMember, setIsRemovingMember] = useState(false);
    const [showDeleteTeamConfirm, setShowDeleteTeamConfirm] = useState(false);
    const [teamToDelete, setTeamToDelete] = useState<Team | null>(null);
    const [isDeletingTeam, setIsDeletingTeam] = useState(false);

    // Pagination state
    const [page, setCurrentPage] = useState(1);
    const [itemsPerPage, setItemsPerPage] = usePersistentTablePageSize('sheetconnect:table-page-size:team-members');
    const totalMemberPages = Math.max(1, Math.ceil(teamMembers.length / itemsPerPage));
    const currentPage = Math.min(page, totalMemberPages);

    // Fetch current user on mount
    useEffect(() => {
        fetchCurrentUser();
    }, []);

    // Fetch project info when projectId changes
    useEffect(() => {
        if (projectId) {
            fetchProjectInfo();
        }
    }, [projectId]);

    // Fetch teams when projectId changes
    useEffect(() => {
        if (projectId) {
            fetchTeams();
        } else {
            setTeams([]);
            setLoading(false);
        }
    }, [projectId]);

    // Fetch team members when team is selected
    useEffect(() => {
        if (selectedTeam) {
            fetchTeamMembers(selectedTeam.id);
        } else {
            setTeamMembers([]);
        }
        setCurrentPage(1); // Reset to first page when team changes
    }, [selectedTeam]);

    const fetchCurrentUser = async () => {
        try {
            const response = await fetch('/api/admin/auth/me', {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                setCurrentUserId(data.data.id);
                setCurrentUserRole(data.data.role);
            }
        } catch (err) {
            console.error('Failed to fetch current user:', err);
        }
    };

    const fetchProjectInfo = async () => {
        if (!projectId) return;
        try {
            const response = await fetch(`/api/admin/projects/${projectId}`, {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                setProjectOwnerId(data.data.ownerId);
            }
        } catch (err) {
            console.error('Failed to fetch project info:', err);
        }
    };

    const fetchTeams = async () => {
        if (!projectId) {
            setError('Project ID is required');
            setLoading(false);
            return;
        }

        setLoading(true);
        setError(null);
        try {
            const response = await fetch(`/api/admin/projects/${projectId}/teams`, {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                const teamsData = data.data || [];
                setTeams(teamsData);

                // Auto-select the first team or the "Admins" team (default team) if no team is selected
                if (teamsData.length > 0 && !selectedTeam) {
                    // Prioritize the "Admins" team (isDefault: true) or select the first team
                    const adminsTeam = teamsData.find((team: Team) => team.isDefault || team.name.toLowerCase() === 'admins');
                    const teamToSelect = adminsTeam || teamsData[0];
                    setSelectedTeam(teamToSelect);
                }
            } else {
                setError(data.error || 'Failed to fetch teams');
            }
        } catch (err) {
            console.error('Failed to fetch teams:', err);
            setError('Failed to fetch teams. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    const fetchTeamMembers = async (teamId: string) => {
        setMembersLoading(true);
        try {
            const response = await fetch(`/api/admin/teams/${teamId}/members`, {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                setTeamMembers(data.data);
            } else {
                console.error('Failed to fetch team members:', data.error);
            }
        } catch (err) {
            console.error('Failed to fetch team members:', err);
        } finally {
            setMembersLoading(false);
        }
    };

    const handleCreateTeamSuccess = () => {
        fetchTeams();
    };

    const handleEditTeam = (team: Team) => {
        setEditingTeam(team);
        setShowEditTeam(true);
    };

    const handleEditTeamSuccess = async () => {
        if (!projectId) return;
        try {
            const response = await fetch(`/api/admin/projects/${projectId}/teams`, {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                const teamsData = data.data || [];
                setTeams(teamsData);
                // Update the selected team with the fresh data
                if (selectedTeam && editingTeam && selectedTeam.id === editingTeam.id) {
                    const updated = teamsData.find((t: Team) => t.id === editingTeam.id);
                    if (updated) setSelectedTeam(updated);
                }
            }
        } catch (err) {
            console.error('Failed to refresh teams:', err);
        }
        setEditingTeam(null);
    };

    const handleDeleteTeamClick = (team: Team) => {
        setTeamToDelete(team);
        setShowDeleteTeamConfirm(true);
    };

    const handleDeleteTeam = async () => {
        if (!teamToDelete) return;

        setIsDeletingTeam(true);
        try {
            const response = await fetch(`/api/admin/teams/${teamToDelete.id}`, {
                method: 'DELETE',
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                const wasSelectedTeam = selectedTeam?.id === teamToDelete.id;

                // Refresh teams list
                setLoading(true);
                try {
                    const teamsResponse = await fetch(`/api/admin/projects/${projectId}/teams`, {
                        credentials: 'include',
                    });
                    const teamsData = await teamsResponse.json();
                    if (teamsData.success) {
                        const updatedTeams = teamsData.data || [];
                        setTeams(updatedTeams);

                        // If we deleted the currently selected team, auto-select another team
                        if (wasSelectedTeam && updatedTeams.length > 0) {
                            const adminsTeam = updatedTeams.find((team: Team) => team.isDefault || team.name.toLowerCase() === 'admins');
                            const teamToSelect = adminsTeam || updatedTeams[0];
                            setSelectedTeam(teamToSelect);
                        } else if (updatedTeams.length === 0) {
                            setSelectedTeam(null);
                        }
                    }
                } catch (err) {
                    console.error('Failed to refresh teams:', err);
                } finally {
                    setLoading(false);
                }

                setShowDeleteTeamConfirm(false);
                setTeamToDelete(null);
            } else {
                alert(data.error || 'Failed to delete team');
            }
        } catch (err) {
            console.error('Failed to delete team:', err);
            alert('Failed to delete team. Please try again.');
        } finally {
            setIsDeletingTeam(false);
        }
    };

    const handleAddMemberSuccess = () => {
        if (selectedTeam) {
            fetchTeamMembers(selectedTeam.id);
            fetchTeams(); // Refresh to update member count
        }
    };

    const handleEditMember = (member: TeamMember) => {
        setEditingMember(member);
        setShowEditMember(true);
    };

    const handleEditMemberSuccess = () => {
        if (selectedTeam) {
            fetchTeamMembers(selectedTeam.id);
        }
        setEditingMember(null);
    };

    const handleRemoveMemberClick = (member: TeamMember) => {
        setMemberToDelete(member);
        setShowDeleteMemberConfirm(true);
    };

    const handleRemoveMemberConfirm = async () => {
        if (!selectedTeam || !memberToDelete) return;

        setIsRemovingMember(true);
        try {
            const response = await fetch(`/api/admin/teams/${selectedTeam.id}/members/${memberToDelete.id}`, {
                method: 'DELETE',
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                fetchTeamMembers(selectedTeam.id);
                fetchTeams(); // Refresh to update member count
                setShowDeleteMemberConfirm(false);
                setMemberToDelete(null);
            } else {
                alert(data.error || 'Failed to remove member');
            }
        } catch (err) {
            console.error('Failed to remove member:', err);
            alert('Failed to remove member. Please try again.');
        } finally {
            setIsRemovingMember(false);
        }
    };

    const sidebarItems: SidebarItem[] = teams.map(team => ({
        id: team.id,
        label: team.name,
        icon: Users,
        badge: team.memberCount || 0,
        active: selectedTeam?.id === team.id,
        onClick: () => setSelectedTeam(team),
    }));

    const memberColumns: Column<TeamMember>[] = [
        {
            header: 'Name',
            render: (member) => (
                <div>
                    <div className="font-medium text-gray-900">{member.userName}</div>
                    {member.userEmail && (
                        <div className="text-sm text-gray-500">{member.userEmail}</div>
                    )}
                </div>
            ),
        },
        {
            header: 'Role',
            render: (member) => (
                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${member.role === 'lead'
                    ? 'bg-purple-100 text-status-purple'
                    : 'bg-gray-100 text-gray-800'
                    }`}>
                    {member.role === 'lead' ? 'Lead' : 'Member'}
                </span>
            ),
        },
        {
            header: 'Joined',
            render: (member) => (
                <span className="text-sm text-gray-500">
                    {new Date(member.joinedAt).toLocaleDateString()}
                </span>
            ),
        },
        {
            header: 'Actions',
            className: 'text-right',
            render: (member) => (
                <div className="flex items-center gap-2 justify-end">
                    {/* Hide edit button if user is trying to edit themselves or lacks permission */}
                    {canManageMembers && member.userId !== currentUserId && (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                                e.stopPropagation();
                                handleEditMember(member);
                            }}
                            className="text-status-blue hover:text-status-blue hover:bg-blue-50"
                            title="Edit member"
                        >
                            <Edit className="h-4 w-4" />
                        </Button>
                    )}
                    {/* Hide remove button if user is trying to remove themselves or lacks permission */}
                    {canManageMembers && member.userId !== currentUserId && (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveMemberClick(member);
                            }}
                            className="text-status-red hover:text-status-red hover:bg-red-50"
                            title="Remove member"
                        >
                            <UserMinus className="h-4 w-4" />
                        </Button>
                    )}
                </div>
            ),
        },
    ];

    const sidebarFooter = canCreateTeam ? (
        <Button
            variant="outline"
            size="sm"
            className="w-full justify-start"
            onClick={() => setShowCreateTeam(true)}
        >
            <Plus className="h-4 w-4 mr-2" />
            Create Team
        </Button>
    ) : null;

    const tableActions = selectedTeam && (
        <div className="flex w-full flex-nowrap items-center gap-1.5 sm:w-auto sm:gap-2">
            {canEditTeam && (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleEditTeam(selectedTeam)}
                    className="h-8 min-w-0 flex-1 justify-center px-2 text-xs sm:h-9 sm:flex-none sm:px-3 sm:text-sm"
                >
                    <Edit className="mr-1.5 h-4 w-4 sm:mr-2" />
                    Edit<span className="hidden sm:inline"> Team</span>
                </Button>
            )}
            {canManageMembers && (
                <Button
                    variant="default"
                    size="sm"
                    onClick={() => setShowAddMember(true)}
                    className="order-3 h-8 min-w-0 flex-1 justify-center px-2 text-xs sm:h-9 sm:flex-none sm:px-3 sm:text-sm"
                >
                    <UserPlus className="mr-1.5 h-4 w-4 sm:mr-2" />
                    Add<span className="hidden sm:inline"> Member</span>
                </Button>
            )}
            {/* Don't show delete button for default Admins team or without permission */}
            {canDeleteTeam && !selectedTeam.isDefault && (
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleDeleteTeamClick(selectedTeam)}
                    className="order-2 h-8 min-w-0 flex-1 justify-center border-red-200 px-2 text-xs text-status-red hover:bg-red-50 hover:text-status-red sm:h-9 sm:flex-none sm:px-3 sm:text-sm"
                >
                    <Trash2 className="mr-1.5 h-4 w-4 sm:mr-2" />
                    Delete<span className="hidden sm:inline"> Team</span>
                </Button>
            )}
            {!canEditTeam && !canManageMembers && !canDeleteTeam && (
                <span className="flex items-center gap-1.5 text-xs text-status-amber bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Read-only access
                </span>
            )}
        </div>
    );

    return (
        <>
            <SidebarWithTable
                sidebarTitle="Teams"
                sidebarItems={loading ? [] : sidebarItems}
                sidebarFooter={sidebarFooter}
                tableTitle={selectedTeam ? `${selectedTeam.name} - Members` : 'Select a team to view members'}
                tableActions={tableActions}
                tableContent={
                    loading ? (
                        <div className="flex items-center justify-center h-full">
                            <div className="text-center">
                                <Users className="h-16 w-16 text-gray-300 mx-auto mb-4 animate-pulse" />
                                <p className="text-gray-500">Loading teams...</p>
                            </div>
                        </div>
                    ) : error ? (
                        <div className="flex items-center justify-center h-full">
                            <div className="text-center">
                                <p className="text-status-red mb-2">{error}</p>
                                <Button onClick={fetchTeams} variant="outline" size="sm">
                                    Retry
                                </Button>
                            </div>
                        </div>
                    ) : (
                        selectedTeam ? (
                            <DataTable
                                data={teamMembers.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)}
                                columns={memberColumns}
                                keyField="id"
                                isLoading={membersLoading}
                                pagination={{
                                    currentPage,
                                    totalPages: totalMemberPages,
                                    totalItems: teamMembers.length,
                                    pageSize: itemsPerPage,
                                    onPageChange: setCurrentPage,
                                    onPageSizeChange: (pageSize) => {
                                        setItemsPerPage(pageSize);
                                        setCurrentPage(1);
                                    },
                                }}
                                emptyMessage="No team members"
                                height="100%"
                                minHeight="380px"
                                className="h-full"
                                tableMinWidth="560px"
                            />
                        ) : (
                            <div className="flex items-center justify-center h-full">
                                <div className="text-center">
                                    <Users className="h-16 w-16 text-gray-300 mx-auto mb-4" />
                                    <h3 className="text-lg font-medium text-gray-900 mb-2">No team selected</h3>
                                    <p className="text-gray-500">Select a team from the sidebar to view and manage members.</p>
                                </div>
                            </div>
                        )
                    )}
            />

            {/* Create Team Modal */}
            <CreateTeamModal
                open={showCreateTeam}
                onClose={() => setShowCreateTeam(false)}
                onSuccess={handleCreateTeamSuccess}
                projectId={projectId}
            />

            {/* Edit Team Modal */}
            <CreateTeamModal
                open={showEditTeam}
                onClose={() => {
                    setShowEditTeam(false);
                    setEditingTeam(null);
                }}
                onSuccess={handleEditTeamSuccess}
                initialData={editingTeam || undefined}
                isEdit={true}
            />

            {/* Add Member Modal */}
            {selectedTeam && (
                <AddMemberModal
                    open={showAddMember}
                    onClose={() => setShowAddMember(false)}
                    onSuccess={handleAddMemberSuccess}
                    teamId={selectedTeam.id}
                    teamName={selectedTeam.name}
                    existingMemberIds={teamMembers.map(m => m.userId)}
                />
            )}

            {/* Edit Member Modal */}
            {selectedTeam && (
                <EditMemberModal
                    open={showEditMember}
                    onClose={() => {
                        setShowEditMember(false);
                        // Delay clearing editingMember to allow close animation to complete
                        setTimeout(() => setEditingMember(null), 300);
                    }}
                    onSuccess={handleEditMemberSuccess}
                    teamId={selectedTeam.id}
                    teamName={selectedTeam.name}
                    memberId={editingMember?.id || null}
                />
            )}

            {/* Delete Team Confirmation */}
            <DeleteConfirmationDialog
                isOpen={showDeleteTeamConfirm}
                onClose={() => {
                    setShowDeleteTeamConfirm(false);
                    setTeamToDelete(null);
                }}
                onConfirm={handleDeleteTeam}
                isDeleting={isDeletingTeam}
                title="Delete Team"
                description={teamToDelete ? `Are you sure you want to delete the team "${teamToDelete.name}"?` : ''}
                itemName="Team"
                warningMessage="All team members will be removed from this team. This action cannot be undone."
            >
                {teamToDelete && (
                    <DeleteDataCard
                        title="Team Details:"
                        data={{
                            Name: teamToDelete.name,
                            Description: teamToDelete.description || 'No description',
                            Members: teamToDelete.memberCount?.toString() || '0',
                        }}
                    />
                )}
            </DeleteConfirmationDialog>

            {/* Delete Member Confirmation */}
            <DeleteConfirmationDialog
                isOpen={showDeleteMemberConfirm}
                onClose={() => {
                    setShowDeleteMemberConfirm(false);
                    // Delay clearing memberToDelete to allow close animation to complete
                    setTimeout(() => setMemberToDelete(null), 300);
                }}
                onConfirm={handleRemoveMemberConfirm}
                title="Remove Team Member"
                description={memberToDelete ? `Are you sure you want to remove ${memberToDelete.userName} from ${selectedTeam?.name}?` : ''}
                itemName="Member"
                isDeleting={isRemovingMember}
                warningMessage="This member will be removed from the team but can be added again later."
            >
                {memberToDelete && (
                    <DeleteDataCard
                        title="Member Details:"
                        data={{
                            Name: memberToDelete.userName,
                            Email: memberToDelete.userEmail || 'N/A',
                            Role: memberToDelete.role === 'lead' ? 'Lead' : 'Member',
                        }}
                    />
                )}
            </DeleteConfirmationDialog>
        </>
    );
}
