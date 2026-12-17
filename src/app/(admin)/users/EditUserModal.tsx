'use client';

import { useState, useEffect } from 'react';
import { UserCog, Eye, EyeOff } from 'lucide-react';
import { Input } from '@/components/ui/Input';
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
    email: string;
    phone: string | null;
    role: string;
    is_active: boolean;
    created_at: string;
    last_login: string | null;
}

interface EditUserModalProps {
    open: boolean;
    onClose: () => void;
    onSuccess: (user: AdminUser) => void;
    user: AdminUser | null;
    currentUserRole?: string;
}

interface UserFormData {
    name: string;
    email: string;
    phone: string;
    password: string;
    role: string;
}

export default function EditUserModal({ open, onClose, onSuccess, user, currentUserRole }: EditUserModalProps) {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [showPassword, setShowPassword] = useState(false);
    const [formData, setFormData] = useState<UserFormData>({
        name: '',
        email: '',
        phone: '',
        password: '',
        role: 'member'
    });

    // Populate form when user changes or modal opens
    useEffect(() => {
        if (open && user) {
            // Normalize role: convert 'user' to 'member' for backward compatibility
            const normalizedRole = user.role === 'user' ? 'member' : user.role;

            setFormData({
                name: user.name,
                email: user.email,
                phone: user.phone || '',
                password: '', // Don't pre-fill password
                role: normalizedRole || 'member'
            });
            setError(null);
            setShowPassword(false);
        }
    }, [open, user]);

    const handleSubmit = async () => {
        if (!user) return;

        setLoading(true);
        setError(null);

        try {
            const response = await fetch(`/api/admin/admin-users/${user.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(formData),
            });
            const data = await response.json();

            if (data.success) {
                onSuccess(data.data);
                onClose();
            } else {
                setError(data.message || 'Failed to update user');
            }
        } catch (err) {
            setError('An unexpected error occurred while updating user.');
            console.error('Update user error:', err);
        } finally {
            setLoading(false);
        }
    };

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            descriptionClassName="truncate text-xs sm:text-sm"
            title="Edit User"
            description={`Update the details for ${user?.name || 'this user'}.`}
            icon={<UserCog className="h-5 w-5" />}
            footer={
                <>
                    <ModalButtonSecondary className="flex-1 px-3 sm:flex-none sm:px-6" onClick={onClose} disabled={loading}>
                        Cancel
                    </ModalButtonSecondary>
                    <ModalButtonPrimary
                        onClick={handleSubmit}
                        disabled={loading || !formData.name || !formData.email}
                        loading={loading}
                        loadingText="Saving..."
                        className="flex-1 px-3 sm:flex-none sm:px-6"
                    >
                        Save Changes
                    </ModalButtonPrimary>
                </>
            }
        >
            <ModalFields>
                {error && <ModalError>{error}</ModalError>}

                <ModalField>
                    <ModalLabel htmlFor="edit-name" required>Name</ModalLabel>
                    <Input
                        id="edit-name"
                        name="edit-user-name"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        placeholder="Full name"
                        className="premium-input"
                        autoComplete="name"
                        autoFocus
                    />
                </ModalField>

                <ModalField>
                    <ModalLabel htmlFor="edit-email" required>Email</ModalLabel>
                    <Input
                        id="edit-email"
                        name="edit-user-email"
                        type="email"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        placeholder="email@example.com"
                        className="premium-input"
                        autoComplete="email"
                    />
                </ModalField>

                <ModalField>
                    <ModalLabel htmlFor="edit-phone">Phone Number</ModalLabel>
                    <Input
                        id="edit-phone"
                        name="edit-user-phone"
                        type="tel"
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        placeholder="Optional"
                        className="premium-input"
                        autoComplete="tel"
                    />
                </ModalField>

                <ModalField>
                    <ModalLabel htmlFor="edit-password">New Password</ModalLabel>
                    <div className="relative">
                        <Input
                            id="edit-password"
                            name="edit-user-password"
                            type={showPassword ? "text" : "password"}
                            value={formData.password}
                            onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                            placeholder="Leave blank to keep current password"
                            className="premium-input pr-10"
                            autoComplete="new-password"
                        />
                        <button
                            type="button"
                            className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-500 hover:text-gray-700"
                            onClick={() => setShowPassword(!showPassword)}
                        >
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                    </div>
                </ModalField>

                <ModalField>
                    <ModalLabel htmlFor="edit-role">Role</ModalLabel>
                    <Select
                        value={formData.role || 'member'}
                        onValueChange={(value) => setFormData({ ...formData, role: value })}
                        disabled={user?.role === 'super_admin' && currentUserRole !== 'super_admin'}
                        key={`role-select-${user?.id}-${formData.role}`}
                    >
                        <SelectTrigger id="edit-role" className="premium-input" disabled={user?.role === 'super_admin' && currentUserRole !== 'super_admin'}>
                            <SelectValue placeholder="Select role" />
                        </SelectTrigger>
                        <SelectContent className="z-[99999] bg-card">
                            {currentUserRole === 'super_admin' && (
                                <SelectItem value="super_admin">
                                    <span className="font-medium text-status-purple">Super Admin</span>
                                    <span className="text-xs text-gray-500 ml-2">- Full system access</span>
                                </SelectItem>
                            )}
                            <SelectItem value="admin">
                                <span className="font-medium text-status-blue">Admin</span>
                                <span className="text-xs text-gray-500 ml-2">- Project owner</span>
                            </SelectItem>
                            <SelectItem value="member">
                                <span className="font-medium text-gray-600">Member</span>
                                <span className="text-xs text-gray-500 ml-2">- Team member</span>
                            </SelectItem>
                        </SelectContent>
                    </Select>
                    {user?.role === 'super_admin' && currentUserRole !== 'super_admin' && (
                        <p className="text-xs text-status-amber mt-1">Only super administrators can edit super administrator accounts</p>
                    )}
                </ModalField>
            </ModalFields>
        </Modal>
    );
}
