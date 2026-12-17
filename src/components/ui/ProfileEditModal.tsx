'use client';

import { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, UserCog } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import {
    Modal,
    ModalButtonPrimary,
    ModalButtonSecondary,
    ModalError,
    ModalField,
    ModalFields,
    ModalLabel,
} from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

export interface AdminUserProfile {
    id: string;
    name: string;
    email: string;
    role: string;
    lastLogin: string | null;
}

interface ProfileEditModalProps {
    open: boolean;
    adminUser: AdminUserProfile | null;
    onOpenChange: (open: boolean) => void;
    onProfileUpdated: (user: AdminUserProfile) => void;
}

interface ProfileFormState {
    name: string;
    email: string;
    currentPassword: string;
}

const EMPTY_FORM: ProfileFormState = {
    name: '',
    email: '',
    currentPassword: '',
};

interface BaseProfileSnapshot {
    name: string;
    email: string;
}

const EMPTY_SNAPSHOT: BaseProfileSnapshot = {
    name: '',
    email: '',
};

export function ProfileEditModal({
    open,
    adminUser,
    onOpenChange,
    onProfileUpdated,
}: ProfileEditModalProps) {
    const toast = useToast();

    const [form, setForm] = useState<ProfileFormState>(EMPTY_FORM);
    const [baseProfile, setBaseProfile] = useState<BaseProfileSnapshot>(EMPTY_SNAPSHOT);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [showCurrentPassword, setShowCurrentPassword] = useState(false);

    useEffect(() => {
        if (!open || !adminUser) {
            setLoading(false);
            setError(null);
            setForm(EMPTY_FORM);
            setBaseProfile(EMPTY_SNAPSHOT);
            setShowCurrentPassword(false);
            return;
        }

        const nextSnapshot = {
            name: (adminUser.name ?? '').trim(),
            email: (adminUser.email ?? '').trim(),
        };

        setBaseProfile(nextSnapshot);
        setForm({
            ...nextSnapshot,
            currentPassword: '',
        });
        setError(null);
        setShowCurrentPassword(false);
    }, [open, adminUser]);

    const normalized = useMemo(() => ({
        name: form.name.trim(),
        email: form.email.trim(),
        currentPassword: form.currentPassword.trim(),
    }), [form]);

    const hasProfileChanges = useMemo(() => (
        normalized.name !== baseProfile.name ||
        normalized.email !== baseProfile.email
    ), [normalized, baseProfile]);

    const closeModal = () => {
        if (loading) return;
        onOpenChange(false);
    };

    const handleSubmit = async () => {
        if (!adminUser) return;

        setError(null);

        if (!normalized.name || !normalized.email) {
            setError('Name and email are required.');
            return;
        }

        if (!hasProfileChanges) {
            setError('No changes detected. Update at least one field before saving.');
            return;
        }

        if (!normalized.currentPassword) {
            setError('Current password is required to save profile changes.');
            return;
        }

        setLoading(true);

        try {
            const response = await fetch('/api/admin/auth/update-profile', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    name: normalized.name,
                    email: normalized.email,
                    currentPassword: normalized.currentPassword,
                }),
            });

            const result = await response.json().catch(() => null);
            const responseMessage = result?.message || 'Failed to update profile.';

            if (!response.ok || !result?.success) {
                setError(responseMessage);
                return;
            }

            const payload = result?.data ?? {};
            const updatedUser: AdminUserProfile = {
                ...adminUser,
                id: payload.id ?? adminUser.id,
                name: payload.name ?? normalized.name,
                email: payload.email ?? normalized.email,
                role: payload.role ?? adminUser.role,
                lastLogin: payload.lastLogin ?? payload.last_login ?? adminUser.lastLogin,
            };

            onProfileUpdated(updatedUser);
            onOpenChange(false);
            toast.success('Profile updated successfully.');
        } catch {
            setError('An unexpected error occurred while updating your profile.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <Modal
            isOpen={open}
            onClose={closeModal}
            title="Edit Profile"
            description="Update your account details using your current password."
            icon={<UserCog className="h-5 w-5" />}
            footer={(
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-3">
                    <ModalButtonSecondary
                        onClick={closeModal}
                        disabled={loading}
                        className="order-2 w-full sm:order-1 sm:w-auto"
                    >
                        Cancel
                    </ModalButtonSecondary>
                    <ModalButtonPrimary
                        onClick={handleSubmit}
                        disabled={loading || !hasProfileChanges || !normalized.currentPassword}
                        loading={loading}
                        loadingText="Saving..."
                        className="order-1 w-full sm:order-2 sm:w-auto"
                    >
                        Save Changes
                    </ModalButtonPrimary>
                </div>
            )}
        >
            <form
                id="profile-edit-form"
                onSubmit={(e) => {
                    e.preventDefault();
                    void handleSubmit();
                }}
            >
                <ModalFields>
                    {error && <ModalError>{error}</ModalError>}

                    <ModalField>
                        <ModalLabel htmlFor="profile-name" required>Name</ModalLabel>
                        <Input
                            id="profile-name"
                            name="profile-name"
                            value={form.name}
                            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                            placeholder="Full name"
                            className="premium-input"
                            autoComplete="name"
                            disabled={loading}
                        />
                    </ModalField>

                    <ModalField>
                        <ModalLabel htmlFor="profile-email" required>Email</ModalLabel>
                        <Input
                            id="profile-email"
                            name="profile-email"
                            type="email"
                            value={form.email}
                            onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
                            placeholder="you@example.com"
                            className="premium-input"
                            autoComplete="email"
                            disabled={loading}
                        />
                    </ModalField>

                    <ModalField>
                        <ModalLabel htmlFor="profile-current-password" required>Current Password</ModalLabel>
                        <div className="relative">
                            <Input
                                id="profile-current-password"
                                name="profile-current-password"
                                type={showCurrentPassword ? 'text' : 'password'}
                                value={form.currentPassword}
                                onChange={(e) => setForm((prev) => ({ ...prev, currentPassword: e.target.value }))}
                                placeholder="Required to save changes"
                                className="premium-input pr-10"
                                autoComplete="current-password"
                                disabled={loading}
                            />
                            <button
                                type="button"
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                                onClick={() => setShowCurrentPassword((prev) => !prev)}
                                disabled={loading}
                            >
                                {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                        </div>
                        <p className="text-xs text-slate-500 mt-1 ml-1">
                            Enter your current password to confirm profile updates.
                        </p>
                    </ModalField>
                </ModalFields>

                {/* Enables Enter key submission from inputs without changing footer button API. */}
                <button type="submit" className="hidden" aria-hidden="true" />
            </form>
        </Modal>
    );
}
