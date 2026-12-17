import { NextRequest, NextResponse } from 'next/server';
import {
  GOOGLE_FLOW_COOKIE,
  GOOGLE_FLOW_COOKIE_PATH,
  createGoogleAuthorization,
  getAppUrl,
  getGoogleConfig,
  getRedirectUri,
} from '@/lib/shared/auth/google-auth';
import { isRequestSecure } from '@/lib/shared/security/request-security';

/** Sends the browser to Google's sign-in page. */
export async function GET(request: NextRequest) {
  const config = getGoogleConfig();
  if (!config) {
    return NextResponse.redirect(getAppUrl(request, '/login?error=google_unavailable'));
  }

  const { url, cookieValue } = createGoogleAuthorization(config.clientId, getRedirectUri(request));
  const response = NextResponse.redirect(url);
  // Ties the callback to this browser. Must be "lax" to survive the return from Google.
  response.cookies.set(GOOGLE_FLOW_COOKIE, cookieValue, {
    httpOnly: true,
    secure: isRequestSecure(request),
    sameSite: 'lax',
    path: GOOGLE_FLOW_COOKIE_PATH,
    maxAge: 600,
  });
  return response;
}
