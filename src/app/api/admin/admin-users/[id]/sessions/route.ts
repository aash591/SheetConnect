import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, gt } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { adminUsers, adminSessions } from '@/lib/drizzle/schema';
import { applyAPISecurityHeaders } from '@/lib/shared/security/security-headers';
import { requireAdminRoles } from '@/lib/shared/admin-auth';

async function getAuthorizedAdminContext(request: NextRequest) {
  const auth = await requireAdminRoles(request, ['admin', 'super_admin']);
  if (!auth.ok) {
    return {
      error: auth.response
    } as const;
  }

  return {
    db: getDrizzleDB(),
    currentAdmin: auth.user
  } as const;
}

async function getTargetUser(id: string) {
  const db = getDrizzleDB();
  const [targetUser] = await db
    .select({ id: adminUsers.id, role: adminUsers.role })
    .from(adminUsers)
    .where(eq(adminUsers.id, id))
    .limit(1);

  return targetUser ?? null;
}

// GET - List active sessions for a user
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authContext = await getAuthorizedAdminContext(request);

    if ('error' in authContext) {
      return authContext.error;
    }

    const { id } = await params;

    const targetUser = await getTargetUser(id);
    if (!targetUser) {
      return NextResponse.json({
        success: false,
        message: 'User not found'
      }, { status: 404 });
    }

    const { db, currentAdmin } = authContext;
    if (targetUser.role === 'super_admin' && currentAdmin.role !== 'super_admin') {
      return NextResponse.json({
        success: false,
        message: 'Only super administrators can manage super administrator sessions'
      }, { status: 403 });
    }

    const activeSessions = await db
      .select({
        id: adminSessions.id,
        sessionToken: adminSessions.sessionToken,
        ipAddress: adminSessions.ipAddress,
        userAgent: adminSessions.userAgent,
        createdAt: adminSessions.createdAt,
        expiresAt: adminSessions.expiresAt,
      })
      .from(adminSessions)
      .where(
        and(
          eq(adminSessions.adminUserId, id),
          gt(adminSessions.expiresAt, new Date())
        )
      )
      .orderBy(desc(adminSessions.createdAt));

    const response = NextResponse.json({
      success: true,
      data: activeSessions.map((session) => ({
        id: session.id,
        ip_address: session.ipAddress,
        user_agent: session.userAgent,
        created_at: session.createdAt.toISOString(),
        expires_at: session.expiresAt.toISOString(),
        is_current: session.sessionToken === currentAdmin.sessionToken,
      }))
    });

    return applyAPISecurityHeaders(response);
  } catch (error) {
    console.error('Error fetching user sessions:', error);
    return NextResponse.json({
      success: false,
      message: 'An unexpected error occurred while fetching sessions'
    }, { status: 500 });
  }
}

// DELETE - Terminate all sessions for a user (or a specific session if sessionId is provided)
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authContext = await getAuthorizedAdminContext(request);

    if ('error' in authContext) {
      return authContext.error;
    }

    const { id } = await params;

    const targetUser = await getTargetUser(id);
    if (!targetUser) {
      return NextResponse.json({
        success: false,
        message: 'User not found'
      }, { status: 404 });
    }

    if (targetUser.role === 'super_admin' && authContext.currentAdmin.role !== 'super_admin') {
      return NextResponse.json({
        success: false,
        message: 'Only super administrators can manage super administrator sessions'
      }, { status: 403 });
    }

    const searchParams = request.nextUrl.searchParams;
    const sessionId = searchParams.get('sessionId');

    const { db } = authContext;

    if (sessionId) {
      await db
        .delete(adminSessions)
        .where(
          and(
            eq(adminSessions.adminUserId, id),
            eq(adminSessions.id, sessionId)
          )
        );
    } else {
      await db
        .delete(adminSessions)
        .where(eq(adminSessions.adminUserId, id));
    }

    const response = NextResponse.json({
      success: true,
      message: sessionId ? 'Session terminated successfully' : 'All sessions terminated successfully'
    });

    return applyAPISecurityHeaders(response);
  } catch (error) {
    console.error('Error terminating sessions:', error);
    return NextResponse.json({
      success: false,
      message: 'An unexpected error occurred while terminating sessions'
    }, { status: 500 });
  }
}
