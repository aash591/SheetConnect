'use client';

import { useState, useEffect, useMemo } from 'react';
import { useParams } from 'next/navigation';
import { AlertCircle } from 'lucide-react';
import { TenantLogo } from '@/components/ui/TenantLogo';
import { ActionFormPreview, type ActionFormSubmitSuccessPayload } from '@workflows/Actions/ActionForm';
import SubmissionSuccessModal from '@workflows/Actions/ActionsDashboard/SubmissionSuccessModal';
import { Skeleton, SkeletonForm } from '@/components/ui/Skeleton';

interface PublicFormData {
    id: string;
    name: string;
    description?: string | null;
    tableId: string | null;
    tableName: string | null;
    projectId?: string | null;
    formConfig: any;
    isActive: boolean;
}

/**
 * Generate a form session token for timing validation
 * This token encodes the timestamp when the form was loaded
 */
function generateFormSessionToken(): string {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 15);
    const tokenData = `${timestamp}:${random}`;
    // Use btoa for base64 encoding in browser
    return btoa(tokenData);
}

export default function PublicFormPage() {
    const params = useParams();
    const formName = params.formName as string;
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [formData, setFormData] = useState<PublicFormData | null>(null);
    const [showSubmitSuccessModal, setShowSubmitSuccessModal] = useState(false);
    const [submittedFields, setSubmittedFields] = useState<ActionFormSubmitSuccessPayload['submittedFields']>([]);

    // Generate session token once when form loads (memoized to prevent regeneration)
    const formSessionToken = useMemo(() => generateFormSessionToken(), []);

    useEffect(() => {
        if (!formName) return;

        const fetchForm = async () => {
            setLoading(true);
            setError(null);
            try {
                const response = await fetch(`/api/public/forms/${formName}`);
                const data = await response.json();

                if (data.success && data.data) {
                    setFormData(data.data);
                } else {
                    // Use generic error message for security
                    setError('This form is not available.');
                }
            } catch (err) {
                console.error('Failed to fetch form:', err);
                // Use generic error message for security
                setError('Unable to load form. Please try again later.');
            } finally {
                setLoading(false);
            }
        };

        fetchForm();
    }, [formName]);

    const handleSubmitSuccess = (payload?: ActionFormSubmitSuccessPayload) => {
        setSubmittedFields(payload?.submittedFields || []);
        setShowSubmitSuccessModal(true);
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-background px-3 py-3 sm:px-5 sm:py-5">
                <div className="mx-auto max-w-2xl space-y-3">
                    {/* Logo skeleton */}
                    <div className="flex items-center">
                        <Skeleton className="h-9 w-36 rounded" />
                    </div>

                    {/* Form skeleton */}
                    <div className="overflow-hidden">
                        <div className="flex flex-col rounded-lg border border-border bg-card">
                            {/* Header skeleton */}
                            <div className="shrink-0 border-b border-border px-4 py-3 sm:px-5">
                                <Skeleton className="h-6 w-48 rounded" />
                                <Skeleton className="h-4 w-64 mx-auto rounded" />
                            </div>

                            {/* Form fields skeleton */}
                            <div className="flex-1 p-3 sm:p-6">
                                <SkeletonForm
                                    fields={4}
                                    withTitle={false}
                                    withButtons={false}
                                />
                            </div>

                            {/* Footer skeleton */}
                            <div className="shrink-0 border-t border-border px-4 py-2.5 sm:px-5">
                                <div className="flex items-center gap-2 sm:gap-3 sm:justify-end">
                                    <Skeleton className="h-10 w-20 sm:w-24 rounded-lg flex-1 sm:flex-none" />
                                    <Skeleton className="h-10 w-28 sm:w-32 rounded-lg flex-1 sm:flex-none" />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    if (error || !formData) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-background p-4">
                <div className="w-full max-w-md rounded-lg border border-border bg-card p-4">
                    <AlertCircle className="mb-2 size-5 text-status-red" />
                    <h2 className="mb-1 text-base font-semibold text-foreground">Form not available</h2>
                    <p className="text-sm text-muted-foreground">{error || 'The form you are looking for is not available.'}</p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-background px-3 py-3 sm:px-5 sm:py-5">
            <div className="mx-auto max-w-2xl space-y-3">
                {/* Logo */}
                <div className="flex items-center">
                    <TenantLogo width={148} className="object-contain" />
                </div>

                {/* Form */}
                <div>
                    <ActionFormPreview
                        workflow={{
                            ...formData,
                            teamName: null,
                            stageNumber: null,
                            canCreate: false,
                            canRead: true,
                            canUpdate: false,
                            canDelete: false,
                        }}
                        projectId={formData.projectId || undefined}
                        hideHeader={false}
                        readOnly={false}
                        hideRequiredToggle={true}
                        disableDrag={true}
                        excludeWhoDidFields={true} // Exclude who_did fields for public forms
                        isPublicForm={true} // Enable security measures
                        formSessionToken={formSessionToken} // Pass session token for timing validation
                        onSubmitSuccess={handleSubmitSuccess}
                    />
                </div>
            </div>

            <SubmissionSuccessModal
                open={showSubmitSuccessModal}
                onClose={() => setShowSubmitSuccessModal(false)}
                submittedFields={submittedFields}
                title="Submission Successful"
                description="Your form response has been submitted."
                emptyMessage="Your form response was submitted successfully."
            />
        </div>
    );
}
