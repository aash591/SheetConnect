import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { charts } from '@/lib/drizzle/schema/charts';
import { eq, and } from 'drizzle-orm';
import { requireProjectPermission } from '@/lib/shared/project-access';

export async function PUT(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; chartId: string }> }
) {
    try {
        const { projectId, chartId } = await params;
        const permission = await requireProjectPermission(req, projectId, 'charts', 'edit');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await req.json();
        const db = getDrizzleDB();

        const updated = await db
            .update(charts)
            .set({
                ...(body.name !== undefined && { name: body.name }),
                ...(body.chartType !== undefined && { chartType: body.chartType }),
                ...(body.tableId !== undefined && { tableId: body.tableId }),
                ...(body.config !== undefined && { config: body.config }),
                ...(body.sortOrder !== undefined && { sortOrder: body.sortOrder }),
                ...(body.isActive !== undefined && { isActive: body.isActive }),
                updatedAt: new Date(),
            })
            .where(and(eq(charts.id, chartId), eq(charts.projectId, projectId)))
            .returning();

        if (updated.length === 0) {
            return NextResponse.json(
                { success: false, error: 'Chart not found' },
                { status: 404 }
            );
        }

        return NextResponse.json({
            success: true,
            data: updated[0],
        });
    } catch (error) {
        console.error('Failed to update chart:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to update chart' },
            { status: 500 }
        );
    }
}

export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string; chartId: string }> }
) {
    try {
        const { projectId, chartId } = await params;
        const permission = await requireProjectPermission(req, projectId, 'charts', 'delete');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();

        const deleted = await db
            .delete(charts)
            .where(and(eq(charts.id, chartId), eq(charts.projectId, projectId)))
            .returning();

        if (deleted.length === 0) {
            return NextResponse.json(
                { success: false, error: 'Chart not found' },
                { status: 404 }
            );
        }

        return NextResponse.json({
            success: true,
            data: deleted[0],
        });
    } catch (error) {
        console.error('Failed to delete chart:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to delete chart' },
            { status: 500 }
        );
    }
}
