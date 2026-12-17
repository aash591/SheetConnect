import { NextRequest, NextResponse } from 'next/server';
import { applyAPISecurityHeaders } from '@/lib/shared/security/security-headers';
import { getCurrentUser, type CurrentUser } from './get-current-user';

type AllowedRole = CurrentUser['role'];

type AdminAuthResult =
    | { ok: true; user: CurrentUser }
    | { ok: false; response: NextResponse };

function createAuthResponse(
    body: { success: false; message: string },
    status: number
): NextResponse {
    return applyAPISecurityHeaders(NextResponse.json(body, { status }));
}

export async function requireAuthenticatedAdmin(request: NextRequest): Promise<AdminAuthResult> {
    const user = await getCurrentUser(request);

    if (!user) {
        return {
            ok: false,
            response: createAuthResponse({
                success: false,
                message: 'Authentication required'
            }, 401)
        };
    }

    return {
        ok: true,
        user,
    };
}

export async function requireAdminRoles(
    request: NextRequest,
    allowedRoles: AllowedRole[]
): Promise<AdminAuthResult> {
    const auth = await requireAuthenticatedAdmin(request);
    if (!auth.ok) {
        return auth;
    }

    if (!allowedRoles.includes(auth.user.role)) {
        return {
            ok: false,
            response: createAuthResponse({
                success: false,
                message: 'You are not authorized to perform this action'
            }, 403)
        };
    }

    return auth;
}

export function isPrivilegedAdminRole(role: string): role is 'super_admin' | 'admin' {
    return role === 'super_admin' || role === 'admin';
}
