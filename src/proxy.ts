import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyAccessTokenMiddleware } from '@/lib/shared/auth/jwt-middleware';
import { applySecurityHeaders } from '@/lib/shared/security/security-headers';
import { isProbeRequest, logProbeRequest } from '@/lib/shared/security/probe-logger';

const LOGIN_PATH = '/login';
const DASHBOARD_PATH = '/dashboard';
const PROTECTED_ROUTES = [DASHBOARD_PATH, '/users', '/workflows'];

async function hasValidAdminSession(request: NextRequest): Promise<boolean> {
  const adminToken = request.cookies.get('admin_token')?.value;

  if (!adminToken) {
    return false;
  }

  try {
    const payload = await verifyAccessTokenMiddleware(adminToken);
    return Boolean(payload);
  } catch (error) {
    console.error('Admin JWT verification failed in proxy:', error);
    return false;
  }
}

// This runs on the edge (faster, cheaper than serverless)
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Record scanner traffic (with the real client IP) and stop it here, so probes
  // never reach the router or cost a 404 render
  if (isProbeRequest(pathname, request.nextUrl.search)) {
    logProbeRequest(request);
    return new NextResponse(null, { status: 404 });
  }

  const isProtectedRoute = PROTECTED_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );

  const shouldCheckAdminSession = pathname === LOGIN_PATH || isProtectedRoute;
  const hasAdminSession = shouldCheckAdminSession
    ? await hasValidAdminSession(request)
    : false;

  // Keep authenticated admins out of the login page
  if (pathname === LOGIN_PATH && hasAdminSession) {
    const url = request.nextUrl.clone();
    url.pathname = DASHBOARD_PATH;
    return NextResponse.redirect(url);
  }

  // Protect app pages and redirect unauthenticated users to /login
  if (isProtectedRoute && !hasAdminSession) {
    const url = request.nextUrl.clone();
    url.pathname = LOGIN_PATH;
    const response = NextResponse.redirect(url);
    // Clear the expired/invalid cookie so the browser stops sending it
    response.cookies.delete('admin_token');
    return response;
  }

  // Allow all other requests with security headers
  const response = NextResponse.next();
  return applySecurityHeaders(response);
}

// Configure which paths trigger the middleware
export const config = {
  matcher: [
    // Match all paths except:
    // - API routes (/api)
    // - Next.js internals (_next, static files)
    // - Root path (/) which redirects in page.tsx
    // - Static assets (favicon, images, etc.)
    '/((?!api|_next/static|_next/image|favicon|apple-touch-icon|android-chrome|site.webmanifest|manifest.webmanifest|logo|^/?$).+)',
  ],
};
