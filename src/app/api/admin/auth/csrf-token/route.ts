import { NextRequest, NextResponse } from 'next/server';
import { generateCSRFToken, setCSRFCookie } from '@/lib/shared/security/csrf';
import { applyAPISecurityHeaders } from '@/lib/shared/security/security-headers';

/**
 * GET /api/admin/auth/csrf-token
 * Generate and return CSRF token for admin authentication
 * Token is stored in HTTP-only cookie and returned in response body
 */
export async function GET(request: NextRequest) {
  try {
    // Generate new CSRF token
    const token = generateCSRFToken();

    // Create response with token in body
    const response = NextResponse.json({
      success: true,
      csrfToken: token
    });

    // Set CSRF token in HTTP-only cookie
    setCSRFCookie(response, token, request);

    return applyAPISecurityHeaders(response);
  } catch (error) {
    console.error('CSRF token generation error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to generate CSRF token' },
      { status: 500 }
    );
  }
}
