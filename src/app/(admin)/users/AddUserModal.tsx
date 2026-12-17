'use client';

import { useState, useEffect } from 'react';
import { UserPlus, Eye, EyeOff } from 'lucide-react';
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

interface AddUserModalProps {
    open: boolean;
    onClose: () => void;
    onSuccess: (user: any) => void;
    currentUserRole?: string;
}

interface UserFormData {
    name: string;
    email: string;
    phone: string;
    password: string;
    role: string;
}

export default function AddUserModal({ open, onClose, onSuccess, currentUserRole }: AddUserModalProps) {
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

    // Reset form when modal opens
    useEffect(() => {
        if (open) {
            setFormData({
                name: '',
                email: '',
                phone: '',
                password: '',
                role: 'member'
            });
            setError(null);
            setShowPassword(false);
        }
    }, [open]);

    const handleSubmit = async () => {
        setLoading(true);
        setError(null);

        try {
            const response = await fetch('/api/admin/admin-users', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(formData),
            });
            const data = await response.json();

            if (data.success) {
                onSuccess(data.data);
                onClose();
            } else {
                setError(data.message || 'Failed to create user');
            }
        } catch (err) {
            setError('An unexpected error occurred while creating user.');
            console.error('Create user error:', err);
        } finally {
            setLoading(false);
        }
    };

    return (
        <Modal
            isOpen={open}
            onClose={() => { if (!loading) onClose(); }}
            title="Add user"
            icon={<UserPlus className="h-5 w-5" />}
            footer={
                <>
                    <ModalButtonSecondary className="flex-1 px-3 sm:flex-none sm:px-6" onClick={onClose} disabled={loading}>
                        Cancel
                    </ModalButtonSecondary>
                    <ModalButtonPrimary
                        onClick={handleSubmit}
                        disabled={loading || !formData.name || !formData.email || !formData.password}
                        loading={loading}
                        loadingText="Creating..."
                        className="flex-1 px-3 sm:flex-none sm:px-6"
                    >
                        Create User
                    </ModalButtonPrimary>
                </>
            }
        >
            <ModalFields>
                {error && <ModalError>{error}</ModalError>}

                <ModalField>
                    <ModalLabel htmlFor="name" required>Name</ModalLabel>
                    <Input
                        id="name"
                        name="new-user-name"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        placeholder="Full name"
                        className="premium-input"
                        autoComplete="name"
                        autoFocus
                    />
                </ModalField>

                <ModalField>
                    <ModalLabel htmlFor="email" required>Email</ModalLabel>
                    <Input
                        id="email"
                        name="new-user-email"
                        type="email"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        placeholder="email@example.com"
                        className="premium-input"
                        autoComplete="email"
                    />
                </ModalField>

                <ModalField>
                    <ModalLabel htmlFor="phone">Phone Number</ModalLabel>
                    <Input
                        id="phone"
                        name="new-user-phone"
                        type="tel"
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        placeholder="Optional"
                        className="premium-input"
                        autoComplete="tel"
                    />
                </ModalField>

                <ModalField>
                    <ModalLabel htmlFor="password" required>Password</ModalLabel>
                    <div className="relative">
                        <Input
                            id="password"
                            name="new-user-password"
                            type={showPassword ? "text" : "password"}
                            value={formData.password}
                            onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                            placeholder="Create a strong password"
                            className="premium-input pr-10"
                            autoComplete="new-password"
                        />
                        <button
                            type="button"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                            onClick={() => setShowPassword(!showPassword)}
                        >
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                    </div>
                </ModalField>

                <ModalField>
                    <ModalLabel htmlFor="role">Role</ModalLabel>
                    <Select value={formData.role} onValueChange={(value) => setFormData({ ...formData, role: value })}>
                        <SelectTrigger id="role" className="premium-input">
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
                </ModalField>
            </ModalFields>
        </Modal>
    );
}
