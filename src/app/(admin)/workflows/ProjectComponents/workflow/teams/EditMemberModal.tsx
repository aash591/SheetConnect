'use client';

import { useState, useEffect } from 'react';
import { UserCog, Loader2 } from 'lucide-react';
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

interface TeamMember {
    id: string;
    userId: string;
    userName: string;
    userEmail?: string;
    role: 'member' | 'lead';
    joinedAt: string;
}

interface EditMemberModalProps {
    open: boolean;
    onClose: () => void;
    onSuccess: () => void;
    teamId: string;
    teamName: string;
    memberId: string | null;
}

export default function EditMemberModal({
    open,
    onClose,
    onSuccess,
    teamId,
    teamName,
    memberId
}: EditMemberModalProps) {
    const [loading, setLoading] = useState(false);
    const [fetchingMember, setFetchingMember] = useState(false);
    const [error, setError] = useState('');
    const [member, setMember] = useState<TeamMember | null>(null);
    const [role, setRole] = useState<'member' | 'lead'>('member');

    useEffect(() => {
        if (open && memberId) {
            fetchMember();
            setError('');
        }
    }, [open, memberId]);

    useEffect(() => {
        if (!memberId) {
            setMember(null);
            setError('');
        }
    }, [memberId]);

    const fetchMember = async () => {
        if (!memberId) return;

        setFetchingMember(true);
        try {
            const response = await fetch(`/api/admin/teams/${teamId}/members/${memberId}`, {
                credentials: 'include',
            });
            const data = await response.json();
            if (data.success) {
                setMember(data.data);
                setRole(data.data.role);
            } else {
                setError('Failed to load member details');
            }
        } catch (err) {
            console.error('Failed to fetch member:', err);
            setError('Failed to load member details');
        } finally {
            setFetchingMember(false);
        }
    };

    const handleSubmit = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!memberId || !member) return;

        setLoading(true);
        setError('');

        try {
            const response = await fetch(`/api/admin/teams/${teamId}/members/${memberId}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ role }),
            });

            const data = await response.json();
            if (data.success) {
                onSuccess();
                onClose();
            } else {
                setError(data.error || 'Failed to update member');
            }
        } catch (err) {
            console.error('Failed to update member:', err);
            setError('Failed to update member. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            title="Edit Team Member"
            description={`Save this member’s role and sync their open tasks in ${teamName}.`}
            icon={<UserCog className="h-5 w-5" />}
            footer={
                <>
                    <ModalButtonSecondary onClick={onClose} disabled={loading || fetchingMember}>
                        Cancel
                    </ModalButtonSecondary>
                    <ModalButtonPrimary
                        onClick={handleSubmit}
                        disabled={loading || fetchingMember || !member}
                        loading={loading}
                        loadingText="Updating..."
                    >
                        Update Member
                    </ModalButtonPrimary>
                </>
            }
        >
            <ModalFields>
                {error && <ModalError>{error}</ModalError>}

                {fetchingMember ? (
                    <div className="flex items-center justify-center py-8">
                        <div className="flex flex-col items-center gap-3">
                            <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
                            <span className="text-sm text-slate-500">Loading member details...</span>
                        </div>
                    </div>
                ) : member ? (
                    <>
                        <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200">
                            <div className="text-sm font-semibold text-slate-700 mb-2">Member:</div>
                            <div className="font-medium text-slate-900">{member.userName}</div>
                            <div className="text-sm text-slate-600 mt-1">
                                {member.userEmail}
                            </div>
                        </div>

                        <ModalField>
                            <ModalLabel htmlFor="role" required>Role</ModalLabel>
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
                ) : null}
            </ModalFields>
        </Modal>
    );
}
