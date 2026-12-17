import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { workflows } from '@/lib/drizzle/schema/workflows';
import { eq } from 'drizzle-orm';
import { getColumns } from '@/lib/services/columns-service';
import { PUBLIC_FORM_ERRORS } from '@/lib/services/public-form-security';

/**
 * Public API endpoint to fetch form columns for a public form.
 * This validates that the form exists, is active, and has public access enabled
 * before returning column data. No authentication required.
 */
export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ formName: string }> }
) {
    try {
        const { formName } = await params;
        const db = getDrizzleDB();

        // Find all active workflows and check if any match the slug
        const allWorkflows = await db
            .select({
                id: workflows.id,
                name: workflows.name,
                tableId: workflows.tableId,
                formConfig: workflows.formConfig,
                isActive: workflows.isActive,
            })
            .from(workflows)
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
            return NextResponse.json(
                { success: false, error: PUBLIC_FORM_ERRORS.FORM_NOT_FOUND },
                { status: 404 }
            );
        }

        const formConfig = workflow.formConfig as any;

        // Verify public access is enabled
        if (formConfig?.publicAccess !== true) {
            return NextResponse.json(
                { success: false, error: PUBLIC_FORM_ERRORS.FORM_NOT_FOUND },
                { status: 404 }
            );
        }

        // Verify it's a form action
        if (formConfig?.actionType !== 'form') {
            return NextResponse.json(
                { success: false, error: PUBLIC_FORM_ERRORS.FORM_NOT_FOUND },
                { status: 404 }
            );
        }

        if (!workflow.tableId) {
            return NextResponse.json(
                { success: false, error: 'Form has no associated table' },
                { status: 400 }
            );
        }

        // Fetch columns for the table
        const columns = await getColumns(workflow.tableId);

        return NextResponse.json({
            success: true,
            data: columns,
        });
    } catch (error) {
        console.error('Failed to fetch public form columns:', error);
        return NextResponse.json(
            { success: false, error: PUBLIC_FORM_ERRORS.SERVER_ERROR },
            { status: 500 }
        );
    }
}
