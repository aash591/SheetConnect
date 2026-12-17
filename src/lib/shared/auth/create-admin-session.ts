import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { adminUsers, adminSessions } from '@/lib/drizzle/schema';
import { withUpdatedAt } from '@/lib/drizzle/helpers';
import { generateSecureAdminToken } from '@/utils/secureAuth';
import { getJWTConfig } from '@/lib/shared/auth/jwt-config';
import { isRequestSecure } from '@/lib/shared/security/request-security';

interface SessionAdmin {
  id: string;
  name: string;
  role: string;
}

/**
 * Starts a signed-in session for an admin whose identity has already been verified,
 * and sets the session cookie on the response.
 */
export async function createAdminSession(
  request: NextRequest,
  response: NextResponse,
  admin: SessionAdmin,
  avatarUrl?: string | null
): Promise<void> {
  // Parse JWT config FIRST so we can align DB session + cookie + JWT lifetimes
  const { expiresInSeconds: accessMaxAge } = getJWTConfig();

  // Generate a new secure session token aligned with the JWT lifetime.
  // Existing sessions are preserved so admins can stay signed in on multiple devices.
  const sessionToken = crypto.randomBytes(64).toString('hex');
  const expiresAt = new Date(Date.now() + accessMaxAge * 1000);

  // Extract only the first (real client) IP from x-forwarded-for
  // In Docker/reverse-proxy setups, the header contains: "clientIP, proxyIP1, proxyIP2"
  const forwardedFor = request.headers.get('x-forwarded-for') || 'unknown';
  const clientIp = forwardedFor.split(',')[0].trim();

  const db = getDrizzleDB();
  await db
    .insert(adminSessions)
    .values({
      adminUserId: admin.id,
      sessionToken: sessionToken,
      expiresAt: expiresAt,
      ipAddress: clientIp,
      userAgent: request.headers.get('user-agent') || 'unknown'
    });

  // Update last login. A sign-in without a picture keeps the one already saved.
  await db
    .update(adminUsers)
    .set(withUpdatedAt({ lastLogin: new Date(), ...(avatarUrl ? { avatarUrl } : {}) }))
    .where(eq(adminUsers.id, admin.id));

  // Generate JWT token for the admin
  const secureToken = generateSecureAdminToken({
    code: sessionToken,
    name: admin.name,
    role: admin.role,
    adminId: admin.id
  });

  // Set the HTTP-only admin session cookie.
  response.cookies.set('admin_token', secureToken, {
    httpOnly: true,
    secure: isRequestSecure(request),
    sameSite: 'lax',
    path: '/',
    maxAge: accessMaxAge,
  });
}
