import { AdminLoginPageClient } from '@/components/login/AdminLoginPageClient';
import { DatabaseUnavailable } from '@/components/login/DatabaseUnavailable';
import { getGoogleConfig } from '@/lib/shared/auth/google-auth';
import { getSetupPageStatus } from '@/lib/services/instance-setup';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const status = await getSetupPageStatus();
  if (status === 'unavailable') return <DatabaseUnavailable retryPath="/login" />;
  if (status === 'required') redirect('/setup');
  const { error } = await searchParams;
  return <AdminLoginPageClient googleEnabled={Boolean(getGoogleConfig())} signInError={error} />;
}
