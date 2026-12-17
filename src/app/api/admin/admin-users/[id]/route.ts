import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { adminSessions, adminUsers, teamMembers, tasks, workflows, charts } from '@/lib/drizzle/schema';
import { hashPassword } from '@/lib/shared/auth/auth-utils';
import { eq, and, ne, isNull, inArray, sql } from 'drizzle-orm';
import { withUpdatedAt } from '@/lib/drizzle/helpers';
import { applyAPISecurityHeaders } from '@/lib/shared/security/security-headers';
import { requireAdminRoles } from '@/lib/shared/admin-auth';

// PUT - Update admin user
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdminRoles(request, ['admin', 'super_admin']);
    if (!auth.ok) {
      return auth.response;
    }

    const currentAdmin = auth.user;

    const body = await request.json();
    const { name, phone, password, role } = body;
    // Email is the sign-in name, so it is stored one way: trimmed and lowercase.
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const { id } = await params;

    // Validate required fields
    if (!name || !email) {
      return NextResponse.json({
        success: false,
        message: 'Name and email are required'
      }, { status: 400 });
    }

    const db = getDrizzleDB();

    // Check if user is trying to change role to super_admin or edit an existing super_admin
    const [targetUser] = await db
      .select({ role: adminUsers.role })
      .from(adminUsers)
      .where(and(eq(adminUsers.id, id), isNull(adminUsers.deletedAt)))
      .limit(1);

    if (!targetUser) {
      return NextResponse.json({
        success: false,
        message: 'User not found'
      }, { status: 404 });
    }

    // Only super_admin can create or edit super_admin users
    const isChangingToSuperAdmin = role === 'super_admin';
    const isEditingSuperAdmin = targetUser.role === 'super_admin';
    
    if ((isChangingToSuperAdmin || isEditingSuperAdmin) && currentAdmin.role !== 'super_admin') {
      return NextResponse.json({
        success: false,
        message: 'Only super administrators can create or edit super administrator accounts'
      }, { status: 403 });
    }

    // Check if email is already taken by another user
    const [existingEmail] = await db
      .select({ id: adminUsers.id })
      .from(adminUsers)
      .where(and(eq(adminUsers.email, email), ne(adminUsers.id, id)))
      .limit(1);

    if (existingEmail) {
      return NextResponse.json({
        success: false,
        message: 'Email is already taken'
      }, { status: 400 });
    }

    // Prepare update data
    const updateData: {
      name: string;
      email: string;
      phone: string | null;
      role: 'super_admin' | 'admin' | 'member';
      passwordHash?: string;
    } = {
      name,
      email,
      phone: phone || null,
      role: (role || 'member') as 'super_admin' | 'admin' | 'member',
    };

    // Hash new password if provided
    if (password && password.trim() !== '') {
      updateData.passwordHash = await hashPassword(password);
    }

    // Update admin user using Drizzle ORM
    const [updatedAdmin] = await db
      .update(adminUsers)
      .set(withUpdatedAt(updateData))
      .where(and(eq(adminUsers.id, id), isNull(adminUsers.deletedAt)))
      .returning({
        id: adminUsers.id,
        name: adminUsers.name,
        email: adminUsers.email,
        phone: adminUsers.phone,
        role: adminUsers.role,
        isActive: adminUsers.isActive,
        createdAt: adminUsers.createdAt,
        lastLogin: adminUsers.lastLogin,
      });

    if (!updatedAdmin) {
      return NextResponse.json({
        success: false,
        message: 'Failed to update admin user. Database error occurred.'
      }, { status: 500 });
    }

    if (password && password.trim() !== '') {
      await db
        .delete(adminSessions)
        .where(eq(adminSessions.adminUserId, id));
    }

    // Transform to match expected format (snake_case for API response)
    const transformedAdmin = {
      id: updatedAdmin.id,
      name: updatedAdmin.name,
      email: updatedAdmin.email,
      phone: updatedAdmin.phone,
      role: updatedAdmin.role,
      is_active: updatedAdmin.isActive,
      created_at: updatedAdmin.createdAt.toISOString(),
      last_login: updatedAdmin.lastLogin?.toISOString() || null,
    };

    const response = NextResponse.json({
      success: true,
      message: 'Admin user updated successfully',
      data: transformedAdmin
    });

    return applyAPISecurityHeaders(response);

  } catch (error) {
    console.error('Error updating admin user:', error);
    return NextResponse.json({
      success: false,
      message: 'An unexpected error occurred while updating admin user'
    }, { status: 500 });
  }
}

