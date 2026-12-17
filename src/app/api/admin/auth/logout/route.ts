import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { adminSessions } from '@/lib/drizzle/schema';
import { decodeAdminToken } from '@/lib/shared/auth';
import { eq } from 'drizzle-orm';
import { applyAPISecurityHeaders } from '@/lib/shared/security/security-headers';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import {
  createGenericErrorResponse
} from '@/lib/shared/security/error-handling';
import { isRequestSecure } from '@/lib/shared/security/request-security';

export async function POST(request: NextRequest) {
  try {
    const currentUser = await getCurrentUser(request);
    if (currentUser?.sessionToken) {
      const db = getDrizzleDB();
      await db
        .delete(adminSessions)
        .where(eq(adminSessions.sessionToken, currentUser.sessionToken));
    } else {
      const adminToken = request.cookies.get('admin_token')?.value;
      const tokenData = adminToken ? decodeAdminToken(adminToken) : null;

      if (tokenData?.code) {
        const db = getDrizzleDB();
        await db
          .delete(adminSessions)
          .where(eq(adminSessions.sessionToken, tokenData.code));
      }
    }

    const response = NextResponse.json({
      success: true,
      message: 'Admin logout successful'
    });

    // Clear admin token cookie
    response.cookies.set('admin_token', '', {
      httpOnly: true,
      secure: isRequestSecure(request),
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });

    return applyAPISecurityHeaders(response);

  } catch (error) {
    return createGenericErrorResponse({
      operation: 'admin-logout',
      ip: request.headers.get('x-forwarded-for') || 'unknown',
      userAgent: request.headers.get('user-agent') || 'unknown',
      timestamp: new Date().toISOString(),
      originalError: error
    });
  }
}
