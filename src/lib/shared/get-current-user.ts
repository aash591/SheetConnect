/**
 * Get Current User Helper
 * Extracts and validates the current user from request cookies
 */

import { NextRequest } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { adminSessions, adminUsers } from '@/lib/drizzle/schema';
import { decodeAdminToken } from '@/lib/shared/auth';
import { eq, and, gte } from 'drizzle-orm';

export interface CurrentUser {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    avatarUrl: string | null;
    role: 'super_admin' | 'admin' | 'member';
    isActive: boolean;
    lastLogin: string | null;
    sessionId: string;
    sessionToken: string;
    sessionExpiresAt: string;
    tokenExpiresAt: number | null;
}

/**
 * Get the currently authenticated user from the request
 * Returns null if not authenticated or session expired
 */
export async function getCurrentUser(request: NextRequest): Promise<CurrentUser | null> {
    try {
        const adminToken = request.cookies.get('admin_token')?.value;

        if (!adminToken) {
            return null;
        }

        const tokenData = decodeAdminToken(adminToken);

        if (!tokenData || !tokenData.adminId) {
            return null;
        }

        const db = getDrizzleDB();

        const [session] = await db
            .select({
                sessionId: adminSessions.id,
                sessionToken: adminSessions.sessionToken,
                sessionExpiresAt: adminSessions.expiresAt,
                adminId: adminUsers.id,
                adminName: adminUsers.name,
                adminEmail: adminUsers.email,
                adminPhone: adminUsers.phone,
                adminAvatarUrl: adminUsers.avatarUrl,
                adminRole: adminUsers.role,
                adminIsActive: adminUsers.isActive,
                adminLastLogin: adminUsers.lastLogin,
            })
            .from(adminSessions)
            .innerJoin(adminUsers, eq(adminSessions.adminUserId, adminUsers.id))
            .where(
                and(
                    eq(adminSessions.sessionToken, tokenData.code),
                    gte(adminSessions.expiresAt, new Date())
                )
            )
            .limit(1);

        if (!session || session.adminId !== tokenData.adminId || !session.adminIsActive) {
            return null;
        }

        return {
            id: session.adminId,
            name: session.adminName,
            email: session.adminEmail,
            phone: session.adminPhone,
            avatarUrl: session.adminAvatarUrl,
            role: session.adminRole as 'super_admin' | 'admin' | 'member',
            isActive: session.adminIsActive,
            lastLogin: session.adminLastLogin?.toISOString() ?? null,
            sessionId: session.sessionId,
            sessionToken: session.sessionToken,
            sessionExpiresAt: session.sessionExpiresAt.toISOString(),
            tokenExpiresAt: tokenData.expiresAt ?? null,
        };
    } catch (error) {
        console.error('Error getting current user:', error);
        return null;
    }
}

/**
 * Check if user has minimum required role
 */
export function hasMinRole(userRole: string, requiredRole: 'super_admin' | 'admin' | 'member'): boolean {
    const roleHierarchy = { 'super_admin': 3, 'admin': 2, 'member': 1 };
    const userLevel = roleHierarchy[userRole as keyof typeof roleHierarchy] || 0;
    const requiredLevel = roleHierarchy[requiredRole];
    return userLevel >= requiredLevel;
}
