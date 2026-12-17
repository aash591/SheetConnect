import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { canUserCreateProjects } from '@/lib/shared/project-access';

/**
 * GET /api/admin/projects/can-create
 * Returns whether the current user can create projects.
 */
export async function GET(request: NextRequest) {
    try {
        const user = await getCurrentUser(request);
        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const canCreate = await canUserCreateProjects(user);

        return NextResponse.json({
            success: true,
            canCreate,
        });
    } catch (error) {
        console.error('Failed to check project create permission:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to check permission' },
            { status: 500 }
        );
    }
}
