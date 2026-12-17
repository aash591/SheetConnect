import { AdminLoginPageClient } from '@/components/login/AdminLoginPageClient';
import { getGoogleConfig } from '@/lib/shared/auth/google-auth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <AdminLoginPageClient googleEnabled={Boolean(getGoogleConfig())} signInError={error} />;
}
