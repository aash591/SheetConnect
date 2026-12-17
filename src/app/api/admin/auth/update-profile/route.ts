import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { adminUsers } from '@/lib/drizzle/schema';
import { comparePassword } from '@/lib/shared/auth/auth-utils';
import { eq, and, ne } from 'drizzle-orm';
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

export async function POST(request: NextRequest) {
  try {
    // CSRF protection for state-changing operation
    const csrfValid = validateDoubleSubmitCSRF(request);
    if (!csrfValid) {
      return handleCSRFError({
        operation: 'admin-update-profile',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const currentUser = await getCurrentUser(request);
    if (!currentUser) {
      return createSecureErrorResponse('AUTH_INVALID', 401, {
        operation: 'admin-update-profile',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const body = await request.json();
    const { name, currentPassword, newPassword } = body;
    // Email is the sign-in name, so it is stored one way: trimmed and lowercase.
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

    // Validate required fields
    if (!name || !email || !currentPassword) {
      return handleValidationError(['Name, email, and current password are required'], {
        operation: 'admin-update-profile',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    // Password changes are not allowed from this endpoint.
    if (typeof newPassword === 'string' && newPassword.trim() !== '') {
      return handleValidationError(['Password changes are not allowed from profile update'], {
        operation: 'admin-update-profile',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const db = getDrizzleDB();

    // Get current admin user using Drizzle ORM (respects PROJECT_ENVIRONMENT schema)
    const [currentAdmin] = await db
      .select({
        id: adminUsers.id,
        name: adminUsers.name,
        email: adminUsers.email,
        lastLogin: adminUsers.lastLogin,
        passwordHash: adminUsers.passwordHash,
      })
      .from(adminUsers)
      .where(eq(adminUsers.id, currentUser.id))
      .limit(1);

    if (!currentAdmin) {
      return createSecureErrorResponse('AUTH_INVALID', 401, {
        operation: 'admin-update-profile',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const isCurrentPasswordValid = await comparePassword(currentPassword, currentAdmin.passwordHash);
    if (!isCurrentPasswordValid) {
      return createSecureErrorResponse('AUTH_INVALID', 401, {
        operation: 'admin-update-profile',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    // Check if email is already taken by another user using Drizzle ORM
    if (email !== currentAdmin.email) {
      const [existingEmail] = await db
        .select({ id: adminUsers.id })
        .from(adminUsers)
        .where(and(
          eq(adminUsers.email, email),
          ne(adminUsers.id, currentUser.id)
        )!)
        .limit(1);

      if (existingEmail) {
        return handleValidationError(['Email is already taken'], {
          operation: 'admin-update-profile',
          ip: request.headers.get('x-forwarded-for') || 'unknown',
          userAgent: request.headers.get('user-agent') || 'unknown',
          timestamp: new Date().toISOString()
        });
      }
    }

    // Prepare update data using Drizzle ORM format
    const updateData: {
      name: string;
      email: string;
    } = {
      name,
      email,
    };

    // Update admin user using Drizzle ORM
    const [updatedAdmin] = await db
      .update(adminUsers)
      .set(withUpdatedAt(updateData))
      .where(eq(adminUsers.id, currentUser.id))
      .returning({
        id: adminUsers.id,
        name: adminUsers.name,
        email: adminUsers.email,
        role: adminUsers.role,
        isActive: adminUsers.isActive,
        lastLogin: adminUsers.lastLogin,
      });

    if (!updatedAdmin) {
      return handleDatabaseError(new Error('Failed to update admin profile'), 'admin-update-profile', {
        operation: 'admin-update-profile',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    // Transform to match expected API format (snake_case)
    const transformedAdmin = {
      id: updatedAdmin.id,
      name: updatedAdmin.name,
      email: updatedAdmin.email,
      role: updatedAdmin.role,
      is_active: updatedAdmin.isActive,
      last_login: updatedAdmin.lastLogin?.toISOString() || null,
      lastLogin: updatedAdmin.lastLogin?.toISOString() || null,
    };

    const response = NextResponse.json({
      success: true,
      message: 'Profile updated successfully',
      data: transformedAdmin
    });

    return applyAPISecurityHeaders(response);

  } catch (error) {
    return createGenericErrorResponse({
      operation: 'admin-update-profile',
      ip: request.headers.get('x-forwarded-for') || 'unknown',
      userAgent: request.headers.get('user-agent') || 'unknown',
      timestamp: new Date().toISOString(),
      originalError: error
    });
  }
}
