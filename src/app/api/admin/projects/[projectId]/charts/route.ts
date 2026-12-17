import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { charts } from '@/lib/drizzle/schema/charts';
import { tables } from '@/lib/drizzle/schema/tables';
import { eq } from 'drizzle-orm';
import { requireProjectPermission } from '@/lib/shared/project-access';

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string }> }
) {
    try {
        const { projectId } = await params;
        const permission = await requireProjectPermission(req, projectId, 'charts', 'read');
        if (!permission.ok) {
            return permission.response;
        }

        const db = getDrizzleDB();

        const chartsList = await db
            .select({
                id: charts.id,
                name: charts.name,
                chartType: charts.chartType,
                tableId: charts.tableId,
                tableName: tables.displayName,
                config: charts.config,
                sortOrder: charts.sortOrder,
                isActive: charts.isActive,
                createdAt: charts.createdAt,
                updatedAt: charts.updatedAt,
            })
            .from(charts)
            .leftJoin(tables, eq(charts.tableId, tables.id))
            .where(eq(charts.projectId, projectId))
            .orderBy(charts.sortOrder, charts.createdAt, charts.id);

        return NextResponse.json({
            success: true,
            data: chartsList,
        });
    } catch (error) {
        console.error('Failed to fetch charts:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch charts' },
            { status: 500 }
        );
    }
}

export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ projectId: string }> }
) {
    try {
        const { projectId } = await params;
        const permission = await requireProjectPermission(req, projectId, 'charts', 'create');
        if (!permission.ok) {
            return permission.response;
        }

        const body = await req.json();
        const db = getDrizzleDB();

        const newChart = await db
            .insert(charts)
            .values({
                projectId,
                tableId: body.tableId,
                name: body.name,
                chartType: body.chartType,
                config: body.config || {},
                sortOrder: body.sortOrder || 0,
                isActive: body.isActive !== undefined ? body.isActive : true,
            })
            .returning();

        return NextResponse.json({
            success: true,
            data: newChart[0],
        });
    } catch (error) {
        console.error('Failed to create chart:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to create chart' },
            { status: 500 }
        );
    }
}
