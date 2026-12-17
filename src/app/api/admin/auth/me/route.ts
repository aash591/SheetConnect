import { NextRequest, NextResponse } from 'next/server';
import { applyAPISecurityHeaders } from '@/lib/shared/security/security-headers';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import {
  createSecureErrorResponse,
  createGenericErrorResponse
} from '@/lib/shared/security/error-handling';

export async function GET(request: NextRequest) {
  try {
    const currentUser = await getCurrentUser(request);
    if (!currentUser) {
      return createSecureErrorResponse('AUTH_EXPIRED', 401, {
        operation: 'admin-me',
        ip: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
        timestamp: new Date().toISOString()
      });
    }

    const response = NextResponse.json({
      success: true,
      data: {
        id: currentUser.id,
        name: currentUser.name,
        email: currentUser.email,
        phone: currentUser.phone,
        avatarUrl: currentUser.avatarUrl,
        role: currentUser.role,
        lastLogin: currentUser.lastLogin,
        tokenExpiresAt: currentUser.tokenExpiresAt
      }
    });

    return applyAPISecurityHeaders(response);

  } catch (error) {
    return createGenericErrorResponse({
      operation: 'admin-me',
      ip: request.headers.get('x-forwarded-for') || 'unknown',
      userAgent: request.headers.get('user-agent') || 'unknown',
      timestamp: new Date().toISOString(),
      originalError: error
    });
  }
}