// DELETE - Delete admin user
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdminRoles(request, ['admin', 'super_admin']);
    if (!auth.ok) {
      return auth.response;
    }

    const currentAdmin = auth.user;

    const { id } = await params;
    const db = getDrizzleDB();

    // Check if target user is a super_admin
    const [targetUser] = await db
      .select({ role: adminUsers.role })
      .from(adminUsers)
      .where(and(eq(adminUsers.id, id), isNull(adminUsers.deletedAt)))
      .limit(1);

    if (!targetUser) {
      return NextResponse.json({
        success: false,
        message: 'User not found'
      }, { status: 404 });
    }

    // Only super_admin can delete super_admin users
    if (targetUser.role === 'super_admin' && currentAdmin.role !== 'super_admin') {
      return NextResponse.json({
        success: false,
        message: 'Only super administrators can delete super administrator accounts'
      }, { status: 403 });
    }

    // Prevent deleting self
    if (id === currentAdmin.id) {
      return NextResponse.json({
        success: false,
        message: 'Cannot delete your own account'
      }, { status: 400 });
    }

    // Keep the identity row so submissions and tasks remain attributable.
    const deletedUser = await db.transaction(async (tx) => {
      const deletedAt = new Date();
      const [user] = await tx.update(adminUsers)
        .set({ isActive: false, deletedAt, updatedAt: deletedAt })
        .where(and(eq(adminUsers.id, id), isNull(adminUsers.deletedAt)))
        .returning({ id: adminUsers.id });
      if (!user) return null;

      await tx.delete(adminSessions).where(eq(adminSessions.adminUserId, id));
      await tx.delete(teamMembers).where(eq(teamMembers.userId, id));
      await tx.update(tasks)
        .set({ status: 'cancelled', updatedAt: deletedAt })
        .where(and(eq(tasks.assignedTo, id), inArray(tasks.status, ['pending', 'in_progress', 'overdue'])));

      // JSON assignments have no foreign keys. Preserve all other configuration.
      await tx.update(workflows).set({
        formConfig: sql`jsonb_set(${workflows.formConfig}, '{assignments,memberIds}',
          (${workflows.formConfig} #> '{assignments,memberIds}') - ${id})`,
        updatedAt: deletedAt,
      }).where(sql`jsonb_typeof(${workflows.formConfig} #> '{assignments,memberIds}') = 'array'
        AND (${workflows.formConfig} #> '{assignments,memberIds}') ? ${id}`);
      await tx.update(charts).set({
        config: sql`jsonb_set(${charts.config}, '{assignments,memberIds}',
          (${charts.config} #> '{assignments,memberIds}') - ${id})`,
        updatedAt: deletedAt,
      }).where(sql`jsonb_typeof(${charts.config} #> '{assignments,memberIds}') = 'array'
        AND (${charts.config} #> '{assignments,memberIds}') ? ${id}`);
      return user;
    });

    if (!deletedUser) {
      return NextResponse.json({
        success: false,
        message: 'User not found or could not be deleted'
      }, { status: 404 });
    }

    const response = NextResponse.json({
      success: true,
      message: 'Admin user deleted successfully'
    });

    return applyAPISecurityHeaders(response);

  } catch (error: any) {
    console.error('Error deleting admin user:', error);
    
    // Check for foreign key constraint violations
    if (error?.code === '23503' || error?.message?.includes('foreign key constraint')) {
      return NextResponse.json({
        success: false,
        message: 'Cannot delete user: User is referenced by other records. Please remove all references first.'
      }, { status: 409 });
    }

    return NextResponse.json({
      success: false,
      message: error?.message || 'An unexpected error occurred while deleting admin user'
    }, { status: 500 });
  }
}
