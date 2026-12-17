import { NextRequest, NextResponse } from 'next/server';
import { createProject, getProjects } from '@/lib/services/projects-service';
import { getCurrentUser } from '@/lib/shared/get-current-user';
import { canUserCreateProjects } from '@/lib/shared/project-access';

export async function GET(request: NextRequest) {
    try {
        const user = await getCurrentUser(request);

        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        // Get projects based on user role
        const projects = await getProjects({
            userId: user.id,
            role: user.role,
        });

        return NextResponse.json({ success: true, data: projects });
    } catch (error) {
        console.error('Failed to fetch projects:', error);
        return NextResponse.json({ success: false, error: 'Failed to fetch projects' }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    try {
        const user = await getCurrentUser(request);

        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const canCreate = await canUserCreateProjects(user);
        if (!canCreate) {
            return NextResponse.json({ success: false, error: 'Missing permission: projects.create' }, { status: 403 });
        }

        const body = await request.json();

        // Create project with the current user as owner
        const project = await createProject({
            name: body.name,
            description: body.description,
            ownerId: user.id, // Set current user as owner
        });

        return NextResponse.json({ success: true, data: project });
    } catch (error) {
        console.error('Failed to create project:', error);
        return NextResponse.json({ success: false, error: 'Failed to create project' }, { status: 500 });
    }
}

