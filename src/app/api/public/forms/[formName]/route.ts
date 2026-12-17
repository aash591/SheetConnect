import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { workflows } from '@/lib/drizzle/schema/workflows';
import { tables } from '@/lib/drizzle/schema/tables';
import { projects } from '@/lib/drizzle/schema/projects';
import { eq, and } from 'drizzle-orm';
import { PUBLIC_FORM_ERRORS } from '@/lib/services/public-form-security';

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ formName: string }> }
) {
    try {
        const { formName } = await params;
        const db = getDrizzleDB();

        // Find all active workflows and check if any match the slug
        // We'll match by converting workflow names to slugs
        const allWorkflows = await db
            .select({
                id: workflows.id,
                name: workflows.name,
                description: workflows.description,
                tableId: workflows.tableId,
                projectId: workflows.projectId,
                tableName: tables.displayName,
                formConfig: workflows.formConfig,
                isActive: workflows.isActive,
            })
            .from(workflows)
            .leftJoin(tables, eq(workflows.tableId, tables.id))
            .where(eq(workflows.isActive, true));

        // Find workflow where the slug matches
        const workflow = allWorkflows.find(w => {
            const name = w.name as string | null;
            if (!name) return false;
            const workflowSlug = name
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '');
            return workflowSlug === formName;
        });

        if (!workflow) {
            // SECURITY: Use generic error message
            return NextResponse.json(
                { success: false, error: PUBLIC_FORM_ERRORS.FORM_NOT_FOUND },
                { status: 404 }
            );
        }
        const formConfig = workflow.formConfig as any;

        // Check if public access is enabled
        if (formConfig?.publicAccess !== true) {
            // SECURITY: Use same generic message as "not found" to prevent enumeration
            return NextResponse.json(
                { success: false, error: PUBLIC_FORM_ERRORS.FORM_NOT_FOUND },
                { status: 404 }
            );
        }

        // Check if it's a form action
        if (formConfig?.actionType !== 'form') {
            // SECURITY: Use same generic message
            return NextResponse.json(
                { success: false, error: PUBLIC_FORM_ERRORS.FORM_NOT_FOUND },
                { status: 404 }
            );
        }

        // Return necessary data for form rendering
        // Note: tableId and projectId are needed for fetching column data
        // Security is enforced at the submission level (honeypot, timing, rate limiting)
        return NextResponse.json({
            success: true,
            data: {
                id: workflow.id, // Workflow ID for form submission
                name: workflow.name,
                description: workflow.description,
                tableId: workflow.tableId, // Needed for column fetching
                projectId: workflow.projectId, // Needed for API calls
                tableName: workflow.tableName,
                formConfig: workflow.formConfig,
                isActive: true, // We already verified it's active
            }
        });
    } catch (error) {
        console.error('Failed to fetch public form:', error);
        // SECURITY: Use generic error message
        return NextResponse.json(
            { success: false, error: PUBLIC_FORM_ERRORS.SERVER_ERROR },
            { status: 500 }
        );
    }
}
