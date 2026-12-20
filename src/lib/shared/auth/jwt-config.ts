/**
 * JWT Configuration with proper security settings
 */

export interface JWTPayload {
  userId: string;
  username: string;
  phone: string;
  role: 'super_admin' | 'admin' | 'member' | 'user'; // user is for backward compatibility
  sessionId: string; // Add session ID for regeneration
  iat?: number;
  exp?: number;
}

export interface JWTConfig {
  secret: string;
  expiresIn: string;
  expiresInSeconds: number;
  refreshExpiresIn: string;
}

export const JWT_ISSUER = 'sheetconnect';
export const JWT_AUDIENCE = 'auth-app';

export class JWTConfigurationError extends Error {
  readonly name = 'JWTConfigurationError';
  readonly code = 'JWT_CONFIG';
  constructor(message: string, readonly reason: string) {
    super(message);
  }
}

const DURATION_MULTIPLIERS = {
  s: 1,
  m: 60,
  h: 60 * 60,
  d: 24 * 60 * 60,
  w: 7 * 24 * 60 * 60,
} as const;

/**
 * Parse the compact duration format used by JWT_EXPIRES_IN (for example 30m,
 * 24h, or 7d). Keeping this conversion next to the JWT configuration ensures
 * the JWT, database session, and browser cookie always expire together.
 */
export function parseJWTDurationToSeconds(value: string): number {
  const match = value.trim().match(/^(\d+)([smhdw])$/i);
  if (!match) {
    throw new Error('JWT_EXPIRES_IN must use a duration such as 30m, 24h, or 7d');
  }

  const amount = Number(match[1]);
  const unit = match[2].toLowerCase() as keyof typeof DURATION_MULTIPLIERS;
  const seconds = amount * DURATION_MULTIPLIERS[unit];

  if (!Number.isSafeInteger(seconds) || seconds <= 0) {
    throw new Error('JWT_EXPIRES_IN must be a positive, safe duration');
  }

  return seconds;
}

export function getJWTConfig(): JWTConfig {
  // CRITICAL: Never use default secrets in production
  const secret = process.env.JWT_SECRET;
  
  if (!secret) {
    throw new JWTConfigurationError('JWT_SECRET environment variable is required', 'missing-signing-secret');
  }

  // Validate secret strength
  if (secret.length < 64) {
    throw new JWTConfigurationError('JWT_SECRET must be at least 64 characters long for security', 'invalid-signing-secret-length');
  }

  // Validate secret contains sufficient entropy
  const entropy = calculateEntropy(secret);
  if (entropy < 4.0) {
    throw new JWTConfigurationError('JWT_SECRET must contain sufficient entropy (mix of letters, numbers, symbols)', 'invalid-signing-secret');
  }

  const expiresIn = process.env.JWT_EXPIRES_IN || '1h';
  const config = {
    secret: secret,
    expiresIn,
    expiresInSeconds: parseJWTDurationToSeconds(expiresIn),
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  };

  return config;
}

/**
 * Calculate entropy of a string
 */
function calculateEntropy(str: string): number {
  const freq: { [key: string]: number } = {};
  for (const char of str) {
    freq[char] = (freq[char] || 0) + 1;
  }
  
  let entropy = 0;
  const len = str.length;
  for (const count of Object.values(freq)) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  
  return entropy;
}
