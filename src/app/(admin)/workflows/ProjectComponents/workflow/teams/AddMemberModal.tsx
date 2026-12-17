'use client';

import { useState, useEffect, useMemo } from 'react';
import { Loader2, UserPlus, Search, Check } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import {
    Modal,
    ModalButtonPrimary,
    ModalButtonSecondary,
    ModalFields,
    ModalField,
    ModalLabel,
    ModalError,
} from '@/components/ui/Modal';

interface AdminUser {
    id: string;
    name: string;
    email?: string;
    phone?: string;
}

interface AddMemberModalProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    teamId: string;
    teamName: string;
    existingMemberIds: string[];
}

export default function AddMemberModal({
    open,
    onClose,
    onSuccess,
    teamId,
    teamName,
    existingMemberIds
}: AddMemberModalProps) {
    const [loading, setLoading] = useState(false);
    const [fetchingUsers, setFetchingUsers] = useState(false);
    const [error, setError] = useState('');
    const [allUsers, setAllUsers] = useState<AdminUser[]>([]);
    const [apiUsers, setApiUsers] = useState<AdminUser[]>([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedUserId, setSelectedUserId] = useState<string>('');
    const [role, setRole] = useState<'member' | 'lead'>('member');

    useEffect(() => {
        if (open) {
            setSelectedUserId('');
            setSearchQuery('');
            setRole('member');
            setError('');
            setAllUsers([]);
            fetchUsers('');
        }
    }, [open]);

    useEffect(() => {
        if (!open) return;

        const timeoutId = setTimeout(() => {
            fetchUsers(searchQuery);
        }, 300);

        return () => clearTimeout(timeoutId);
    }, [searchQuery, open]);

    const fetchUsers = async (search: string) => {
        setFetchingUsers(true);
        try {
            const url = search.trim()
                ? `/api/admin/teams/${teamId}/available-users?search=${encodeURIComponent(search.trim())}`
                : `/api/admin/teams/${teamId}/available-users`;

            const response = await fetch(url, {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                setApiUsers(data.data);
                setAllUsers(data.data);
            } else {
                setError('Failed to load users');
                setApiUsers([]);
                setAllUsers([]);
            }
        } catch (err) {
            console.error('Failed to fetch users:', err);
            setError('Failed to load users');
            setApiUsers([]);
            setAllUsers([]);
        } finally {
            setFetchingUsers(false);
        }
    };

    const selectedUser = useMemo(() => {
        return allUsers.find(user => user.id === selectedUserId);
    }, [allUsers, selectedUserId]);

    const availableUsers = useMemo(() => {
        return allUsers.filter(user => !existingMemberIds.includes(user.id));
    }, [allUsers, existingMemberIds]);

    const handleSubmit = async () => {
        if (!selectedUserId) return;

        setLoading(true);
        setError('');

        try {
            const response = await fetch(`/api/admin/teams/${teamId}/members`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    userId: selectedUserId,
                    role,
                }),
            });

            const data = await response.json();
            if (data.success) {
                onSuccess();
                onClose();
            } else {
                setError(data.error || 'Failed to add member');
            }
        } catch (err) {
            console.error('Failed to add member:', err);
            setError('Failed to add member. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            descriptionClassName="text-xs sm:text-sm"
            title={`Add Member to ${teamName}`}
            description="Search and select a user to add to this team."
            icon={<UserPlus className="h-5 w-5" />}
            size="lg"
            footer={
                <>
                    <ModalButtonSecondary className="flex-1 px-3 sm:flex-none sm:px-6" onClick={onClose} disabled={loading}>
                        Cancel
                    </ModalButtonSecondary>
                    <ModalButtonPrimary
                        onClick={handleSubmit}
                        disabled={loading || !selectedUserId || availableUsers.length === 0 || existingMemberIds.includes(selectedUserId)}
                        loading={loading}
                        loadingText="Adding..."
                        className="flex-1 px-3 sm:flex-none sm:px-6"
                    >
                        Add Member
                    </ModalButtonPrimary>
                </>
            }
        >
            <ModalFields>
                {error && <ModalError>{error}</ModalError>}

                {/* Search Bar */}
                <ModalField>
                    <ModalLabel htmlFor="search">Search Users</ModalLabel>
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                            id="search"
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search by name, email, or phone..."
                            className="premium-input pl-10"
                            autoFocus
                        />
                    </div>
                </ModalField>

                {/* User List */}
                {fetchingUsers ? (
                    <div className="flex items-center justify-center py-12">
                        <div className="flex flex-col items-center gap-3">
                            <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
                            <span className="text-sm text-slate-500">Loading users...</span>
                        </div>
                    </div>
                ) : apiUsers.length === 0 ? (
                    <div className="p-4 border border-slate-200 rounded-2xl bg-slate-50">
                        <span className="text-sm text-slate-600">
                            {searchQuery.trim()
                                ? `No users found matching "${searchQuery}".`
                                : 'No users available.'}
                        </span>
                    </div>
                ) : availableUsers.length === 0 && !searchQuery.trim() ? (
                    <div className="p-4 border border-yellow-200 rounded-2xl bg-yellow-50">
                        <span className="text-sm text-status-yellow">
                            All available users are already in this team.
                        </span>
                    </div>
                ) : availableUsers.length === 0 && searchQuery.trim() ? (
                    <div className="p-4 border border-yellow-200 rounded-2xl bg-yellow-50">
                        <span className="text-sm text-status-yellow">
                            The user &quot;{searchQuery}&quot; is already in this team.
                        </span>
                    </div>
                ) : (
                    <ModalField>
                        <ModalLabel>
                            Select User ({availableUsers.length} {availableUsers.length === 1 ? 'user' : 'users'} available)
                        </ModalLabel>
                        <div className="max-h-[clamp(12rem,32dvh,18rem)] overflow-x-hidden overflow-y-auto rounded-xl border border-slate-200 sm:max-h-[300px] sm:rounded-2xl">
                            {allUsers.map((user) => {
                                const isInThisTeam = existingMemberIds.includes(user.id);
                                const isSelected = selectedUserId === user.id;
                                const canSelect = !isInThisTeam;

                                return (
                                    <button
                                        key={user.id}
                                        type="button"
                                        disabled={!canSelect}
                                        onClick={() => canSelect && setSelectedUserId(user.id)}
                                        className={`w-full border-b border-slate-100 px-3 py-2.5 text-left transition-colors last:border-b-0 sm:px-4 sm:py-3 ${!canSelect
                                            ? 'bg-slate-50 cursor-not-allowed opacity-60'
                                            : isSelected
                                                ? 'bg-primary/5 border-l-4 border-l-primary hover:bg-primary/10'
                                                : 'hover:bg-slate-50'
                                            }`}
                                    >
                                        <div className="flex items-center justify-between">
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <div className="truncate text-sm font-medium text-slate-900 sm:text-base">{user.name}</div>
                                                    {isSelected && canSelect && (
                                                        <Check className="h-4 w-4 text-primary flex-shrink-0" />
                                                    )}
                                                    {isInThisTeam && (
                                                        <span className="text-xs px-2 py-0.5 bg-green-100 text-status-green rounded-full">
                                                            Already in team
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="mt-0.5 truncate text-xs text-slate-500 sm:mt-1 sm:text-sm">
                                                    {user.email && <span>{user.email}</span>}
                                                    {user.phone && (
                                                        <span className="ml-2">• {user.phone}</span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </ModalField>
                )}

                {/* Selected User Info & Role Selection */}
                {selectedUser && (
                    <>
                        {/* Selected-user summary intentionally omitted; selection is shown in the user list.
                            <div className="font-medium text-slate-900">{selectedUser.name}</div>
                            <div className="text-sm text-slate-600 mt-1">
                                {selectedUser.email} {selectedUser.phone && `• ${selectedUser.phone}`}
                            </div>
                        */}

                        <ModalField>
                            <ModalLabel htmlFor="role">Role</ModalLabel>
                            <Select value={role} onValueChange={(value) => setRole(value as 'member' | 'lead')}>
                                <SelectTrigger id="role" className="premium-input">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="z-[99999] bg-card">
                                    <SelectItem value="member">Member</SelectItem>
                                    <SelectItem value="lead">Lead</SelectItem>
                                </SelectContent>
                            </Select>
                        </ModalField>
                    </>
                )}
            </ModalFields>
        </Modal>
    );
}
