import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { adminUsers, adminSessions } from '@/lib/drizzle/schema';
import { comparePassword, hashPassword } from '@/lib/shared/auth/auth-utils';
import { withUpdatedAt } from '@/lib/drizzle/helpers';
import { validateDoubleSubmitCSRF } from '@/lib/shared/security/csrf';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import {
  createSecureErrorResponse,
  handleDatabaseError,
  handleValidationError,
  handleCSRFError,
  createGenericErrorResponse
} from '@/lib/shared/security/error-handling';
import { applyAPISecurityHeaders } from '@/lib/shared/security/security-headers';
import { isRequestSecure } from '@/lib/shared/security/request-security';

export async function POST(request: NextRequest) {
  try {
    // CSRF protection for state-changing operation
    const csrfValid = validateDoubleSubmitCSRF(request);
    if (!csrfValid) {
      return handleCSRFError({
        operation: 'admin-change-password',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const currentUser = await getCurrentUser(request);
    if (!currentUser) {
      return createSecureErrorResponse('AUTH_INVALID', 401, {
        operation: 'admin-change-password',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const body = await request.json();
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword.trim() : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword.trim() : '';

    if (!currentPassword || !newPassword) {
      return handleValidationError(['Current password and new password are required'], {
        operation: 'admin-change-password',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    if (newPassword.length < 8) {
      return handleValidationError(['New password must be at least 8 characters'], {
        operation: 'admin-change-password',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const db = getDrizzleDB();
    const [currentAdmin] = await db
      .select({
        id: adminUsers.id,
        passwordHash: adminUsers.passwordHash,
      })
      .from(adminUsers)
      .where(eq(adminUsers.id, currentUser.id))
      .limit(1);

    if (!currentAdmin) {
      return createSecureErrorResponse('AUTH_INVALID', 401, {
        operation: 'admin-change-password',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const isCurrentPasswordValid = await comparePassword(currentPassword, currentAdmin.passwordHash);
    if (!isCurrentPasswordValid) {
      return createSecureErrorResponse('AUTH_INVALID', 401, {
        operation: 'admin-change-password',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const isSamePassword = await comparePassword(newPassword, currentAdmin.passwordHash);
    if (isSamePassword) {
      return handleValidationError(['New password must be different from current password'], {
        operation: 'admin-change-password',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const newPasswordHash = await hashPassword(newPassword);

    const [updatedAdmin] = await db
      .update(adminUsers)
      .set(withUpdatedAt({ passwordHash: newPasswordHash }))
      .where(eq(adminUsers.id, currentUser.id))
      .returning({ id: adminUsers.id });

    if (!updatedAdmin) {
      return handleDatabaseError(new Error('Failed to change admin password'), 'admin-change-password', {
        operation: 'admin-change-password',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    // SECURITY: Invalidate ALL sessions after password change
    // This ensures stolen session tokens can no longer be used
    await db
      .delete(adminSessions)
      .where(eq(adminSessions.adminUserId, currentUser.id));

    const response = NextResponse.json({
      success: true,
      message: 'Password changed successfully',
    });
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
      operation: 'admin-change-password',
      ip: request.headers.get('x-forwarded-for') || 'unknown',
      userAgent: request.headers.get('user-agent') || 'unknown',
      timestamp: new Date().toISOString(),
      originalError: error
    });
  }
}
