import { NextRequest, NextResponse } from 'next/server';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { tableColumns, tableRows, workflows, tasks } from '@/lib/drizzle/schema';
import { and, eq } from 'drizzle-orm';
import {
    verifyPublicFormAccess,
    getRequiredFields,
    validatePublicFormSecurity,
    PUBLIC_FORM_ERRORS
} from '@/lib/services/public-form-security';
import { validateFormSubmission, sanitizeFormData } from '@/lib/services/form-validation-service';
import { createRowWithPlacement, updateRowCells } from '@/lib/services/row-write-service';
import {
    getHydratedTableRowById,
    syncTableRowProjectionFields,
} from '@/lib/services/sheet-row-storage';
import { touchTable } from '@/lib/services/table-version-service';
import { cancelTasksForSubmittedWorkflows } from '@/lib/services/workflow-trigger-service';
import { getCurrentUser, hasMinRole } from '@/lib/shared/get-current-user';

interface SubmissionCreateRequest {
    tableId: string;
    data: Record<string, unknown>;
    submissionWorkflowId?: string;
    workflowId?: string;
    taskId?: string;
    _hp?: string;
    _fst?: string;
}

interface SubmissionUpdateRequest {
    tableId: string;
    rowId: string;
    updates: Record<string, unknown>;
    submissionWorkflowId?: string;
    taskId?: string;
}

export async function PATCH(request: NextRequest) {
    try {
        const body: SubmissionUpdateRequest = await request.json();
        const { tableId, rowId, updates, submissionWorkflowId, taskId } = body;

        if (!tableId || !rowId || !updates || typeof updates !== 'object') {
            return NextResponse.json(
                { success: false, error: 'Missing required fields: tableId, rowId, updates' },
                { status: 400 }
            );
        }

        const user = await getCurrentUser(request);
        if (!user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const db = getDrizzleDB();

        const [existingRow] = await db
            .select({
                submittedByLatest: tableRows.submittedByLatest,
                submittedWorkflowIds: tableRows.submittedWorkflowIds,
            })
            .from(tableRows)
            .where(eq(tableRows.id, rowId))
            .limit(1);

        if (!existingRow) {
            return NextResponse.json(
                { success: false, error: 'Row not found' },
                { status: 404 }
            );
        }

        let isValidTaskSubmission = false;
        if (taskId) {
            const [task] = await db
                .select({
                    id: tasks.id,
                    rowId: tasks.rowId,
                    workflowId: tasks.workflowId,
                    status: tasks.status,
                })
                .from(tasks)
                .where(and(
                    eq(tasks.id, taskId),
                    eq(tasks.assignedTo, user.id),
                ))
                .limit(1);

            if (!task) {
                return NextResponse.json(
                    { success: false, error: 'Task not found or not assigned to you' },
                    { status: 403 }
                );
            }

            if (task.rowId !== rowId) {
                return NextResponse.json(
                    { success: false, error: 'Task does not match this row' },
                    { status: 400 }
                );
            }

            if (submissionWorkflowId && task.workflowId && task.workflowId !== submissionWorkflowId) {
                return NextResponse.json(
                    { success: false, error: 'Task does not match this workflow' },
                    { status: 400 }
                );
            }

            const taskStatus = (task.status || '').toLowerCase();
            if (taskStatus === 'completed' || taskStatus === 'cancelled' || taskStatus === 'skipped') {
                return NextResponse.json(
                    { success: false, error: 'This task can no longer be submitted' },
                    { status: 409 }
                );
            }

            isValidTaskSubmission = true;
        }

        const submittedBy = existingRow.submittedByLatest || '';
        const isAdmin = hasMinRole(user.role, 'admin');

        const existingWorkflowIds = Array.isArray(existingRow.submittedWorkflowIds)
            ? existingRow.submittedWorkflowIds.map(v => String(v))
            : [];
        const workflowId = submissionWorkflowId || existingWorkflowIds[existingWorkflowIds.length - 1];

        // Resolve workflow config to check allowTeamMemberEdit and allowEditAfterSubmit
        let allowTeamMemberEdit = false;
        if (workflowId) {
            const [workflow] = await db
                .select({ formConfig: workflows.formConfig })
                .from(workflows)
                .where(eq(workflows.id, workflowId))
                .limit(1);

            const formConfig = workflow?.formConfig as any;
            allowTeamMemberEdit = (formConfig?.allowTeamMemberEdit ?? false) === true;
            const allowEditAfterSubmit = (formConfig?.allowEditAfterSubmit ?? false) === true;
            const hasPriorSubmissionForWorkflow = existingWorkflowIds.includes(workflowId);

            // Editing-disabled forms should still allow the first task/form submission.
            // Block only if this row was already submitted for this workflow.
            // Admins can always edit regardless of the allowEditAfterSubmit setting.
            if (!isValidTaskSubmission && !isAdmin && !allowEditAfterSubmit && hasPriorSubmissionForWorkflow) {
                return NextResponse.json(
                    { success: false, error: 'Editing is disabled for this submission' },
                    { status: 403 }
                );
            }
        }

        // Ownership check: block if the submission belongs to another user,
        // unless the user is an admin or the workflow allows team member editing.
        if (!isValidTaskSubmission && !isAdmin && !allowTeamMemberEdit && submittedBy && submittedBy !== user.id) {
            return NextResponse.json(
                { success: false, error: 'You are not allowed to edit this submission' },
                { status: 403 }
            );
        }

        const updatedRow = await updateRowCells({ tableId, rowId, updates });
        if (!updatedRow) {
            return NextResponse.json(
                { success: false, error: 'Row not found' },
                { status: 404 }
            );
        }

        // When a submission is updated via a specific workflow/task, re-attribute it
        // so "My Submissions" reflects the latest submitted workflow for this row.
        let finalRow = updatedRow;
        if (submissionWorkflowId) {
            const currentData = (updatedRow.data as Record<string, unknown>) || {};
            const priorIds = Array.isArray(currentData._submittedWorkflowIds)
                ? (currentData._submittedWorkflowIds as unknown[]).map(v => String(v))
                : [];
            const mergedIds = Array.from(new Set([
                ...priorIds,
                submissionWorkflowId,
            ]));

            const reAttributedRow = await db.transaction(async (tx) => {
                const hydratedRow = await getHydratedTableRowById(rowId, tx);
                if (!hydratedRow) {
                    return null;
                }

                const nextRowData = {
                    ...currentData,
                    _submittedWorkflowIds: mergedIds,
                    _submittedBy: user.id,
                    _submittedAt: new Date().toISOString(),
                };
                const updatedAt = new Date();
                await syncTableRowProjectionFields({
                    db: tx,
                    rowId,
                    rowData: nextRowData,
                    createdAt: hydratedRow.createdAt,
                    updatedAt,
                });
                await touchTable(tableId, tx);

                return getHydratedTableRowById(rowId, tx);
            });

            if (reAttributedRow) {
                finalRow = reAttributedRow;
            }
        }

        if (submissionWorkflowId) {
            await cancelTasksForSubmittedWorkflows({
                rowId,
                workflowIds: [submissionWorkflowId],
                resolvedVia: taskId ? 'task_submission' : 'form_submission',
            });
        }

        return NextResponse.json({
            success: true,
            data: finalRow
        });
    } catch (error) {
        console.error('Error updating submission:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to update submission' },
            { status: 500 }
        );
    }
}

