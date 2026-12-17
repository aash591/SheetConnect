'use client';

import { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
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

interface ChangePasswordModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

interface PasswordFormState {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
}

const EMPTY_FORM: PasswordFormState = {
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
};

export function ChangePasswordModal({ open, onOpenChange }: ChangePasswordModalProps) {
    const toast = useToast();
    const [form, setForm] = useState<PasswordFormState>(EMPTY_FORM);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [showCurrentPassword, setShowCurrentPassword] = useState(false);
    const [showNewPassword, setShowNewPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    useEffect(() => {
        if (!open) {
            setForm(EMPTY_FORM);
            setLoading(false);
            setError(null);
            setShowCurrentPassword(false);
            setShowNewPassword(false);
            setShowConfirmPassword(false);
        }
    }, [open]);

    const normalized = useMemo(() => ({
        currentPassword: form.currentPassword.trim(),
        newPassword: form.newPassword.trim(),
        confirmPassword: form.confirmPassword.trim(),
    }), [form]);

    const closeModal = () => {
        if (loading) return;
        onOpenChange(false);
    };

    const canSubmit = (
        normalized.currentPassword.length > 0 &&
        normalized.newPassword.length > 0 &&
        normalized.confirmPassword.length > 0
    );

    const handleSubmit = async () => {
        setError(null);

        if (!canSubmit) {
            setError('All password fields are required.');
            return;
        }

        if (normalized.newPassword.length < 8) {
            setError('New password must be at least 8 characters.');
            return;
        }

        if (normalized.newPassword !== normalized.confirmPassword) {
            setError('New password and confirmation do not match.');
            return;
        }

        if (normalized.currentPassword === normalized.newPassword) {
            setError('New password must be different from current password.');
            return;
        }

        setLoading(true);

        try {
            const response = await fetch('/api/admin/auth/change-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({
                    currentPassword: normalized.currentPassword,
                    newPassword: normalized.newPassword,
                }),
            });

            const result = await response.json().catch(() => null);
            const responseMessage = result?.message || 'Failed to update password.';

            if (!response.ok || !result?.success) {
                setError(responseMessage);
                return;
            }

            onOpenChange(false);
            toast.success('Password changed successfully.');
        } catch {
            setError('An unexpected error occurred while changing password.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <Modal
            isOpen={open}
            onClose={closeModal}
            title="Change Password"
            description="Update your account password securely."
            icon={<KeyRound className="h-5 w-5" />}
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
                        disabled={loading || !canSubmit}
                        loading={loading}
                        loadingText="Updating..."
                        className="order-1 w-full sm:order-2 sm:w-auto"
                    >
                        Update Password
                    </ModalButtonPrimary>
                </div>
            )}
        >
            <form
                id="change-password-form"
                onSubmit={(e) => {
                    e.preventDefault();
                    void handleSubmit();
                }}
            >
                <ModalFields>
                    {error && <ModalError>{error}</ModalError>}

                    <ModalField>
                        <ModalLabel htmlFor="change-password-current" required>Current Password</ModalLabel>
                        <div className="relative">
                            <Input
                                id="change-password-current"
                                name="change-password-current"
                                type={showCurrentPassword ? 'text' : 'password'}
                                value={form.currentPassword}
                                onChange={(e) => setForm((prev) => ({ ...prev, currentPassword: e.target.value }))}
                                placeholder="Enter current password"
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
                    </ModalField>

                    <ModalField>
                        <ModalLabel htmlFor="change-password-new" required>New Password</ModalLabel>
                        <div className="relative">
                            <Input
                                id="change-password-new"
                                name="change-password-new"
                                type={showNewPassword ? 'text' : 'password'}
                                value={form.newPassword}
                                onChange={(e) => setForm((prev) => ({ ...prev, newPassword: e.target.value }))}
                                placeholder="At least 8 characters"
                                className="premium-input pr-10"
                                autoComplete="new-password"
                                disabled={loading}
                            />
                            <button
                                type="button"
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                                onClick={() => setShowNewPassword((prev) => !prev)}
                                disabled={loading}
                            >
                                {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                        </div>
                    </ModalField>

                    <ModalField>
                        <ModalLabel htmlFor="change-password-confirm" required>Confirm New Password</ModalLabel>
                        <div className="relative">
                            <Input
                                id="change-password-confirm"
                                name="change-password-confirm"
                                type={showConfirmPassword ? 'text' : 'password'}
                                value={form.confirmPassword}
                                onChange={(e) => setForm((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                                placeholder="Retype new password"
                                className="premium-input pr-10"
                                autoComplete="new-password"
                                disabled={loading}
                            />
                            <button
                                type="button"
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                                onClick={() => setShowConfirmPassword((prev) => !prev)}
                                disabled={loading}
                            >
                                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                        </div>
                    </ModalField>
                </ModalFields>

                <button type="submit" className="hidden" aria-hidden="true" />
            </form>
        </Modal>
    );
}

