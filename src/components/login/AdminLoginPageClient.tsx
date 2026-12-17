'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { useCSRF } from '@/lib/shared/security/client-csrf';
import { AuthFormLayout } from '@/components/ui/AuthFormLayout';
import { ColorThemeToggle } from '@/components/ui/ColorThemeToggle';
import { useAppConfig } from '@/components/providers/AppConfigProvider';
import {
  clearAdminRouteRestoreState,
  getLastAdminRoute
} from '@/lib/admin-route-storage';

const APP_VERSION = process.env.NEXT_PUBLIC_VER;

// Keys match the error codes the Google sign-in routes send back.
const GOOGLE_ERRORS: Record<string, string> = {
  google_unavailable: 'Google sign-in is not set up.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_failed: 'Google sign-in failed. Please try again.',
  google_unverified: 'Google sign-in needs a Gmail or Google Workspace email. Sign in with your password instead.',
  google_no_account: 'No active account uses this Google email. Ask your admin to add it to your account.',
};

interface AdminLoginPageClientProps {
  googleEnabled: boolean;
  signInError?: string;
}

export function AdminLoginPageClient({ googleEnabled, signInError }: AdminLoginPageClientProps) {
  const { appName } = useAppConfig();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(
    signInError && Object.hasOwn(GOOGLE_ERRORS, signInError) ? GOOGLE_ERRORS[signInError] : ''
  );
  const [checkingSession, setCheckingSession] = useState(true);
  const router = useRouter();
  const { csrfToken, refreshToken } = useCSRF();
  const getPostLoginRoute = () => getLastAdminRoute() || '/dashboard';

  // In installed PWA, back-navigation can serve the login page from cache.
  // Check if user already has a valid session and redirect them away.
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 5000);

    fetch('/api/admin/auth/me', { credentials: 'include', signal: controller.signal })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data.success) {
          clearAdminRouteRestoreState();
          router.replace(getPostLoginRoute());
        } else if (!cancelled) {
          setCheckingSession(false);
        }
      })
      .catch(() => {
        if (!cancelled) setCheckingSession(false);
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checkingSession || loading) return;

    setLoading(true);
    setError('');

    try {
      let token = csrfToken;
      if (!token) {
        token = await refreshToken();
        if (!token) {
          setError(navigator.onLine
            ? 'Couldn’t start sign-in. Refresh the page and try again.'
            : 'You’re offline. Reconnect and try again.');
          return;
        }
      }

      const submitLogin = (csrf: string) => fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf
        },
        credentials: 'include',
        body: JSON.stringify({ email, password })
      });

      let response = await submitLogin(token);
      let data = await response.json();

      // The page can remain open beyond the CSRF cookie's ten-minute lifetime.
      // Refresh the double-submit token and retry exactly once in that case.
      if (response.status === 403 && data.code === 'CSRF_INVALID') {
        const freshToken = await refreshToken();
        if (freshToken) {
          response = await submitLogin(freshToken);
          data = await response.json();
        }
      }

      if (data.success) {
        clearAdminRouteRestoreState();
        router.push(getPostLoginRoute());
      } else {
        setError(data.error || 'Couldn’t sign in. Please try again.');
      }
    } catch (err) {
      console.error('Login error:', err);
      setError(navigator.onLine
        ? 'Couldn’t reach the sign-in service. Please try again.'
        : 'You’re offline. Reconnect and try again.');
    } finally {
      setLoading(false);
    }
  };

  const submitLabel = loading ? 'Signing in…' : checkingSession ? 'Checking session…' : 'Sign in';
  const PasswordIcon = showPassword ? EyeOff : Eye;

  return (
    <AuthFormLayout>
      <h1 className="form-title" id="sign-in-title">Sign in to {appName}</h1>

      <form onSubmit={handleSubmit} className="form-fields">
        {error && <p role="alert" className="form-error">{error}</p>}

        <div className="form-field">
          <Label htmlFor="email" className="form-label">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={loading}
            className="form-input"
          />
        </div>

        <div className="form-field">
          <Label htmlFor="password" className="form-label">Password</Label>
          <div className="form-input-container">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={loading}
              className="form-input form-input-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              disabled={loading}
              className="form-toggle-button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-controls="password"
            >
              <PasswordIcon className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <Button type="submit" className="form-button" disabled={checkingSession || loading}>
          {submitLabel}
        </Button>
        <span role="status" className="sr-only">
          {checkingSession || loading ? submitLabel : ''}
        </span>

        {googleEnabled && (
          <>
            <div className="form-separator" aria-hidden="true">or</div>
            {/* A full page load because the server redirects to Google. */}
            <a href="/api/admin/auth/google" className="form-google-button">
              <svg className="h-[18px] w-[18px]" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              Continue with Google
            </a>
          </>
        )}
      </form>

      <footer className="form-footer">
        <div>
          &copy; {new Date().getFullYear()}{' '}
          <a
            href="https://www.instagram.com/aash591_?igsh=NHFydDJuM2ZxN2U2"
            target="_blank"
            rel="noopener noreferrer"
            className="underline-offset-2 hover:underline"
          >
            aash591
          </a>
          . All rights reserved.
          {APP_VERSION && <span className="mt-1 block">Ver {APP_VERSION}</span>}
        </div>
        <ColorThemeToggle />
      </footer>
    </AuthFormLayout>
  );
}
