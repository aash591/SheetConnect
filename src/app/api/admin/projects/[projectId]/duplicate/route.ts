import { NextRequest, NextResponse } from 'next/server';
import { duplicateProject } from '@/lib/services/projects-service';
import { canUserCreateProjects, requireProjectPermission } from '@/lib/shared/project-access';

type DuplicateProjectMode = 'withData' | 'structureOnly';

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string }> }
) {
    try {
        const { projectId } = await params;
        const permission = await requireProjectPermission(req, projectId, 'projects', 'read');
        if (!permission.ok) {
            return permission.response;
        }

        const canCreate = await canUserCreateProjects(permission.user);
        if (!canCreate) {
            return NextResponse.json(
                { success: false, error: 'Missing permission: projects.create' },
                { status: 403 }
            );
        }

        let requestedName: string | undefined;
        let mode: DuplicateProjectMode = 'withData';
        try {
            const body = await req.json();
            if (typeof body?.name === 'string' && body.name.trim()) {
                requestedName = body.name.trim();
            }
            if (body?.mode === 'structureOnly') {
                mode = 'structureOnly';
            }
        } catch {
            // Empty body is valid; default name is generated in service.
        }

        const duplicated = await duplicateProject({
            sourceProjectId: projectId,
            ownerId: permission.user.id,
            name: requestedName,
            mode,
        });

        return NextResponse.json({ success: true, data: duplicated });
    } catch (error) {
        console.error('Duplicate Project Error:', error);
        const message = error instanceof Error ? error.message : 'Failed to duplicate project';
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
