/**
 * Task PATCH API
 * Update task status (e.g., mark as completed)
 */
import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tasks } from '@/lib/drizzle/schema/tasks';
import { eq, and } from 'drizzle-orm';
import { getCurrentUser } from '@/lib/shared/get-current-user';

export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ taskId: string }> }
) {
    try {
        const user = await getCurrentUser(request);
        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const { taskId } = await params;
        const body = await request.json();
        const { status, taskNotes, completionData } = body;

        const db = getDrizzleDB();

        // Verify the task belongs to the current user
        const [existingTask] = await db
            .select()
            .from(tasks)
            .where(and(
                eq(tasks.id, taskId),
                eq(tasks.assignedTo, user.id)
            ))
            .limit(1);

        if (!existingTask) {
            return NextResponse.json(
                { success: false, error: 'Task not found or not assigned to you' },
                { status: 404 }
            );
        }

        // Build update object
        const updateData: Record<string, any> = {
            updatedAt: new Date(),
        };

        if (status) {
            updateData.status = status;
            if (status === 'completed') {
                updateData.completedAt = new Date();
            }
            if (status === 'in_progress' && !existingTask.startedAt) {
                updateData.startedAt = new Date();
            }
        }

        if (taskNotes !== undefined) {
            updateData.taskNotes = taskNotes;
        }

        if (completionData !== undefined) {
            updateData.completionData = completionData;
        }

        const [updatedTask] = await db
            .update(tasks)
            .set(updateData)
            .where(eq(tasks.id, taskId))
            .returning();

        return NextResponse.json({
            success: true,
            data: updatedTask,
        });
    } catch (error) {
        console.error('Failed to update task:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to update task' },
            { status: 500 }
        );
    }
}
