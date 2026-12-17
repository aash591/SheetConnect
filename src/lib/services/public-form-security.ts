/**
 * Public Form Security Service
 * Unified security module for public form submissions including:
 * - Authorization verification
 * - Honeypot validation (bot detection)
 * - Timing validation (submission speed check)
 * - Rate limiting
 * - Generic error messages
 */

import { NextRequest } from 'next/server';
import { getDrizzleDB } from '../drizzle/db';
import { workflows } from '../drizzle/schema/workflows';
import { eq } from 'drizzle-orm';

// ============================================
// CONFIGURATION
// ============================================

// Minimum time (in milliseconds) that must pass before a form can be submitted
// Submissions faster than this are likely bots
const MIN_SUBMISSION_TIME_MS = 2000; // 2 seconds

// Maximum time (in milliseconds) before a form session expires
// This prevents replay attacks with old tokens
const MAX_SUBMISSION_TIME_MS = 30 * 60 * 1000; // 30 minutes

// Rate limiting configuration for public forms
const PUBLIC_FORM_RATE_LIMIT = {
    windowMs: 60 * 1000, // 1 minute window
    maxSubmissions: 5, // Max 5 submissions per minute per IP
};

// In-memory rate limit store for public forms
const publicFormRateLimitStore = new Map<string, { count: number; resetTime: number }>();

// ============================================
// INTERFACES
// ============================================

/**
 * Result of public form authorization check
 */
export interface PublicFormAuthResult {
    authorized: boolean;
    workflow?: {
        id: string;
        tableId: string;
        formConfig: any;
    };
    error?: string;
}

/**
 * Honeypot validation result
 */
export interface HoneypotValidationResult {
    valid: boolean;
    reason?: string;
}

/**
 * Timing validation result
 */
export interface TimingValidationResult {
    valid: boolean;
    reason?: string;
    elapsedMs?: number;
}

/**
 * Rate limit validation result
 */
export interface RateLimitValidationResult {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds?: number;
}

/**
 * Combined security validation result
 */
export interface PublicFormSecurityResult {
    allowed: boolean;
    reason?: string;
    honeypot: HoneypotValidationResult;
    timing: TimingValidationResult;
    rateLimit: RateLimitValidationResult;
}

// ============================================
// GENERIC ERROR MESSAGES
// ============================================

/**
 * Generic error messages for public forms
 * These hide internal implementation details from potential attackers
 */
export const PUBLIC_FORM_ERRORS = {
    GENERIC: 'Unable to process your submission. Please try again.',
    FORM_NOT_FOUND: 'This form is not available.',
    FORM_INACTIVE: 'This form is currently not accepting submissions.',
    VALIDATION_FAILED: 'Please check your inputs and try again.',
    RATE_LIMITED: 'Too many submissions. Please wait a moment before trying again.',
    BOT_DETECTED: 'Unable to verify your submission. Please try again.',
    SESSION_EXPIRED: 'Your session has expired. Please refresh the page and try again.',
    UPLOAD_FAILED: 'Unable to upload file. Please try again.',
    SERVER_ERROR: 'Something went wrong. Please try again later.',
};

/**
 * Get a safe, generic error message for public forms
 * Maps internal errors to user-friendly messages without revealing details
 */
export function getPublicFormErrorMessage(internalError: string): string {
    const errorLower = internalError.toLowerCase();

    if (errorLower.includes('not found') || errorLower.includes('workflow')) {
        return PUBLIC_FORM_ERRORS.FORM_NOT_FOUND;
    }

    if (errorLower.includes('not active') || errorLower.includes('inactive')) {
        return PUBLIC_FORM_ERRORS.FORM_INACTIVE;
    }

    if (errorLower.includes('validation') || errorLower.includes('required') || errorLower.includes('invalid')) {
        return PUBLIC_FORM_ERRORS.VALIDATION_FAILED;
    }

    if (errorLower.includes('rate') || errorLower.includes('limit') || errorLower.includes('too many')) {
        return PUBLIC_FORM_ERRORS.RATE_LIMITED;
    }

    if (errorLower.includes('bot') || errorLower.includes('honeypot') || errorLower.includes('security')) {
        return PUBLIC_FORM_ERRORS.BOT_DETECTED;
    }

    if (errorLower.includes('session') || errorLower.includes('expired') || errorLower.includes('token')) {
        return PUBLIC_FORM_ERRORS.SESSION_EXPIRED;
    }

    if (errorLower.includes('upload') || errorLower.includes('file')) {
        return PUBLIC_FORM_ERRORS.UPLOAD_FAILED;
    }

    // Default to generic error
    return PUBLIC_FORM_ERRORS.GENERIC;
}

// ============================================
// AUTHORIZATION
// ============================================

/**
 * Verify that a workflow is a valid public form
 */
