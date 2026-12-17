/**
 * Public Options Search API
 * Provides paginated and searchable options for select fields in public forms.
 * Validates that the form is public before returning data.
 * No authentication required.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { sheetCells, tableColumns, workflows } from '@/lib/drizzle/schema';
import { and, eq } from 'drizzle-orm';
import { PUBLIC_FORM_ERRORS } from '@/lib/services/public-form-security';

// Default page size for pagination
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

function extractOptionValue(value: unknown): string | null {
    if (value === null || value === undefined) {
        return null;
    }

    return String(value).trim() === '' ? null : String(value);
}

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ formName: string }> }
) {
    try {
        const { formName } = await params;
        const { searchParams } = new URL(req.url);

        // Required parameters
        const tableId = searchParams.get('tableId');
        const columnId = searchParams.get('columnId');

        // Optional parameters
        const search = searchParams.get('search') || '';
        const page = parseInt(searchParams.get('page') || '1', 10);
        const pageSize = Math.min(
            parseInt(searchParams.get('pageSize') || String(DEFAULT_PAGE_SIZE), 10),
            MAX_PAGE_SIZE
        );

        if (!tableId || !columnId) {
            return NextResponse.json(
                { success: false, error: 'tableId and columnId are required' },
                { status: 400 }
            );
        }

        const db = getDrizzleDB();

        // Validate the form is public before serving options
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

        if (formConfig?.publicAccess !== true || formConfig?.actionType !== 'form') {
            return NextResponse.json(
                { success: false, error: PUBLIC_FORM_ERRORS.FORM_NOT_FOUND },
                { status: 404 }
            );
        }

        // Verify the requested tableId is allowed for this form.
        // It can be the workflow's own table OR a sourceTableId referenced
        // by any column configured in the form's fields (for table-sourced select options).
        if (workflow.tableId !== tableId) {
            // Check if any field in the form references this tableId as a data source
            const formFields = (formConfig?.fields || []) as Array<{ columnId?: string }>;
            const fieldColumnIds = formFields.map(f => f.columnId).filter(Boolean);

            // Fetch the column configs for this form's fields to check sourceTableId
            let isAllowedSource = false;
            if (fieldColumnIds.length > 0 && workflow.tableId) {
                const formColumns = await db
                    .select()
                    .from(tableColumns)
                    .where(eq(tableColumns.tableId, workflow.tableId));

                isAllowedSource = formColumns.some(col => {
                    if (!fieldColumnIds.includes(col.id)) return false;
                    const config = (col.data as any)?.config;
                    return config?.sourceTableId === tableId;
                });
            }

            if (!isAllowedSource) {
                return NextResponse.json(
                    { success: false, error: PUBLIC_FORM_ERRORS.FORM_NOT_FOUND },
                    { status: 403 }
                );
            }
        }

        // Get the column info to find the column name
        const [column] = await db
            .select()
            .from(tableColumns)
            .where(eq(tableColumns.id, columnId))
            .limit(1);

        if (!column) {
            return NextResponse.json(
                { success: false, error: 'Column not found' },
                { status: 404 }
            );
        }

        const cells = await db
            .select({ textValue: sheetCells.textValue })
            .from(sheetCells)
            .where(and(
                eq(sheetCells.tableId, tableId),
                eq(sheetCells.columnId, columnId),
            ));

        // Extract unique values from the column
        const allValues = new Set<string>();

        for (const cell of cells) {
            const value = extractOptionValue(cell.textValue);
            if (value) {
                allValues.add(value);
            }
        }

        // Convert to array and sort
        let options = Array.from(allValues).sort((a, b) =>
            a.toLowerCase().localeCompare(b.toLowerCase())
        );

        // Apply search filter if provided
        if (search.trim()) {
            const searchLower = search.toLowerCase();
            options = options.filter(opt =>
                opt.toLowerCase().includes(searchLower)
            );
        }

        // Calculate pagination
        const totalCount = options.length;
        const totalPages = Math.ceil(totalCount / pageSize);
        const startIndex = (page - 1) * pageSize;
        const endIndex = startIndex + pageSize;

        // Get paginated results
        const paginatedOptions = options.slice(startIndex, endIndex);

        return NextResponse.json({
            success: true,
            data: {
                options: paginatedOptions,
                pagination: {
                    page,
                    pageSize,
                    totalCount,
                    totalPages,
                    hasMore: page < totalPages,
                }
            }
        });

    } catch (error) {
        console.error('Error fetching public options:', error);
        return NextResponse.json(
            { success: false, error: PUBLIC_FORM_ERRORS.SERVER_ERROR },
            { status: 500 }
        );
    }
}
