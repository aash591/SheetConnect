import { redirect } from 'next/navigation';
import { isSetupRequired } from '@/lib/services/instance-setup';
import { SetupForm } from './setup-form';

export const dynamic = 'force-dynamic';

export default async function SetupPage() {
  if (!await isSetupRequired()) redirect('/login');
  return <SetupForm />;
}