export async function verifyPublicFormAccess(
    workflowId: string,
    tableId: string
): Promise<PublicFormAuthResult> {
    const db = getDrizzleDB();

    try {
        // Get the workflow
        const [workflow] = await db
            .select()
            .from(workflows)
            .where(eq(workflows.id, workflowId))
            .limit(1);

        if (!workflow) {
            return {
                authorized: false,
                error: 'Workflow not found'
            };
        }

        // Check if workflow is active
        if (!workflow.isActive) {
            return {
                authorized: false,
                error: 'Form is not active'
            };
        }

        // Check if tableId matches
        if (workflow.tableId !== tableId) {
            return {
                authorized: false,
                error: 'Table ID mismatch'
            };
        }

        // Check form configuration
        const formConfig = workflow.formConfig as any;

        if (!formConfig) {
            return {
                authorized: false,
                error: 'Invalid form configuration'
            };
        }

        // Check if it's a form action
        if (formConfig.actionType !== 'form') {
            return {
                authorized: false,
                error: 'This workflow is not a form'
            };
        }

        // Check if public access is enabled
        if (formConfig.publicAccess !== true) {
            return {
                authorized: false,
                error: 'Form is not publicly accessible'
            };
        }

        return {
            authorized: true,
            workflow: {
                id: workflow.id,
                tableId: workflow.tableId!,
                formConfig: formConfig
            }
        };
    } catch (error) {
        console.error('Error verifying public form access:', error);
        return {
            authorized: false,
            error: 'Failed to verify form access'
        };
    }
}

/**
 * Get required fields from form configuration
 */
export function getRequiredFields(formConfig: any): string[] {
    if (!formConfig || !formConfig.fields || !Array.isArray(formConfig.fields)) {
        return [];
    }

    // We need to map columnId to columnName
    // This will be done in the validation service by looking up columns
    return formConfig.fields
        .filter((field: any) => field.required === true)
        .map((field: any) => field.columnId);
}

// ============================================
// SESSION TOKEN UTILITIES
// ============================================

/**
 * Generate a unique form session token
 * This token is used to validate timing
 */
export function generateFormSessionToken(): string {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 15);
    // Encode timestamp in the token (base64 for obfuscation)
    const tokenData = `${timestamp}:${random}`;
    return Buffer.from(tokenData).toString('base64');
}

/**
 * Extract timestamp from form session token
 */
export function extractTimestampFromToken(token: string): number | null {
    try {
        const decoded = Buffer.from(token, 'base64').toString('utf-8');
        const [timestampStr] = decoded.split(':');
        const timestamp = parseInt(timestampStr, 10);

        if (isNaN(timestamp) || timestamp <= 0) {
            return null;
        }

        return timestamp;
    } catch {
        return null;
    }
}

// ============================================
// HONEYPOT VALIDATION
// ============================================

/**
 * Validate honeypot field
 * The honeypot field should be empty - bots typically fill all fields
 * 
 * @param honeypotValue - Value of the honeypot field
 * @returns Validation result
 */
export function validateHoneypot(honeypotValue: string | undefined | null): HoneypotValidationResult {
    // Honeypot should be empty or undefined
    if (honeypotValue && honeypotValue.trim().length > 0) {
        console.warn('🤖 Honeypot triggered - potential bot detected');
        return {
            valid: false,
            reason: 'Bot detection triggered'
        };
    }

    return { valid: true };
}

// ============================================
// TIMING VALIDATION
// ============================================

/**
 * Validate form submission timing
 * Rejects submissions that are too fast (likely bots) or too old (potential replay)
 * 
 * @param sessionToken - The form session token containing timestamp
 * @returns Validation result
 */
export function validateTiming(sessionToken: string | undefined | null): TimingValidationResult {
    if (!sessionToken) {
        console.warn('⏱️ Missing form session token');
        return {
            valid: false,
            reason: 'Invalid form session'
        };
    }

    const formLoadTime = extractTimestampFromToken(sessionToken);

    if (!formLoadTime) {
        console.warn('⏱️ Invalid form session token format');
        return {
            valid: false,
            reason: 'Invalid form session'
        };
    }

    const now = Date.now();
    const elapsedMs = now - formLoadTime;

    // Check if submission is too fast (likely a bot)
    if (elapsedMs < MIN_SUBMISSION_TIME_MS) {
        console.warn(`⏱️ Submission too fast: ${elapsedMs}ms (min: ${MIN_SUBMISSION_TIME_MS}ms)`);
        return {
            valid: false,
            reason: 'Please take your time to fill out the form',
            elapsedMs
        };
    }

    // Check if session is too old (potential replay attack)
    if (elapsedMs > MAX_SUBMISSION_TIME_MS) {
        console.warn(`⏱️ Session expired: ${elapsedMs}ms (max: ${MAX_SUBMISSION_TIME_MS}ms)`);
        return {
            valid: false,
            reason: 'Form session expired. Please refresh and try again.',
            elapsedMs
        };
    }

    return {
        valid: true,
        elapsedMs
    };
}

