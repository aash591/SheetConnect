import { NextRequest, NextResponse } from 'next/server';
import { getProjectById, updateProject, deleteProject } from '@/lib/services/projects-service';
import { requireProjectPermission, resolveProjectAccessContext } from '@/lib/shared/project-access';
import { getCurrentUser } from '@/lib/shared/get-current-user';

export async function GET(
    req: NextRequest,
    props: { params: Promise<{ projectId: string }> }
) {
    try {
        const params = await props.params;
        const { projectId } = params;

        // Only require team membership (canAccess) — NOT projects.read.
        // projects.read controls the "Project Settings" section inside the workflow,
        // but basic project info (name) must be available to any team member so
        // they can enter the project and see the header.
        const user = await getCurrentUser(req);
        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const access = await resolveProjectAccessContext(projectId, user);
        if (!access) {
            return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
        }
        if (!access.canAccess) {
            return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
        }

        const project = await getProjectById(projectId);

        if (!project) {
            return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
        }

        return NextResponse.json({ success: true, data: project });
    } catch (error) {
        console.error('Get Project Error:', error);
        return NextResponse.json({ success: false, error: 'Failed to get project' }, { status: 500 });
    }
}

export async function PUT(
    req: NextRequest,
    props: { params: Promise<{ projectId: string }> }
) {
    try {
        const params = await props.params;
        const { projectId } = params;

        const permission = await requireProjectPermission(req, projectId, 'projects', 'update');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await req.json();

        const updated = await updateProject(projectId, body);

        if (!updated) {
            return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
        }

        return NextResponse.json({ success: true, data: updated });
    } catch (error) {
        console.error('Update Project Error:', error);
        return NextResponse.json({ success: false, error: 'Failed to update project' }, { status: 500 });
    }
}

export async function DELETE(
    req: NextRequest,
    props: { params: Promise<{ projectId: string }> }
) {
    try {
        const params = await props.params;
        const { projectId } = params;

        const permission = await requireProjectPermission(req, projectId, 'projects', 'delete');
        if (!permission.ok) {
            return permission.response;
        }

        const deleted = await deleteProject(projectId);

        if (!deleted) {
            return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 });
        }

        return NextResponse.json({ success: true, data: deleted });
    } catch (error) {
        console.error('Delete Project Error:', error);
        return NextResponse.json({ success: false, error: 'Failed to delete project' }, { status: 500 });
    }
}
