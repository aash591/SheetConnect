import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { adminSessions, adminUsers } from '@/lib/drizzle/schema';
import { hashPassword } from '@/lib/shared/auth/auth-utils';
import { eq, and, count, desc, asc, ne, isNull, isNotNull } from 'drizzle-orm';
import { withUpdatedAt } from '@/lib/drizzle/helpers';
import { applyAPISecurityHeaders } from '@/lib/shared/security/security-headers';
import { requireAdminRoles } from '@/lib/shared/admin-auth';

// GET - Fetch admin users with pagination
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdminRoles(request, ['admin', 'super_admin']);
    if (!auth.ok) {
      return auth.response;
    }

    const db = getDrizzleDB();

    // Get pagination and sorting parameters from query string
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '10');
    const offset = (page - 1) * limit;
    const sortBy = searchParams.get('sortBy') || 'created_at';
    const sortOrder = searchParams.get('sortOrder') || 'desc';

    // Validate pagination parameters
    if (page < 1 || limit < 1 || limit > 100) {
      return NextResponse.json({
        success: false,
        message: 'Invalid pagination parameters'
      }, { status: 400 });
    }

    // Validate sorting parameters
    const validSortFields = ['created_at', 'name', 'email', 'role', 'last_login'];
    const validSortOrders = ['asc', 'desc'];

    if (!validSortFields.includes(sortBy) || !validSortOrders.includes(sortOrder)) {
      return NextResponse.json({
        success: false,
        message: 'Invalid sorting parameters'
      }, { status: 400 });
    }

    // Get total count for pagination
    const [countResult] = await db
      .select({ count: count() })
      .from(adminUsers)
      .where(isNull(adminUsers.deletedAt));

    const totalCount = countResult?.count || 0;

    // Build order by clause
    const orderByColumn =
      sortBy === 'created_at' ? adminUsers.createdAt :
        sortBy === 'name' ? adminUsers.name :
            sortBy === 'email' ? adminUsers.email :
              sortBy === 'role' ? adminUsers.role :
                sortBy === 'last_login' ? adminUsers.lastLogin :
                  adminUsers.createdAt;

    const orderByFn = sortOrder === 'asc' ? asc : desc;

    // Fetch paginated admin users
    const adminUsersList = await db
      .select({
        id: adminUsers.id,
        name: adminUsers.name,
        email: adminUsers.email,
        phone: adminUsers.phone,
        avatarUrl: adminUsers.avatarUrl,
        role: adminUsers.role,
        is_active: adminUsers.isActive,
        created_at: adminUsers.createdAt,
        last_login: adminUsers.lastLogin,
      })
      .from(adminUsers)
      .where(isNull(adminUsers.deletedAt))
      .orderBy(orderByFn(orderByColumn))
      .limit(limit)
      .offset(offset);

    // Transform to match expected format (snake_case for API response)
    const transformedUsers = adminUsersList.map(user => ({
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      avatar_url: user.avatarUrl,
      role: user.role,
      is_active: user.is_active,
      created_at: user.created_at.toISOString(),
      last_login: user.last_login?.toISOString() || null,
    }));

    const totalPages = Math.ceil(totalCount / limit);

    const response = NextResponse.json({
      success: true,
      data: transformedUsers,
      pagination: {
        page,
        limit,
        totalCount: totalCount || 0,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1
      }
    });

    return applyAPISecurityHeaders(response);

  } catch (error) {
    console.error('Error fetching admin users:', error);
    return NextResponse.json({
      success: false,
      message: 'An unexpected error occurred while fetching admin users'
    }, { status: 500 });
  }
}

// POST - Create new admin user
export async function POST(request: NextRequest) {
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

    // Validate required fields
    if (!name || !email || !password) {
      return NextResponse.json({
        success: false,
        message: 'Name, email, and password are required'
      }, { status: 400 });
    }

    const db = getDrizzleDB();

    // Only super_admin can create super_admin users
    if (role === 'super_admin' && currentAdmin.role !== 'super_admin') {
      return NextResponse.json({
        success: false,
        message: 'Only super administrators can create super administrator accounts'
      }, { status: 403 });
    }

    // A removed account keeps its identity so project history can reconnect.
    const [existingEmail] = await db
      .select({ id: adminUsers.id, role: adminUsers.role, deletedAt: adminUsers.deletedAt })
      .from(adminUsers)
      .where(eq(adminUsers.email, email))
      .limit(1);

    if (existingEmail && !existingEmail.deletedAt) {
      return NextResponse.json({
        success: false,
        message: 'Email already exists'
      }, { status: 400 });
    }

    if (existingEmail?.role === 'super_admin' && currentAdmin.role !== 'super_admin') {
      return NextResponse.json({
        success: false,
        message: 'Only super administrators can restore super administrator accounts'
      }, { status: 403 });
    }

    // Hash password
    const passwordHash = await hashPassword(password);

    const accountValues = {
      name,
      email,
      phone: phone || null,
      passwordHash,
      role: (role || 'member') as 'super_admin' | 'admin' | 'member',
      isActive: true
    };
    const accountFields = {
      id: adminUsers.id,
      name: adminUsers.name,
      email: adminUsers.email,
      phone: adminUsers.phone,
      role: adminUsers.role,
      isActive: adminUsers.isActive,
      createdAt: adminUsers.createdAt,
      lastLogin: adminUsers.lastLogin,
    };
    // Reuse the historical ID, but require explicit project/team reassignment.
    // The deletedAt guard prevents concurrent requests from overwriting a restoration.
    const [newAdmin] = existingEmail
      ? await db.update(adminUsers)
        .set(withUpdatedAt({ ...accountValues, deletedAt: null, lastLogin: null, avatarUrl: null }))
        .where(and(eq(adminUsers.id, existingEmail.id), isNotNull(adminUsers.deletedAt)))
        .returning(accountFields)
      : await db.insert(adminUsers).values(accountValues).returning(accountFields);

    if (!newAdmin && existingEmail) {
      return NextResponse.json({ success: false, message: 'Email already exists' }, { status: 400 });
    }

    if (!newAdmin) {
      return NextResponse.json({
        success: false,
        message: 'Failed to create admin user. Database error occurred.'
      }, { status: 500 });
    }

    // Transform to match expected format (snake_case for API response)
    const transformedAdmin = {
      id: newAdmin.id,
      name: newAdmin.name,
      email: newAdmin.email,
      phone: newAdmin.phone,
      role: newAdmin.role,
      is_active: newAdmin.isActive,
      created_at: newAdmin.createdAt.toISOString(),
      last_login: newAdmin.lastLogin?.toISOString() || null,
    };

    const response = NextResponse.json({
      success: true,
      message: 'Admin user created successfully',
      data: transformedAdmin
    });

    return applyAPISecurityHeaders(response);

  } catch (error) {
    console.error('Error creating admin user:', error);
    return NextResponse.json({
      success: false,
      message: 'An unexpected error occurred while creating admin user'
    }, { status: 500 });
  }
}
