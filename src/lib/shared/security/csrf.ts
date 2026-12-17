/**
 * Double Submit Cookie CSRF Protection (Edge Runtime Compatible)
 * More secure than Origin/Referer headers, simpler than session-based tokens
 */

import { NextRequest, NextResponse } from 'next/server';
import { isRequestSecure } from './request-security';

/**
 * Generate a cryptographically secure CSRF token (Edge Runtime Compatible)
 * @returns Random 64-byte hex string for maximum security
 */
export function generateCSRFToken(): string {
  // Use Web Crypto API for Edge runtime compatibility
  const array = new Uint8Array(64);
  crypto.getRandomValues(array);

  // Convert to hex string
  return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Timing-safe comparison for Edge Runtime (Web Crypto API compatible)
 * @param a - First string to compare
 * @param b - Second string to compare
 * @returns True if strings are equal
 */
function timingSafeEqual(a: string, b: string): boolean {
  // Length mismatch = not equal (length isn't secret for CSRF tokens)
  if (a.length !== b.length) {
    return false;
  }

  // Constant-time comparison for equal-length strings
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

/**
 * Verify CSRF token using Double Submit Cookie pattern
 * @param headerToken - Token from request header
 * @param cookieToken - Token from cookie
 * @returns True if CSRF token is valid
 */
export function verifyCSRFToken(headerToken: string, cookieToken: string): boolean {
  if (!headerToken || !cookieToken) {
    return false;
  }

  return timingSafeEqual(headerToken, cookieToken);
}

/**
 * Validate CSRF token using Double Submit Cookie pattern (Edge Runtime Compatible)
 * @param request - NextRequest object
 * @returns True if CSRF token is valid
 */
export function validateDoubleSubmitCSRF(request: NextRequest): boolean {
  // Skip CSRF validation for GET requests
  if (request.method === 'GET') {
    return true;
  }

  // Get CSRF token from request header
  const csrfToken = request.headers.get('x-csrf-token');

  // Get CSRF token from cookie
  const csrfCookie = request.cookies.get('csrf-token')?.value;

  if (!csrfToken || !csrfCookie) {
    return false;
  }

  // Validate using constant-time comparison (Edge Runtime compatible)
  return timingSafeEqual(csrfToken, csrfCookie);
}

/**
 * Set CSRF cookie in response (HttpOnly for security)
 * @param response - NextResponse object
 * @param token - CSRF token
 */
export function setCSRFCookie(response: NextResponse, token: string, request: Request): void {
  // Set HttpOnly cookie for security with shorter expiration
  response.cookies.set('csrf-token', token, {
    httpOnly: true,
    secure: isRequestSecure(request),
    sameSite: 'strict',
    path: '/',
    maxAge: 10 * 60,
  });
}

// ============================================
// CLIENT-SIDE UTILITIES
// ============================================

/**
 * Get CSRF token from the API
 * The token is automatically stored in an HTTP-only cookie by the server
 * and returned in the response body for client-side header inclusion
 * @returns CSRF token or null if failed
 */
export async function getCSRFToken(): Promise<string | null> {
  try {
    const response = await fetch('/api/admin/auth/csrf-token', {
      method: 'GET',
      credentials: 'include' // Important: includes cookies
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    // Server sets HTTP-only cookie AND returns token for header use
    return data.csrfToken || null;
  } catch {
    return null;
  }
}
















