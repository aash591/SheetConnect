/**
 * "Continue with Google" using the OAuth 2.0 authorization code flow with PKCE.
 * It only signs in users who already exist; it never creates accounts.
 */
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { isRequestSecure } from '@/lib/shared/security/request-security';

export const GOOGLE_FLOW_COOKIE = 'google_oauth';
export const GOOGLE_FLOW_COOKIE_PATH = '/api/admin/auth/google';
const CALLBACK_PATH = `${GOOGLE_FLOW_COOKIE_PATH}/callback`;

export type GoogleSignInError =
  | 'google_unavailable'
  | 'google_cancelled'
  | 'google_failed'
  | 'google_unverified'
  | 'google_no_account';

export function getGoogleConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** The address the browser used, which behind a proxy or Docker differs from request.url. */
function getAppOrigin(request: NextRequest): string {
  const configured = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (configured) return new URL(configured).origin;

  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || request.nextUrl.host)
    .split(',')[0]
    .trim();
  return `${isRequestSecure(request) ? 'https' : 'http'}://${host}`;
}

export function getRedirectUri(request: NextRequest): string {
  return process.env.GOOGLE_REDIRECT_URI?.trim() || `${getAppOrigin(request)}${CALLBACK_PATH}`;
}

export function getAppUrl(request: NextRequest, path: string): URL {
  return new URL(path, getAppOrigin(request));
}

const randomToken = () => crypto.randomBytes(32).toString('base64url');

export function createGoogleAuthorization(clientId: string, redirectUri: string) {
  const flow = { state: randomToken(), nonce: randomToken(), verifier: randomToken() };
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: crypto.createHash('sha256').update(flow.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();

  return { url, cookieValue: `${flow.state}.${flow.nonce}.${flow.verifier}` };
}

export function readGoogleFlowCookie(value: string | undefined) {
  const [state, nonce, verifier] = value?.split('.') ?? [];
  return state && nonce && verifier ? { state, nonce, verifier } : null;
}

interface GoogleIdTokenClaims {
  iss?: string;
  aud?: string;
  exp?: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean;
  picture?: string;
  /** Present for Google Workspace accounts. */
  hd?: string;
}

/**
 * Trades the authorization code for the user's verified email and profile picture.
 * The ID token comes straight from Google's token endpoint over HTTPS, so its claims
 * are checked here without a separate signature check (OpenID Connect Core 3.1.3.7).
 * Never pass this function a token received from the browser.
 */
export async function fetchGoogleProfile(params: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  verifier: string;
  nonce: string;
}): Promise<{ email: string; picture: string | null } | { error: GoogleSignInError }> {
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.code,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
      code_verifier: params.verifier,
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(10000),
  });

  const tokens: { id_token?: string; error?: string } = await tokenResponse.json();
  if (!tokenResponse.ok || !tokens.id_token) {
    console.error('Google token exchange failed:', tokenResponse.status, tokens.error);
    return { error: 'google_failed' };
  }

  const claims: GoogleIdTokenClaims = JSON.parse(
    Buffer.from(tokens.id_token.split('.')[1], 'base64url').toString('utf8')
  );

  const validIssuer = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  if (
    !validIssuer
    || claims.aud !== params.clientId
    || claims.nonce !== params.nonce
    || !claims.exp || claims.exp * 1000 <= Date.now()
  ) {
    console.error('Google ID token failed validation');
    return { error: 'google_failed' };
  }

  const email = claims.email?.trim().toLowerCase();
  // Google only vouches for current ownership of Gmail and Workspace addresses. Other
  // addresses were checked once, at sign-up, and may have changed hands since.
  if (!email || claims.email_verified !== true || !(email.endsWith('@gmail.com') || claims.hd)) {
    return { error: 'google_unverified' };
  }

  return { email, picture: claims.picture?.startsWith('https://') ? claims.picture : null };
}
