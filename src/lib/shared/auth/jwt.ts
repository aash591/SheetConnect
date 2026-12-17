/**
 * Secure JWT Implementation with Cryptographic Signing
 */

import jwt, { SignOptions } from 'jsonwebtoken';
import { getJWTConfig, JWTPayload, JWT_AUDIENCE, JWT_ISSUER } from './jwt-config';

function resolveJWTConfig() {
  const config = getJWTConfig();

  if (!config.secret) {
    throw new Error('JWT configuration failed');
  }

  return config;
}

/**
 * Generate access token with proper JWT signing
 * @param payload - Token payload (without iat/exp)
 * @returns Signed JWT token
 */
export function generateAccessToken(payload: Omit<JWTPayload, 'iat' | 'exp'>): string {
  const { secret, expiresIn } = resolveJWTConfig();

  return jwt.sign(payload, secret, {
    expiresIn,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE
  } as SignOptions);
}

/**
 * Generate refresh token with longer expiration
 * @param payload - Token payload (without iat/exp)
 * @returns Signed JWT refresh token
 */
export function generateRefreshToken(payload: Omit<JWTPayload, 'iat' | 'exp'>): string {
  const { secret, refreshExpiresIn } = resolveJWTConfig();

  return jwt.sign(payload, secret, {
    expiresIn: refreshExpiresIn,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE
  } as SignOptions);
}

/**
 * Verify access token with proper validation
 * @param token - JWT token to verify
 * @returns Decoded payload or null if invalid
 */
export function verifyAccessToken(token: string): JWTPayload | null {
  try {
    const { secret } = resolveJWTConfig();

    const decoded = jwt.verify(token, secret, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      algorithms: ['HS256']
    }) as JWTPayload;

    return decoded;
  } catch {
    console.error('JWT verification failed');
    return null;
  }
}

/**
 * Generate token pair (access + refresh)
 * @param payload - User data for token
 * @returns Object with access and refresh tokens
 */
export function generateTokenPair(payload: Omit<JWTPayload, 'iat' | 'exp'>): {
  accessToken: string;
  refreshToken: string;
} {
  return {
    accessToken: generateAccessToken(payload),
    refreshToken: generateRefreshToken(payload)
  };
}

/**
 * Check if token is expired
 * @param token - JWT token to check
 * @returns True if expired, false otherwise
 */
export function isTokenExpired(token: string): boolean {
  try {
    const decoded = jwt.decode(token) as JWTPayload;
    if (!decoded || !decoded.exp) return true;

    return Date.now() >= decoded.exp * 1000;
  } catch {
    return true;
  }
}