// ============================================
// RATE LIMITING
// ============================================

/**
 * Get client IP from request
 */
function getClientIP(request: NextRequest): string {
    return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        request.headers.get('x-real-ip') ||
        'unknown';
}

/**
 * Cleanup expired rate limit entries
 */
function cleanupExpiredRateLimits(): void {
    const now = Date.now();
    const keysToDelete: string[] = [];

    publicFormRateLimitStore.forEach((entry, key) => {
        if (now > entry.resetTime) {
            keysToDelete.push(key);
        }
    });

    keysToDelete.forEach(key => publicFormRateLimitStore.delete(key));
}

/**
 * Check rate limit for public form submissions
 * 
 * @param request - The incoming request
 * @param workflowId - The form/workflow ID (for per-form tracking)
 * @returns Rate limit validation result
 */
export function checkPublicFormRateLimit(
    request: NextRequest,
    workflowId?: string
): RateLimitValidationResult {
    const ip = getClientIP(request);
    const key = workflowId ? `public-form:${ip}:${workflowId}` : `public-form:${ip}`;
    const now = Date.now();

    // Cleanup expired entries periodically
    cleanupExpiredRateLimits();

    const entry = publicFormRateLimitStore.get(key);

    if (!entry) {
        // First request
        publicFormRateLimitStore.set(key, {
            count: 1,
            resetTime: now + PUBLIC_FORM_RATE_LIMIT.windowMs
        });

        return {
            allowed: true,
            remaining: PUBLIC_FORM_RATE_LIMIT.maxSubmissions - 1
        };
    }

    // Check if window expired
    if (now > entry.resetTime) {
        // Reset counter
        publicFormRateLimitStore.set(key, {
            count: 1,
            resetTime: now + PUBLIC_FORM_RATE_LIMIT.windowMs
        });

        return {
            allowed: true,
            remaining: PUBLIC_FORM_RATE_LIMIT.maxSubmissions - 1
        };
    }

    // Check if limit exceeded
    if (entry.count >= PUBLIC_FORM_RATE_LIMIT.maxSubmissions) {
        const retryAfterSeconds = Math.ceil((entry.resetTime - now) / 1000);

        console.warn(`🚫 Rate limit exceeded for ${key}: ${entry.count}/${PUBLIC_FORM_RATE_LIMIT.maxSubmissions}`);

        return {
            allowed: false,
            remaining: 0,
            retryAfterSeconds
        };
    }

    // Increment counter
    entry.count++;
    publicFormRateLimitStore.set(key, entry);

    return {
        allowed: true,
        remaining: PUBLIC_FORM_RATE_LIMIT.maxSubmissions - entry.count
    };
}

// ============================================
// COMBINED SECURITY VALIDATION
// ============================================

/**
 * Validate all public form security measures
 * 
 * @param request - The incoming request
 * @param honeypotValue - Value of the honeypot field
 * @param sessionToken - Form session token
 * @param workflowId - Optional workflow ID for rate limiting
 * @returns Combined security validation result
 */
export function validatePublicFormSecurity(
    request: NextRequest,
    honeypotValue: string | undefined | null,
    sessionToken: string | undefined | null,
    workflowId?: string
): PublicFormSecurityResult {
    // Check honeypot first (cheapest check)
    const honeypotResult = validateHoneypot(honeypotValue);
    if (!honeypotResult.valid) {
        return {
            allowed: false,
            reason: honeypotResult.reason,
            honeypot: honeypotResult,
            timing: { valid: true },
            rateLimit: { allowed: true, remaining: 0 }
        };
    }

    // Check rate limit
    const rateLimitResult = checkPublicFormRateLimit(request, workflowId);
    if (!rateLimitResult.allowed) {
        return {
            allowed: false,
            reason: `Too many submissions. Please wait ${rateLimitResult.retryAfterSeconds} seconds.`,
            honeypot: honeypotResult,
            timing: { valid: true },
            rateLimit: rateLimitResult
        };
    }

    // Check timing
    const timingResult = validateTiming(sessionToken);
    if (!timingResult.valid) {
        return {
            allowed: false,
            reason: timingResult.reason,
            honeypot: honeypotResult,
            timing: timingResult,
            rateLimit: rateLimitResult
        };
    }

    return {
        allowed: true,
        honeypot: honeypotResult,
        timing: timingResult,
        rateLimit: rateLimitResult
    };
}

// Periodic cleanup every 5 minutes
setInterval(cleanupExpiredRateLimits, 5 * 60 * 1000);
