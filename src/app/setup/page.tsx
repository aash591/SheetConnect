import { redirect } from 'next/navigation';
import { DatabaseUnavailable } from '@/components/login/DatabaseUnavailable';
import { getSetupPageStatus } from '@/lib/services/instance-setup';
import { SetupForm } from './setup-form';

export const dynamic = 'force-dynamic';

export default async function SetupPage() {
  const status = await getSetupPageStatus();
  if (status === 'unavailable') return <DatabaseUnavailable retryPath="/setup" />;
  if (status === 'complete') redirect('/login');
  return <SetupForm />;
}
