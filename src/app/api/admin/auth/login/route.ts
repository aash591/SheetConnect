import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { adminUsers } from '@/lib/drizzle/schema';
import { comparePassword } from '@/lib/shared/auth/auth-utils';
import { validateDoubleSubmitCSRF } from '@/lib/shared/security/csrf';
import { eq, and, sql } from 'drizzle-orm';
import {
  createSecureErrorResponse,
  handleDatabaseError,
  handleConfigError,
  handleValidationError,
  handleRateLimitError,
  handleCSRFError,
  createGenericErrorResponse
} from '@/lib/shared/security/error-handling';
import { applyAPISecurityHeaders } from '@/lib/shared/security/security-headers';
import { createAdminSession } from '@/lib/shared/auth/create-admin-session';
import { checkRateLimit } from '@/lib/shared/security/rate-limiter';
import { JWTConfigurationError } from '@/lib/shared/auth/jwt-config';

export async function POST(request: NextRequest) {
  try {
    // CRITICAL: CSRF protection for authentication operation
    const csrfValid = validateDoubleSubmitCSRF(request);
    if (!csrfValid) {
      return handleCSRFError({
        operation: 'admin-login',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    // Only requests from a page that obtained a valid CSRF token should consume
    // the login-attempt budget. Otherwise unrelated traffic can lock everyone out.
    const rateLimitResult = checkRateLimit(request, 'auth');
    if (!rateLimitResult.allowed) {
      return handleRateLimitError(rateLimitResult.retryAfter || 60, {
        operation: 'admin-login',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const body: unknown = await request.json();
    const email = typeof body === 'object' && body !== null && 'email' in body
      ? (body as { email?: unknown }).email
      : undefined;
    const password = typeof body === 'object' && body !== null && 'password' in body
      ? (body as { password?: unknown }).password
      : undefined;
    const identifier = typeof email === 'string' ? email.trim().toLowerCase() : '';

    // Passwords are credentials, not renderable content. Never sanitize or trim
    // them before bcrypt comparison because that changes the user's password.
    if (!identifier || typeof password !== 'string' || password.length === 0) {
      return handleValidationError(['Email and password are required'], {
        operation: 'admin-login',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    if (identifier.length > 255 || password.length > 128) {
      return handleValidationError(['Invalid email or password'], {
        operation: 'admin-login',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    // Find the active user by email using Drizzle ORM (respects PROJECT_ENVIRONMENT schema)
    const db = getDrizzleDB();
    const matches = await db
      .select({
        id: adminUsers.id,
        name: adminUsers.name,
        passwordHash: adminUsers.passwordHash,
        email: adminUsers.email,
        phone: adminUsers.phone,
        role: adminUsers.role,
        isActive: adminUsers.isActive,
      })
      .from(adminUsers)
      .where(
        and(
          sql`lower(trim(${adminUsers.email})) = ${identifier}`,
          eq(adminUsers.isActive, true)
        )
      )
      .limit(2);

    // Two accounts differing only by capitals would make the match a guess.
    const admin = matches.length === 1 ? matches[0] : undefined;

    if (!admin) {
      return createSecureErrorResponse('AUTH_INVALID', 401, {
        operation: 'admin-login',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    // Verify password using bcrypt
    const isPasswordValid = await comparePassword(password, admin.passwordHash);

    if (!isPasswordValid) {
      return createSecureErrorResponse('AUTH_INVALID', 401, {
        operation: 'admin-login',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const response = NextResponse.json({
      success: true,
      message: 'Admin login successful',
      admin: {
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: admin.role
      }
    });

    try {
      await createAdminSession(request, response, admin);
    } catch (sessionError) {
      if (sessionError instanceof JWTConfigurationError) {
        return handleConfigError(sessionError, 'admin-login', {
          ip: request.headers.get('x-forwarded-for') || 'unknown',
          userAgent: request.headers.get('user-agent') || 'unknown',
          timestamp: new Date().toISOString(),
        });
      }
      return handleDatabaseError(sessionError as Error, 'admin-login', {
        operation: 'admin-login',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    return applyAPISecurityHeaders(response);

  } catch (error) {
    return createGenericErrorResponse({
      operation: 'admin-login',
      ip: request.headers.get('x-forwarded-for') || 'unknown',
      userAgent: request.headers.get('user-agent') || 'unknown',
      timestamp: new Date().toISOString(),
      originalError: error
    });
  }
}
