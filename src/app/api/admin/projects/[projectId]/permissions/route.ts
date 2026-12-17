import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { resolveProjectAccessContext } from '@/lib/shared/project-access';

/**
 * GET /api/admin/projects/[projectId]/permissions
 * Returns the current user's resolved permissions for this project.
 * Used by the client-side to show/hide UI elements based on permissions.
 */
export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ projectId: string }> }
) {
    try {
        const { projectId } = await params;
        const user = await getCurrentUser(request);

        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const access = await resolveProjectAccessContext(projectId, user);

        if (!access) {
            return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
        }

        return NextResponse.json({
            success: true,
            data: {
                canAccess: access.canAccess,
                isSuperAdmin: access.isSuperAdmin,
                isOwner: access.isOwner,
                permissions: access.permissions,
            },
        });
    } catch (error) {
        console.error('Failed to get project permissions:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to get permissions' },
            { status: 500 }
        );
    }
}
