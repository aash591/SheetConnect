import { AdminLoginPageClient } from '@/components/login/AdminLoginPageClient';
import { getGoogleConfig } from '@/lib/shared/auth/google-auth';
import { isSetupRequired } from '@/lib/services/instance-setup';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await isSetupRequired()) redirect('/setup');
  const { error } = await searchParams;
  return <AdminLoginPageClient googleEnabled={Boolean(getGoogleConfig())} signInError={error} />;
}
