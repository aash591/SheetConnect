'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { getCSRFToken } from '@/lib/shared/security/csrf';
import { SETUP_PASSWORD_HINT, setupPasswordError } from '@/lib/shared/auth/setup-password';
import { TenantLogo } from '@/components/ui/TenantLogo';

export function SetupForm() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') || '');
    const passwordError = setupPasswordError(password);
    if (passwordError) { setError(passwordError); return; }
    if (password !== form.get('confirmation')) { setError('Passwords do not match.'); return; }
    setBusy(true);
    setError('');
    try {
      const token = await getCSRFToken();
      if (!token) throw new Error('Could not prepare setup. Refresh the page and try again.');
      const response = await fetch('/api/setup', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'x-csrf-token': token },
        body: JSON.stringify({ name: form.get('name'), email: form.get('email'), password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not create your account.');
      router.replace('/login');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create your account.');
      setBusy(false);
    }
  }

  const inputClass = 'mt-1 w-full rounded-lg border border-input bg-card px-3 py-2.5 text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20';
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-5 py-10 text-foreground">
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-7 shadow-sm">
        <TenantLogo width={160} className="mb-7" />
        <h1 className="text-2xl font-semibold tracking-tight">Welcome to SheetConnect</h1>
        <p className="mt-2 text-sm text-muted-foreground">Create your admin account to start your workspace.</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <label className="block text-sm font-medium">Your name<input className={inputClass} name="name" autoComplete="name" maxLength={255} required /></label>
          <label className="block text-sm font-medium">Email<input className={inputClass} name="email" type="email" autoComplete="email" maxLength={255} required /></label>
          <label className="block text-sm font-medium">Password<input className={inputClass} name="password" type="password" autoComplete="new-password" minLength={6} maxLength={72} required /><span className="mt-1 block text-xs font-normal text-muted-foreground">{SETUP_PASSWORD_HINT}</span></label>
          <label className="block text-sm font-medium">Confirm password<input className={inputClass} name="confirmation" type="password" autoComplete="new-password" minLength={6} maxLength={72} required /></label>
          {error && <p role="alert" className="text-sm text-[var(--error)]">{error}</p>}
          <button disabled={busy} className="w-full rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60">{busy ? 'Creating account…' : 'Create admin account'}</button>
        </form>
      </section>
    </main>
  );
}
