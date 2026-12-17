/**
 * Edge-compatible JWT verification for the Next.js route proxy.
 *
 * Server route handlers use jsonwebtoken, which is not available in every
 * proxy runtime. This module performs the equivalent HS256 checks with Web
 * Crypto without imposing a separate, hard-coded token lifetime.
 */

import { JWTPayload, JWT_AUDIENCE, JWT_ISSUER } from '@/lib/shared/auth/jwt-config';

interface JWTHeader {
  alg?: unknown;
  typ?: unknown;
}

interface StandardClaims extends Partial<JWTPayload> {
  iss?: unknown;
  aud?: unknown;
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function decodeJSONPart<T>(value: string): T {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value))) as T;
}

function hasValidClaims(payload: StandardClaims): payload is StandardClaims & JWTPayload {
  const now = Math.floor(Date.now() / 1000);

  return payload.iss === JWT_ISSUER
    && payload.aud === JWT_AUDIENCE
    && typeof payload.exp === 'number'
    && Number.isFinite(payload.exp)
    && payload.exp > now
    && typeof payload.userId === 'string'
    && payload.userId.length > 0
    && typeof payload.username === 'string'
    && typeof payload.phone === 'string'
    && typeof payload.role === 'string'
    && typeof payload.sessionId === 'string'
    && payload.sessionId.length > 0;
}

async function verifyHS256Signature(token: string): Promise<boolean> {
  const [headerPart, payloadPart, signaturePart] = token.split('.');
  const secret = process.env.JWT_SECRET;

  if (!headerPart || !payloadPart || !signaturePart || !secret) {
    return false;
  }

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );

  return crypto.subtle.verify(
    'HMAC',
    key,
    base64UrlToBytes(signaturePart),
    encoder.encode(`${headerPart}.${payloadPart}`)
  );
}

/** Verify a JWT using the same issuer, audience, algorithm, and secret as Node. */
export async function verifyAccessTokenMiddleware(token: string): Promise<JWTPayload | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return null;
    }

    const header = decodeJSONPart<JWTHeader>(parts[0]);
    if (header.alg !== 'HS256' || header.typ !== 'JWT') {
      return null;
    }

    const payload = decodeJSONPart<StandardClaims>(parts[1]);
    if (!hasValidClaims(payload)) {
      return null;
    }

    if (!(await verifyHS256Signature(token))) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

/** Backward-compatible alias for older callers. */
export async function verifyAccessTokenSecure(token: string): Promise<JWTPayload | null> {
  return verifyAccessTokenMiddleware(token);
}
