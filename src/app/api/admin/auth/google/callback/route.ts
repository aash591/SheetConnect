import { NextRequest, NextResponse } from 'next/server';
import { and, eq, sql } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { adminUsers } from '@/lib/drizzle/schema';
import {
  GOOGLE_FLOW_COOKIE,
  GOOGLE_FLOW_COOKIE_PATH,
  fetchGoogleProfile,
  getAppUrl,
  getGoogleConfig,
  getRedirectUri,
  readGoogleFlowCookie,
  type GoogleSignInError,
} from '@/lib/shared/auth/google-auth';
import { createAdminSession } from '@/lib/shared/auth/create-admin-session';
import { applyAPISecurityHeaders } from '@/lib/shared/security/security-headers';

/** The flow cookie is single use, so every way out of the callback clears it. */
function finish(request: NextRequest, path: string): NextResponse {
  const response = NextResponse.redirect(getAppUrl(request, path));
  response.cookies.set(GOOGLE_FLOW_COOKIE, '', { path: GOOGLE_FLOW_COOKIE_PATH, maxAge: 0 });
  return response;
}

const fail = (request: NextRequest, error: GoogleSignInError) => finish(request, `/login?error=${error}`);

/** Google returns here. Signs in the existing active user who has the same email. */
export async function GET(request: NextRequest) {
  try {
    const config = getGoogleConfig();
    if (!config) return fail(request, 'google_unavailable');

    const params = request.nextUrl.searchParams;
    const flow = readGoogleFlowCookie(request.cookies.get(GOOGLE_FLOW_COOKIE)?.value);
    if (!flow || params.get('state') !== flow.state) return fail(request, 'google_failed');

    if (params.get('error') === 'access_denied') return fail(request, 'google_cancelled');
    const code = params.get('code');
    if (!code) return fail(request, 'google_failed');

    const result = await fetchGoogleProfile({
      code,
      ...config,
      redirectUri: getRedirectUri(request),
      verifier: flow.verifier,
      nonce: flow.nonce,
    });
    if ('error' in result) return fail(request, result.error);

    // Stored emails keep whatever capitals they were typed with.
    const matches = await getDrizzleDB()
      .select({
        id: adminUsers.id,
        name: adminUsers.name,
        role: adminUsers.role,
      })
      .from(adminUsers)
      .where(
        and(
          sql`lower(trim(${adminUsers.email})) = ${result.email}`,
          eq(adminUsers.isActive, true)
        )
      )
      .limit(2);

    // Two accounts differing only by capitals would make the match a guess.
    if (matches.length !== 1) {
      if (matches.length > 1) console.error('Google sign-in refused: more than one account uses this email');
      return fail(request, 'google_no_account');
    }

    const response = finish(request, '/dashboard');
    await createAdminSession(request, response, matches[0], result.picture);
    return applyAPISecurityHeaders(response);
  } catch (error) {
    console.error('Google sign-in failed:', error);
    return fail(request, 'google_failed');
  }
}
