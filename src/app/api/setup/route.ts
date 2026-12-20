import { NextRequest, NextResponse } from 'next/server';
import { createInitialAdmin, isSetupRequired } from '@/lib/services/instance-setup';
import { validateDoubleSubmitCSRF } from '@/lib/shared/security/csrf';
import { checkRateLimit } from '@/lib/shared/security/rate-limiter';
import { setupPasswordError } from '@/lib/shared/auth/setup-password';

export const dynamic = 'force-dynamic';

function respond(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET() {
  try {
    return respond({ setupRequired: await isSetupRequired() });
  } catch (error) {
    console.error('Could not check installation setup:', error);
    return respond({ error: 'Could not connect to the database. Check the server logs.' }, 503);
  }
}

export async function POST(request: NextRequest) {
  if (!validateDoubleSubmitCSRF(request)) return respond({ error: 'Refresh the page and try again.' }, 403);
  const rate = checkRateLimit(request, 'auth');
  if (!rate.allowed) return respond({ error: 'Too many attempts. Try again later.' }, 429);
  try {
    if (!await isSetupRequired()) return respond({ error: 'Setup is already complete. Sign in instead.' }, 409);
    let body: unknown;
    try { body = await request.json(); } catch { return respond({ error: 'Invalid request.' }, 400); }
    const fields = body && typeof body === 'object' ? body as Record<string, unknown> : {};
    const name = typeof fields.name === 'string' ? fields.name.trim() : '';
    const email = typeof fields.email === 'string' ? fields.email.trim().toLowerCase() : '';
    const password = typeof fields.password === 'string' ? fields.password : '';
    if (!name || name.length > 255 || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return respond({ error: 'Enter your name and a valid email address.' }, 400);
    }
    const passwordError = setupPasswordError(password);
    if (passwordError) return respond({ error: passwordError }, 400);
    if (!await createInitialAdmin({ name, email, password })) return respond({ error: 'Setup is already complete. Sign in instead.' }, 409);
    return respond({ success: true }, 201);
  } catch (error) {
    console.error('Initial admin setup failed:', error);
    return respond({ error: 'Could not create the account. Check the server logs and try again.' }, 500);
  }
}