export async function POST(request: NextRequest) {
    try {
        const body: SubmissionCreateRequest = await request.json();
        const { tableId, data } = body;

        if (!tableId) {
            return NextResponse.json(
                { success: false, error: 'Missing tableId' },
                { status: 400 }
            );
        }

        const db = getDrizzleDB();

        let workflowConfig: any = null;
        const isPublicFormSubmission = !!body.workflowId;
        const currentUser = isPublicFormSubmission ? null : await getCurrentUser(request);
        if (!isPublicFormSubmission && !currentUser) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        if (isPublicFormSubmission) {
            const securityResult = validatePublicFormSecurity(
                request,
                body._hp,
                body._fst,
                body.workflowId
            );

            if (!securityResult.allowed) {
                return NextResponse.json(
                    { success: false, error: PUBLIC_FORM_ERRORS.BOT_DETECTED },
                    { status: 403 }
                );
            }

            const authResult = await verifyPublicFormAccess(body.workflowId!, tableId);
            if (!authResult.authorized) {
                return NextResponse.json(
                    { success: false, error: PUBLIC_FORM_ERRORS.FORM_NOT_FOUND },
                    { status: 403 }
                );
            }
            workflowConfig = authResult.workflow?.formConfig;
        }

        let sanitizedData = data || {};
        if (data && typeof data === 'object') {
            sanitizedData = sanitizeFormData(data);

            if (body.workflowId && workflowConfig) {
                const requiredFieldIds = getRequiredFields(workflowConfig);

                const columns = await db
                    .select()
                    .from(tableColumns)
                    .where(eq(tableColumns.tableId, tableId));

                const columnIdToName = new Map(
                    columns.map(col => [col.id, col.columnName])
                );

                const requiredFieldNames = requiredFieldIds
                    .map(id => columnIdToName.get(id))
                    .filter((name): name is string => !!name);

                const validationResult = await validateFormSubmission(
                    tableId,
                    sanitizedData,
                    requiredFieldNames
                );

                if (!validationResult.valid) {
                    return NextResponse.json(
                        {
                            success: false,
                            error: isPublicFormSubmission
                                ? PUBLIC_FORM_ERRORS.VALIDATION_FAILED
                                : 'Validation failed',
                            ...(isPublicFormSubmission ? {} : { validationErrors: validationResult.errors })
                        },
                        { status: 400 }
                    );
                }
            }

            const payloadSize = JSON.stringify(sanitizedData).length;
            const maxSize = 10 * 1024 * 1024;
            if (payloadSize > maxSize) {
                return NextResponse.json(
                    {
                        success: false,
                        error: isPublicFormSubmission
                            ? PUBLIC_FORM_ERRORS.GENERIC
                            : 'Payload too large. Maximum size is 10MB'
                    },
                    { status: 413 }
                );
            }
        }

        const submissionWorkflowId = body.submissionWorkflowId || body.workflowId || null;
        const withMetadata: Record<string, unknown> = {
            ...(sanitizedData as Record<string, unknown>),
            ...(submissionWorkflowId ? { _submittedWorkflowIds: [submissionWorkflowId] } : {}),
            ...(currentUser?.id ? { _submittedBy: currentUser.id } : {}),
            ...(currentUser?.id ? { _submittedAt: new Date().toISOString() } : {}),
        };

        const resultRow = await createRowWithPlacement({
            tableId,
            data: withMetadata
        });

        if (submissionWorkflowId && resultRow?.id) {
            await cancelTasksForSubmittedWorkflows({
                rowId: resultRow.id,
                workflowIds: [submissionWorkflowId],
                resolvedVia: body.taskId
                    ? 'task_submission'
                    : isPublicFormSubmission
                        ? 'public_form_submission'
                        : 'form_submission',
            });
        }

        return NextResponse.json({
            success: true,
            data: resultRow
        });
    } catch (error) {
        console.error('Error creating submission:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to add row' },
            { status: 500 }
        );
    }
}
