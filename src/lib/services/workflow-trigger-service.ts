import { and, asc, count, eq, gt, inArray, or, sql, type SQL } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { adminUsers } from '@/lib/drizzle/schema/admin';
import { workflows } from '@/lib/drizzle/schema/workflows';
import { tableColumns } from '@/lib/drizzle/schema/table-columns';
import { tableRows } from '@/lib/drizzle/schema/table-rows';
import { tasks } from '@/lib/drizzle/schema/tasks';
import { teamMembers, teams } from '@/lib/drizzle/schema/teams';
import {
    buildSheetRowShell,
    getHydratedTableRowById,
    hydrateSheetRowsFromSparseCells,
    syncSheetCellsForRowData,
    syncTableRowProjectionFields,
} from '@/lib/services/sheet-row-storage';
import { touchTable } from '@/lib/services/table-version-service';
import { getWorkflowAssignments } from '@/lib/services/workflow-assignment-service';
import { resolveCellDate } from '@/lib/utils/cell-value';

type TriggerType = 'row_created' | 'field_changed' | 'none';

type ValueOperator = 'equals' | 'not_equals' | 'equals_any' | 'not_equals_any' | 'not_empty' | 'is_empty' | 'any_change' | 'mathematical';

type ComparisonType = 'greater_than' | 'less_than' | 'greater_than_equal' | 'less_than_equal';

interface FieldChangedConfig {
    columnId: string;
    operator: ValueOperator;
    comparisonType?: ComparisonType;
    value?: any;
}

interface TriggerConfig {
    type: TriggerType;
    tableId?: string | null;
    fieldChangedConfig?: FieldChangedConfig | null;
}

type DueDateOffsetUnit = 'days' | 'weeks' | 'months';

/**
 * Optional due date for the tasks a workflow creates.
 *
 * This is deliberately independent of the trigger: the trigger decides *when the
 * card is created* (unchanged behaviour), this decides *when it becomes due*.
 * The card is visible and actionable from the moment it is created either way,
 * so staff can work ahead of the due date.
 */
interface DueDateConfig {
    // Date column whose value carries the due date (usually filled in by the
    // person submitting the previous stage's form, e.g. "Next Follow-up Date").
    sourceColumnId: string;
    offset?: {
        value: number;
        unit: DueDateOffsetUnit;
        direction: 'before' | 'after';
    };
    // 'HH:mm' local time applied to date-only values so cards don't land at midnight.
    timeOfDay?: string;
}

interface OnSubmitActions {
    assignToTeamId?: string;
    updateColumn?: {
        columnId: string;
        value: string;
    };
}

interface Assignments {
    teamIds: string[];
    memberIds: string[];
}

interface WorkflowFormConfig {
    trigger?: TriggerConfig;
    dueDateConfig?: DueDateConfig | null;
    onSubmitActions?: OnSubmitActions;
    assignments?: Assignments;
    fields?: any[];
}

interface WorkflowWithConfig {
    id: string;
    tableId: string | null;
    projectId: string | null;
    stageNumber: number | null;
    formConfig: WorkflowFormConfig | null;
}

interface FieldChange {
    columnName: string;
    oldValue: unknown;
    newValue: unknown;
}

export interface RebuildProjectTasksResult {
    createdTasks: number;
    processedRows: number;
    matchedRows: number;
    fallbackWorkflowCount: number;
}

interface TaskRebuildRowShell {
    id: string;
    sortKey: number;
    submittedWorkflowIds: string[];
    submittedAtLatest: Date;
    submittedByLatest: string | null;
    defaultStyleId: string | null;
}

const TASK_REBUILD_ROW_BATCH_SIZE = 300;
const TASK_REBUILD_INSERT_BATCH_SIZE = 500;

// Simple in-memory cache per table for active workflows and columns
const workflowCache = new Map<
    string,
    {
        loadedAt: number;
        workflows: WorkflowWithConfig[];
    }
>();

const columnCache = new Map<
    string,
    {
        loadedAt: number;
        // Map columnId -> columnName
        idToName: Map<string, string>;
    }
>();

// Keep this near-real-time; stale cache can prevent newly created/edited workflows from triggering.
const CACHE_TTL_MS = 2_000;

/**
 * Give a newly added team member the same currently-open tasks as the other
 * members of that team. Completed workflow submissions are not recreated;
 * only tasks that are still open for at least one teammate are inherited.
 */
export async function syncOpenTeamTasksForMember(params: {
    projectId: string;
    teamId: string;
    userId: string;
}, db: Pick<ReturnType<typeof getDrizzleDB>, 'select' | 'insert'> = getDrizzleDB()): Promise<number> {
    const projectWorkflows = await db
        .select({
            id: workflows.id,
            assignedTeamId: workflows.assignedTeamId,
            formConfig: workflows.formConfig,
        })
        .from(workflows)
        .where(and(
            eq(workflows.projectId, params.projectId),
            eq(workflows.isActive, true),
        ));

    const assignedWorkflowIds = projectWorkflows
        .filter((workflow) => getWorkflowAssignments({
            formConfig: workflow.formConfig,
            fallbackAssignedTeamId: workflow.assignedTeamId,
        }).teamIds.includes(params.teamId))
        .map((workflow) => workflow.id);

    const assigneesByWorkflow = new Map(assignedWorkflowIds.map((workflowId) => [workflowId, [
        { userId: params.userId, teamId: params.teamId },
    ]]));
    return syncOpenTeamTaskAssignments(db, params.projectId, assigneesByWorkflow);
}

async function syncOpenTeamTaskAssignments(
    db: Pick<ReturnType<typeof getDrizzleDB>, 'select' | 'insert'>,
    projectId: string,
    assigneesByWorkflow: Map<string, Array<{ userId: string; teamId: string }>>,
): Promise<number> {
    if (assigneesByWorkflow.size === 0) return 0;
    const openTeamTasks = await db
        .select({
            rowId: tasks.rowId,
            workflowId: tasks.workflowId,
            projectId: tasks.projectId,
            tableId: tasks.tableId,
            priority: tasks.priority,
            dueDate: tasks.dueDate,
            title: tasks.title,
            displayData: tasks.displayData,
            stageNumber: tasks.stageNumber,
            createdBy: tasks.createdBy,
        })
        .from(tasks)
        .where(and(
            eq(tasks.projectId, projectId),
            // Tasks store only the first assigned team. The workflow assignment
            // above determines eligibility for every configured team.
            inArray(tasks.workflowId, Array.from(assigneesByWorkflow.keys())),
            inArray(tasks.status, ['pending', 'in_progress', 'overdue']),
        ));

    const uniqueTasks = new Map<string, typeof openTeamTasks[number]>();
    for (const task of openTeamTasks) {
        if (!task.workflowId) continue;
        uniqueTasks.set(`${task.rowId}:${task.workflowId}`, task);
    }

    let batch: Array<typeof tasks.$inferInsert> = [];
    let syncedTasks = 0;
    const flush = async () => {
        if (batch.length === 0) return;
        const synced = await db.insert(tasks).values(batch).onConflictDoUpdate({
            target: [tasks.rowId, tasks.assignedTo, tasks.workflowId],
            set: {
                assignedTeamId: sql`excluded.assigned_team_id`,
                status: 'pending',
                dueDate: sql`excluded.due_date`,
                completedAt: null,
                startedAt: null,
                snoozedUntil: null,
                completionData: null,
                updatedAt: new Date(),
            },
            // Restore open work cancelled by account removal or hidden by an assignment change.
            setWhere: or(
                eq(tasks.status, 'cancelled'),
                and(
                    eq(tasks.status, 'skipped'),
                    inArray(sql`${tasks.completionData}->>'resolvedVia'`, [
                        'workflow_visibility_check', 'workflow_assignment_update', 'team_deleted',
                    ]),
                ),
            ),
        }).returning({ id: tasks.id });
        syncedTasks += synced.length;
        batch = [];
    };

    for (const task of Array.from(uniqueTasks.values())) {
        if (!task.workflowId) continue;
        for (const assignee of assigneesByWorkflow.get(task.workflowId) || []) {
            batch.push({
                rowId: task.rowId,
                workflowId: task.workflowId,
                projectId: task.projectId,
                tableId: task.tableId,
                assignedTo: assignee.userId,
                assignedTeamId: assignee.teamId,
                status: 'pending',
                priority: task.priority || 'normal',
                dueDate: task.dueDate,
                title: task.title,
                displayData: task.displayData,
                stageNumber: task.stageNumber,
                createdBy: task.createdBy,
            });
            if (batch.length >= TASK_REBUILD_INSERT_BATCH_SIZE) await flush();
        }
    }
    await flush();
    return syncedTasks;
}

async function getActiveWorkflowsForTable(tableId: string): Promise<WorkflowWithConfig[]> {
    const now = Date.now();
    const cached = workflowCache.get(tableId);
    if (cached && now - cached.loadedAt < CACHE_TTL_MS) {
        return cached.workflows;
    }

    const db = getDrizzleDB();
    const rows = await db
        .select({
            id: workflows.id,
            tableId: workflows.tableId,
            projectId: workflows.projectId,
            stageNumber: workflows.stageNumber,
            formConfig: workflows.formConfig,
        })
        .from(workflows)
        .where(and(eq(workflows.tableId, tableId), eq(workflows.isActive, true)));

    const normalized: WorkflowWithConfig[] = rows.map((w: any) => ({
        id: w.id,
        tableId: w.tableId,
        projectId: w.projectId,
        stageNumber: w.stageNumber,
        formConfig: (w.formConfig || null) as WorkflowFormConfig | null,
    }));

    workflowCache.set(tableId, { loadedAt: now, workflows: normalized });
    return normalized;
}

async function getColumnIdToNameMap(tableId: string): Promise<Map<string, string>> {
    const now = Date.now();
    const cached = columnCache.get(tableId);
    if (cached && now - cached.loadedAt < CACHE_TTL_MS) {
        return cached.idToName;
    }

    const db = getDrizzleDB();
    const cols = await db
        .select({
            id: tableColumns.id,
            columnName: tableColumns.columnName,
        })
        .from(tableColumns)
        .where(eq(tableColumns.tableId, tableId));

    const map = new Map<string, string>();
    for (const col of cols) {
        if (col.id && col.columnName) {
            map.set(col.id, col.columnName);
        }
    }

    columnCache.set(tableId, { loadedAt: now, idToName: map });
    return map;
}

function normalizePrimitive(value: unknown): unknown {
    if (value === null || value === undefined) return null;

    if (typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        if ('v' in obj) return obj.v;
        if ('value' in obj) return obj.value;
        return JSON.stringify(obj);
    }

    return value;
}

/**
 * Resolve the due date for a workflow's tasks from the configured date column.
 *
 * Date cells are stored as Excel serials inside a cell object, so the value must
 * go through resolveCellDate() -- `new Date(value)` would yield 1970.
 * Returns null when the workflow has no due date config, the column is missing,
 * or the cell is empty (an empty date field simply means "no due date").
 */
function resolveWorkflowDueDate(params: {
    cfg: WorkflowFormConfig | null | undefined;
    rowData?: Record<string, unknown>;
    idToName: Map<string, string>;
}): Date | null {
    const dueCfg = params.cfg?.dueDateConfig;
    if (!dueCfg?.sourceColumnId || !params.rowData) return null;

    const columnName = params.idToName.get(dueCfg.sourceColumnId);
    if (!columnName) return null;

    const rawValue = params.rowData[columnName];
    if (rawValue === null || rawValue === undefined || rawValue === '') return null;

    const resolved = resolveCellDate(rawValue, 'date');
    if (!resolved || Number.isNaN(resolved.getTime())) return null;

    return applyDueDateOffset(resolved, dueCfg);
}

/** Apply the configured +/- offset and time-of-day to a resolved date cell. */
export function applyDueDateOffset(baseDate: Date, dueCfg: DueDateConfig): Date {
    const result = new Date(baseDate.getTime());

    const offset = dueCfg.offset;
    if (offset && Number.isFinite(offset.value) && offset.value !== 0) {
        const signedValue = offset.direction === 'before' ? -offset.value : offset.value;
        switch (offset.unit) {
            case 'weeks':
                result.setDate(result.getDate() + signedValue * 7);
                break;
            case 'months': {
                // Clamp to the last day of the target month so 31 Mar -1 month
                // lands on 28/29 Feb instead of rolling into March.
                const targetDay = result.getDate();
                result.setDate(1);
                result.setMonth(result.getMonth() + signedValue);
                const lastDayOfTargetMonth = new Date(
                    result.getFullYear(),
                    result.getMonth() + 1,
                    0,
                ).getDate();
                result.setDate(Math.min(targetDay, lastDayOfTargetMonth));
                break;
            }
            case 'days':
            default:
                result.setDate(result.getDate() + signedValue);
                break;
        }
    }

    // Date-only cells resolve to local midnight; move them to the configured
    // working hour so a due card doesn't surface at 00:00 (or, read as UTC, the
    // evening before in +05:30).
    const timeOfDay = dueCfg.timeOfDay;
    if (timeOfDay && /^\d{1,2}:\d{2}$/.test(timeOfDay)) {
        const [hours, minutes] = timeOfDay.split(':').map(Number);
        if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
            const isMidnight = result.getHours() === 0
                && result.getMinutes() === 0
                && result.getSeconds() === 0;
            if (isMidnight) {
                result.setHours(hours, minutes, 0, 0);
            }
        }
    }

    return result;
}

function hasMeaningfulWorkflowFieldValue(value: unknown): boolean {
    if (value === null || value === undefined) return false;

    if (typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        if (!('v' in obj)) return false;
        return obj.v !== null && obj.v !== undefined && obj.v !== '';
    }

    return String(value) !== '';
}

function getEditableWorkflowFields(fields: any[] | undefined): any[] {
    if (!Array.isArray(fields)) return [];
    return fields.filter((field: any) => field && field.mode !== 'readonly');
}

function doesWorkflowFieldHaveValue(params: {
    field: any;
    rowData: Record<string, unknown>;
    idToName: Map<string, string>;
}): boolean {
    const { field, rowData, idToName } = params;

    const fieldId = field?.columnId || field?.id;
    if (!fieldId) return false;

    const columnName = idToName.get(fieldId);
    if (!columnName) return false;

    return hasMeaningfulWorkflowFieldValue(rowData[columnName]);
}

function workflowCountsAsSubmittedFromRow(params: {
    rowData: Record<string, unknown>;
    fields: any[] | undefined;
    idToName: Map<string, string>;
}): boolean {
    const { rowData, fields, idToName } = params;

    const editableFields = getEditableWorkflowFields(fields);
    if (editableFields.length === 0) {
        return false;
    }

    const requiredFields = editableFields.filter((field: any) => field.required === true);

    if (requiredFields.length > 0) {
        return requiredFields.every((field: any) =>
            doesWorkflowFieldHaveValue({ field, rowData, idToName })
        );
    }

    return editableFields.some((field: any) =>
        doesWorkflowFieldHaveValue({ field, rowData, idToName })
    );
}

function matchesFieldChangeCondition(config: FieldChangedConfig, change: FieldChange): boolean {
    const oldVal = normalizePrimitive(change.oldValue);
    const newVal = normalizePrimitive(change.newValue);

    switch (config.operator) {
        case 'any_change':
            return JSON.stringify(oldVal) !== JSON.stringify(newVal);
        case 'equals':
            return String(newVal ?? '') === String(config.value ?? '');
        case 'not_equals':
            return String(newVal ?? '') !== String(config.value ?? '');
        case 'equals_any': {
            // config.value should be an array of values
            if (!Array.isArray(config.value) || config.value.length === 0) return false;
            const normalizedNew = String(newVal ?? '');
            return config.value.some((v: any) => String(v ?? '') === normalizedNew);
        }
        case 'not_equals_any': {
            // config.value should be an array of values; true if newVal does NOT match ANY of the values
            if (!Array.isArray(config.value) || config.value.length === 0) return true;
            const normalizedNewVal = String(newVal ?? '');
            return !config.value.some((v: any) => String(v ?? '') === normalizedNewVal);
        }
        case 'not_empty':
            return newVal !== null && newVal !== '';
        case 'is_empty':
            return newVal === null || newVal === '';
        case 'mathematical': {
            if (config.value === undefined || config.value === null || newVal === null || newVal === undefined) return false;
            const ct = config.comparisonType || 'greater_than';

            // Try date comparison first
            const newDate = new Date(String(newVal));
            const cfgDate = new Date(String(config.value));
            if (!isNaN(newDate.getTime()) && !isNaN(cfgDate.getTime())) {
                switch (ct) {
                    case 'greater_than': return newDate.getTime() > cfgDate.getTime();
                    case 'less_than': return newDate.getTime() < cfgDate.getTime();
                    case 'greater_than_equal': return newDate.getTime() >= cfgDate.getTime();
                    case 'less_than_equal': return newDate.getTime() <= cfgDate.getTime();
                }
            }

            // Numeric comparison
            const numNew = Number(newVal);
            const numCfg = Number(config.value);
            if (isNaN(numNew) || isNaN(numCfg)) return false;
            switch (ct) {
                case 'greater_than': return numNew > numCfg;
                case 'less_than': return numNew < numCfg;
                case 'greater_than_equal': return numNew >= numCfg;
                case 'less_than_equal': return numNew <= numCfg;
                default: return false;
            }
        }
        default:
            return false;
    }
}

async function applyOnSubmitActions(
    tableId: string,
    rowId: string,
    actions: OnSubmitActions | undefined,
): Promise<void> {
    if (!actions) return;

    const db = getDrizzleDB();

    // Currently we support only updateColumn.
    // assignToTeamId will be handled later when row-level or task-level assignment is wired.
    if (!actions.updateColumn) return;

    const idToName = await getColumnIdToNameMap(tableId);
    const columnName = idToName.get(actions.updateColumn.columnId);
    if (!columnName) {
        // Column no longer exists or mismatch
        return;
    }

    await db.transaction(async (tx) => {
        const row = await getHydratedTableRowById(rowId, tx);

        if (!row) return;

        const currentData = row.data || {};
        const nextValue = actions.updateColumn?.value;
        if (currentData[columnName] === nextValue) {
            return;
        }

        const newData = {
            ...currentData,
            [columnName]: nextValue,
        };
        const updatedAt = new Date();

        await tx
            .update(tableRows)
            .set({
                updatedAt,
            })
            .where(eq(tableRows.id, rowId));

        await syncSheetCellsForRowData({
            db: tx,
            tableId,
            rowId,
            rowData: newData,
        });
        await syncTableRowProjectionFields({
            db: tx,
            rowId,
            rowData: newData,
            createdAt: row.createdAt,
            updatedAt,
        });
        await touchTable(tableId, tx);
    });
}
/**
 * Create tasks for all assigned users of a workflow
 */
async function createTasksForWorkflow(params: {
    workflow: WorkflowWithConfig;
    tableId: string;
    rowId: string;
    rowData?: Record<string, unknown>;
}): Promise<void> {
    const { workflow, tableId, rowId, rowData } = params;
    const cfg = workflow.formConfig;

    if (!cfg?.assignments) return;

    const { teamIds = [], memberIds = [] } = cfg.assignments;

    if (teamIds.length === 0 && memberIds.length === 0) return;

    const db = getDrizzleDB();

    // Get all user IDs to assign tasks to
    const userIdsToAssign = new Set<string>(memberIds);

    // Get members from assigned teams
    if (teamIds.length > 0) {
        const teamMemberRows = await db
            .select({ userId: teamMembers.userId })
            .from(teamMembers)
            .where(inArray(teamMembers.teamId, teamIds));

        for (const tm of teamMemberRows) {
            if (tm.userId) {
                userIdsToAssign.add(tm.userId);
            }
        }
    }

    if (userIdsToAssign.size === 0) return;

    // Configurations saved before deletion (or stale clients) can still contain
    // removed members. Never let one stale ID block tasks for the other users.
    const activeUsers = await db.select({ id: adminUsers.id }).from(adminUsers)
        .where(and(inArray(adminUsers.id, Array.from(userIdsToAssign)), eq(adminUsers.isActive, true)));
    const activeUserIds = activeUsers.map(user => user.id);
    if (activeUserIds.length === 0) return;

    // Get column map to ensure displayData follows form order
    const idToName = await getColumnIdToNameMap(tableId);

    // Create display data from row data (using form config order)
    const displayData: Record<string, unknown> = {};
    const formFields = workflow.formConfig?.fields;

    if (rowData && Array.isArray(formFields) && formFields.length > 0) {
        let count = 0;
        for (const field of formFields) {
            if (count >= 3) break;
            const fieldId = field.columnId || field.id;
            if (!fieldId) continue;

            const columnName = idToName.get(fieldId);
            if (columnName && rowData[columnName] !== undefined) {
                let val = rowData[columnName];
                // Extract value from Univer cell format
                if (val && typeof val === 'object' && 'v' in (val as any)) {
                    val = (val as any).v;
                }

                if (val !== null && val !== undefined && val !== '') {
                    displayData[columnName] = val;
                    count++;
                }
            }
        }
    }

    // Fallback: if form config yields nothing, use unstructured row data keys
    if (Object.keys(displayData).length === 0 && rowData) {
        const keys = Object.keys(rowData).filter(k => !k.startsWith('_')).slice(0, 3);
        for (const key of keys) {
            let val = rowData[key];
            if (val && typeof val === 'object' && 'v' in (val as any)) {
                val = (val as any).v;
            }
            displayData[key] = val;
        }
    }

    // Due date (optional, independent of the trigger). The card is created and
    // visible right now either way -- this only decides when it reads as "due".
    const dueDate = resolveWorkflowDueDate({ cfg, rowData, idToName });

    // Generate task title from first field or workflow name
    const firstField = Object.values(displayData)[0];
    const title = firstField
        ? `${workflow.formConfig?.trigger?.type === 'row_created' ? 'New Entry' : 'Update'}: ${String(firstField).slice(0, 50)}`
        : `Task from ${workflow.id.slice(0, 8)}`;

    // Create tasks for each user
    const tasksToInsert = activeUserIds.map(userId => ({
        rowId,
        workflowId: workflow.id,
        projectId: workflow.projectId!,
        tableId,
        assignedTo: userId,
        assignedTeamId: teamIds[0] || null, // Store first team for reference
        status: 'pending',
        priority: 'normal',
        title,
        displayData,
        dueDate,
        stageNumber: workflow.stageNumber,
    }));

    // Insert tasks.
    // If the same row/user/workflow combination already exists (unique constraint),
    // refresh it back to pending so triggers don't silently stop on reused rows.
    try {
        await db
            .insert(tasks)
            .values(tasksToInsert)
            .onConflictDoUpdate({
                target: [tasks.rowId, tasks.assignedTo, tasks.workflowId],
                set: {
                    assignedTeamId: teamIds[0] || null,
                    status: 'pending',
                    priority: 'normal',
                    title,
                    displayData,
                    dueDate,
                    stageNumber: workflow.stageNumber,
                    completedAt: null,
                    completionData: null,
                    updatedAt: new Date(),
                },
            });
    } catch (err) {
        console.error('Error creating tasks:', err);
    }
}

/**
 * Determine which workflows should be auto-submitted vs need tasks.
 * A workflow counts as submitted when all of its required editable fields have
 * values in the row. If it has no required editable fields, fall back to any
 * editable field having a value.
 * Considers ALL workflows with form fields (row_created, none, etc.).
 * Used when data is entered directly in the sheet (not via form submission).
 */
export async function determineWorkflowSubmissionStatus(params: {
    tableId: string;
    rowData: Record<string, unknown>;
}): Promise<{ submittedWorkflowIds: string[]; triggerOnlyWorkflowIds: string[] }> {
    const { tableId, rowData } = params;
    const workflowsForTable = await getActiveWorkflowsForTable(tableId);
    const idToName = await getColumnIdToNameMap(tableId);

    const submittedWorkflowIds: string[] = [];
    const triggerOnlyWorkflowIds: string[] = [];

    for (const wf of workflowsForTable) {
        const cfg = (wf.formConfig || {}) as WorkflowFormConfig;

        const fields = cfg.fields;
        if (!Array.isArray(fields) || fields.length === 0) {
            continue;
        }

        const hasDataForWorkflow = workflowCountsAsSubmittedFromRow({
            rowData,
            fields,
            idToName,
        });

        if (hasDataForWorkflow) {
            submittedWorkflowIds.push(wf.id);
        } else {
            triggerOnlyWorkflowIds.push(wf.id);
        }
    }

    return { submittedWorkflowIds, triggerOnlyWorkflowIds };
}

/**
 * Recreate missing tasks from the current sparse-cell data without replaying
 * on-submit actions. Project transfer intentionally excludes team members, so
 * Actions whose imported assignment has no available user fall back to the
 * imported project's owner/default Admins team.
 *
 * This operation is idempotent. It may restore tasks that the legacy lazy
 * visibility check auto-skipped, but it never reopens a task completed by a user.
 */
export async function rebuildProjectTasksFromActions(params: {
    projectId: string;
    fallbackUserId: string;
    onProgress?: (progress: number, message: string) => void;
}): Promise<RebuildProjectTasksResult> {
    const db = getDrizzleDB();
    const report = (progress: number, message: string) => {
        params.onProgress?.(Math.max(0, Math.min(1, progress)), message);
    };

    report(0.01, 'Loading imported Actions...');
    const projectWorkflows = await db
        .select({
            id: workflows.id,
            tableId: workflows.tableId,
            projectId: workflows.projectId,
            assignedTeamId: workflows.assignedTeamId,
            stageNumber: workflows.stageNumber,
            formConfig: workflows.formConfig,
        })
        .from(workflows)
        .where(and(
            eq(workflows.projectId, params.projectId),
            eq(workflows.isActive, true),
        )) as Array<WorkflowWithConfig & { assignedTeamId: string | null }>;

    const workflowsByTable = new Map<string, Array<WorkflowWithConfig & { assignedTeamId: string | null }>>();
    for (const workflow of projectWorkflows) {
        if (!workflow.tableId) continue;
        const cfg = workflow.formConfig || {};
        const hasPortableAssignment = cfg.assignments !== undefined || Boolean(workflow.assignedTeamId);
        if (!hasPortableAssignment) continue;
        const existing = workflowsByTable.get(workflow.tableId) || [];
        existing.push(workflow);
        workflowsByTable.set(workflow.tableId, existing);
    }

    const tableIds = Array.from(workflowsByTable.keys());
    if (tableIds.length === 0) {
        report(1, 'No assigned Actions need task creation.');
        return { createdTasks: 0, processedRows: 0, matchedRows: 0, fallbackWorkflowCount: 0 };
    }

    const configuredAssignments = new Map(projectWorkflows.map((workflow) => [workflow.id, getWorkflowAssignments({
        formConfig: workflow.formConfig,
        fallbackAssignedTeamId: workflow.assignedTeamId,
    })]));
    const assignmentConfigs = Array.from(configuredAssignments.values());
    const configuredTeamIds = Array.from(new Set(assignmentConfigs.flatMap(({ teamIds }) => teamIds)));
    const configuredMemberIds = Array.from(new Set(assignmentConfigs.flatMap(({ memberIds }) => memberIds)));

    const membershipRows = configuredTeamIds.length > 0
        ? await db
            .select({ teamId: teamMembers.teamId, userId: teamMembers.userId })
            .from(teamMembers)
            .innerJoin(adminUsers, eq(teamMembers.userId, adminUsers.id))
            .innerJoin(teams, eq(teamMembers.teamId, teams.id))
            .where(and(
                inArray(teamMembers.teamId, configuredTeamIds),
                eq(teams.projectId, params.projectId),
                eq(adminUsers.isActive, true),
            ))
        : [];
    const validDirectMembers = configuredMemberIds.length > 0
        ? await db
            .select({ id: adminUsers.id })
            .from(adminUsers)
            .where(and(inArray(adminUsers.id, configuredMemberIds), eq(adminUsers.isActive, true)))
        : [];
    const validDirectMemberIds = new Set(validDirectMembers.map((member) => member.id));
    const membersByTeamId = new Map<string, string[]>();
    for (const membership of membershipRows) {
        const existing = membersByTeamId.get(membership.teamId) || [];
        existing.push(membership.userId);
        membersByTeamId.set(membership.teamId, existing);
    }

    const [defaultTeam] = await db
        .select({ id: teams.id })
        .from(teams)
        .where(and(eq(teams.projectId, params.projectId), eq(teams.isDefault, true)))
        .limit(1);

    const assignmentsByWorkflow = new Map<string, Array<{ userId: string; teamId: string | null }>>();
    const openTaskAssigneesByWorkflow = new Map<string, Array<{ userId: string; teamId: string }>>();
    let fallbackWorkflowCount = 0;
    for (const workflow of projectWorkflows) {
        const cfg = workflow.formConfig || {};
        const { teamIds, memberIds } = configuredAssignments.get(workflow.id)!;
        const teamAssignees = new Map<string, string>();
        for (const teamId of teamIds) {
            for (const userId of membersByTeamId.get(teamId) || []) {
                if (!teamAssignees.has(userId)) teamAssignees.set(userId, teamId);
            }
        }
        if (teamAssignees.size > 0) {
            openTaskAssigneesByWorkflow.set(workflow.id, Array.from(teamAssignees, ([userId, teamId]) => ({ userId, teamId })));
        }
        const assignments = new Map<string, string | null>();
        for (const memberId of memberIds) {
            if (validDirectMemberIds.has(memberId)) assignments.set(memberId, teamIds[0] || null);
        }
        for (const [userId, teamId] of Array.from(teamAssignees.entries())) {
            if (!assignments.has(userId)) assignments.set(userId, teamId);
        }
        if (assignments.size === 0 && (cfg.assignments !== undefined || Boolean(workflow.assignedTeamId))) {
            assignments.set(params.fallbackUserId, defaultTeam?.id || null);
            fallbackWorkflowCount += 1;
        }
        assignmentsByWorkflow.set(
            workflow.id,
            Array.from(assignments, ([userId, teamId]) => ({ userId, teamId })),
        );
    }

    const openTeamTaskRows = await db
        .select({
            rowId: tasks.rowId,
            workflowId: tasks.workflowId,
            teamId: tasks.assignedTeamId,
        })
        .from(tasks)
        .where(and(
            eq(tasks.projectId, params.projectId),
            inArray(tasks.status, ['pending', 'in_progress']),
        ));
    const openTeamTaskKeys = new Set(
        openTeamTaskRows.flatMap((task) => task.workflowId && task.teamId
            ? [`${task.rowId}:${task.workflowId}:${task.teamId}`]
            : []),
    );

    const [{ value: totalRowsValue } = { value: 0 }] = await db
        .select({ value: count() })
        .from(tableRows)
        .where(and(
            inArray(tableRows.tableId, tableIds),
            eq(tableRows.hasMeaningfulData, true),
        ));
    const totalRows = Number(totalRowsValue || 0);
    let processedRows = 0;
    let matchedRows = 0;
    report(0.02, 'Syncing existing open team tasks...');
    let createdTasks = await syncOpenTeamTaskAssignments(db, params.projectId, openTaskAssigneesByWorkflow);
    let pendingTasks: Array<typeof tasks.$inferInsert> = [];

    const flushTasks = async () => {
        if (pendingTasks.length === 0) return;
        const batch = pendingTasks;
        pendingTasks = [];
        const inserted = await db
            .insert(tasks)
            .values(batch)
            .onConflictDoUpdate({
                target: [tasks.rowId, tasks.assignedTo, tasks.workflowId],
                set: {
                    status: 'pending',
                    completedAt: null,
                    startedAt: null,
                    completionData: null,
                    updatedAt: new Date(),
                },
                setWhere: and(
                    eq(tasks.status, 'skipped'),
                    sql`${tasks.completionData}->>'resolvedVia' = 'workflow_visibility_check'`,
                ),
            })
            .returning({ id: tasks.id });
        createdTasks += inserted.length;
    };

    for (const tableId of tableIds) {
        const tableWorkflows = workflowsByTable.get(tableId) || [];
        const idToName = await getColumnIdToNameMap(tableId);
        let lastSortKey: number | null = null;
        let lastRowId: string | null = null;

        while (true) {
            const cursorCondition: SQL<unknown> | undefined = lastSortKey === null || lastRowId === null
                ? undefined
                : or(
                    gt(tableRows.sortKey, lastSortKey),
                    and(eq(tableRows.sortKey, lastSortKey), gt(tableRows.id, lastRowId)),
                );
            const rowShells: TaskRebuildRowShell[] = await db
                .select({
                    id: tableRows.id,
                    sortKey: tableRows.sortKey,
                    submittedWorkflowIds: tableRows.submittedWorkflowIds,
                    submittedAtLatest: tableRows.submittedAtLatest,
                    submittedByLatest: tableRows.submittedByLatest,
                    defaultStyleId: tableRows.defaultStyleId,
                })
                .from(tableRows)
                .where(and(
                    eq(tableRows.tableId, tableId),
                    eq(tableRows.hasMeaningfulData, true),
                    cursorCondition,
                ))
                .orderBy(asc(tableRows.sortKey), asc(tableRows.id))
                .limit(TASK_REBUILD_ROW_BATCH_SIZE);

            if (rowShells.length === 0) break;
            const hydratedRows = await hydrateSheetRowsFromSparseCells({
                db,
                tableId,
                includeStyles: false,
                rows: rowShells.map((row) => buildSheetRowShell(row)),
            });
            const hydratedById = new Map(hydratedRows.map((row) => [String(row.id), row]));

            for (const row of rowShells) {
                const rowData = hydratedById.get(row.id) || {};
                const submittedWorkflowIds = new Set(row.submittedWorkflowIds || []);
                let rowMatched = false;

                for (const workflow of tableWorkflows) {
                    const cfg = workflow.formConfig || {};
                    const trigger = cfg.trigger;
                    const triggerType = trigger?.type || 'none';
                    if (trigger?.tableId && trigger.tableId !== tableId) continue;

                    const workflowAssignments = assignmentsByWorkflow.get(workflow.id) || [];
                    const hasOpenTeamTask = workflowAssignments.some((assignment) => (
                        assignment.teamId
                        && openTeamTaskKeys.has(`${row.id}:${workflow.id}:${assignment.teamId}`)
                    ));
                    if (submittedWorkflowIds.has(workflow.id) && !hasOpenTeamTask) continue;

                    let matches = triggerType === 'row_created' || triggerType === 'none';
                    if (triggerType === 'field_changed' && trigger?.fieldChangedConfig) {
                        const columnName = idToName.get(trigger.fieldChangedConfig.columnId);
                        matches = Boolean(columnName) && matchesFieldChangeCondition(
                            trigger.fieldChangedConfig,
                            {
                                columnName: columnName || '',
                                oldValue: null,
                                newValue: columnName ? rowData[columnName] : null,
                            },
                        );
                    }
                    if (!matches) continue;

                    if (workflowAssignments.length === 0) continue;
                    rowMatched = true;

                    const displayData: Record<string, unknown> = {};
                    const fields = cfg.fields;
                    if (Array.isArray(fields)) {
                        for (const field of fields) {
                            if (Object.keys(displayData).length >= 3) break;
                            const fieldId = field?.columnId || field?.id;
                            const columnName = fieldId ? idToName.get(fieldId) : null;
                            if (!columnName || rowData[columnName] === undefined) continue;
                            const normalized = normalizePrimitive(rowData[columnName]);
                            if (normalized !== null && normalized !== '') displayData[columnName] = normalized;
                        }
                    }
                    if (Object.keys(displayData).length === 0) {
                        for (const key of Object.keys(rowData).filter((key) => !key.startsWith('_')).slice(0, 3)) {
                            displayData[key] = normalizePrimitive(rowData[key]);
                        }
                    }
                    const firstField = Object.values(displayData)[0];
                    const title = firstField
                        ? `${triggerType === 'row_created' ? 'New Entry' : 'Update'}: ${String(firstField).slice(0, 50)}`
                        : `Task from ${workflow.id.slice(0, 8)}`;

                    const rebuiltDueDate = resolveWorkflowDueDate({ cfg, rowData, idToName });

                    for (const assignment of workflowAssignments) {
                        pendingTasks.push({
                            rowId: row.id,
                            workflowId: workflow.id,
                            projectId: params.projectId,
                            tableId,
                            assignedTo: assignment.userId,
                            assignedTeamId: assignment.teamId,
                            status: 'pending',
                            priority: 'normal',
                            title,
                            displayData,
                            dueDate: rebuiltDueDate,
                            stageNumber: workflow.stageNumber,
                        });
                        if (pendingTasks.length >= TASK_REBUILD_INSERT_BATCH_SIZE) await flushTasks();
                    }
                }
                if (rowMatched) matchedRows += 1;
            }

            processedRows += rowShells.length;
            const lastRow = rowShells[rowShells.length - 1];
            lastSortKey = lastRow.sortKey;
            lastRowId = lastRow.id;
            report(
                totalRows > 0 ? 0.05 + (processedRows / totalRows) * 0.94 : 0.99,
                `Creating tasks from Actions (${Math.min(processedRows, totalRows)} of ${totalRows} rows)...`,
            );
            await new Promise<void>((resolve) => setImmediate(resolve));
        }
    }

    await flushTasks();
    report(1, `Synced ${createdTasks} task${createdTasks === 1 ? '' : 's'}.`);
    return { createdTasks, processedRows, matchedRows, fallbackWorkflowCount };
}

export async function runWorkflowTriggersForRowCreated(params: {
    tableId: string;
    rowId: string;
    excludeWorkflowIds?: string[];
    includeNoneTriggers?: boolean; // When true, also create tasks for 'none'-trigger workflows
}) {
    const { tableId, rowId, excludeWorkflowIds, includeNoneTriggers } = params;

    const workflowsForTable = await getActiveWorkflowsForTable(tableId);
    if (workflowsForTable.length === 0) return;

    const db = getDrizzleDB();

    // Get row data for display in tasks
    let rowData: Record<string, unknown> | undefined;
    try {
        rowData = (await getHydratedTableRowById(rowId, db))?.data || undefined;
    } catch (err) {
        console.warn('Could not fetch row data for task display:', err);
    }

    for (const wf of workflowsForTable) {
        const cfg = (wf.formConfig || {}) as WorkflowFormConfig;
        const trigger = cfg.trigger;
        const triggerType = trigger?.type || 'none';
        const isRowCreated = triggerType === 'row_created';
        const isNone = triggerType === 'none';

        // Process row_created triggers always; process 'none' triggers only when includeNoneTriggers is set
        if (!isRowCreated && !(includeNoneTriggers && isNone)) continue;
        // Skip workflows that were auto-attributed as submissions
        if (excludeWorkflowIds?.includes(wf.id)) continue;
        if (isRowCreated && trigger!.tableId && trigger!.tableId !== tableId) continue;

        // Apply on-submit actions
        await applyOnSubmitActions(tableId, rowId, cfg.onSubmitActions);

        // Create tasks for assigned users
        if (wf.projectId) {
            await createTasksForWorkflow({
                workflow: wf,
                tableId,
                rowId,
                rowData,
            });
        }
    }
}

/**
 * Keep task due dates in step with the date column that feeds them.
 *
 * When someone edits "Next Follow-up Date" -- in the form or straight in the
 * sheet -- every still-open task created by a workflow that reads that column
 * is re-dated. Rescheduling is therefore just editing the cell; there is no
 * separate reschedule store to keep in sync. Completed/skipped tasks are left
 * alone so history stays accurate.
 */
export async function syncTaskDueDatesForChangedFields(params: {
    tableId: string;
    rowId: string;
    changes: FieldChange[];
}): Promise<number> {
    const { tableId, rowId, changes } = params;
    if (!changes.length) return 0;

    const workflowsForTable = await getActiveWorkflowsForTable(tableId);
    const workflowsWithDueDates = workflowsForTable.filter(
        (wf) => (wf.formConfig as WorkflowFormConfig | null)?.dueDateConfig?.sourceColumnId,
    );
    if (workflowsWithDueDates.length === 0) return 0;

    const idToName = await getColumnIdToNameMap(tableId);
    const changedColumnNames = new Set(changes.map((change) => change.columnName));
    const db = getDrizzleDB();
    let updatedTasks = 0;

    for (const wf of workflowsWithDueDates) {
        const cfg = (wf.formConfig || {}) as WorkflowFormConfig;
        const sourceColumnId = cfg.dueDateConfig!.sourceColumnId;
        const columnName = idToName.get(sourceColumnId);
        if (!columnName || !changedColumnNames.has(columnName)) continue;

        const change = changes.find((c) => c.columnName === columnName);
        if (!change) continue;

        const resolved = resolveCellDate(change.newValue, 'date');
        // Clearing the date clears the due date rather than deleting the task --
        // the card stays workable, it just stops being due.
        const nextDueDate = resolved && !Number.isNaN(resolved.getTime())
            ? applyDueDateOffset(resolved, cfg.dueDateConfig!)
            : null;

        try {
            const updated = await db
                .update(tasks)
                .set({ dueDate: nextDueDate, updatedAt: new Date() })
                .where(and(
                    eq(tasks.rowId, rowId),
                    eq(tasks.workflowId, wf.id),
                    inArray(tasks.status, ['pending', 'in_progress']),
                ))
                .returning({ id: tasks.id });
            updatedTasks += updated.length;
        } catch (err) {
            console.error('Error syncing task due dates:', err);
        }
    }

    return updatedTasks;
}

export async function runWorkflowTriggersForFieldChanged(params: {
    tableId: string;
    rowId: string;
    changes: FieldChange[];
    excludeWorkflowIds?: string[];
}) {
    const { tableId, rowId, changes, excludeWorkflowIds } = params;

    if (!changes.length) return;

    const workflowsForTable = await getActiveWorkflowsForTable(tableId);
    if (workflowsForTable.length === 0) return;

    const idToName = await getColumnIdToNameMap(tableId);
    const db = getDrizzleDB();

    // Get row data for display in tasks (fetch once for all matching workflows)
    let rowData: Record<string, unknown> | undefined;
    try {
        rowData = (await getHydratedTableRowById(rowId, db))?.data || undefined;
    } catch (err) {
        console.warn('Could not fetch row data for field_changed task display:', err);
    }

    for (const wf of workflowsForTable) {
        const cfg = (wf.formConfig || {}) as WorkflowFormConfig;
        const trigger = cfg.trigger;

        if (!trigger || trigger.type !== 'field_changed' || !trigger.fieldChangedConfig) continue;
        if (excludeWorkflowIds?.includes(wf.id)) continue;
        if (trigger.tableId && trigger.tableId !== tableId) continue;

        const fieldCfg = trigger.fieldChangedConfig;
        const columnName = idToName.get(fieldCfg.columnId);
        if (!columnName) continue;

        const change = changes.find((c) => c.columnName === columnName);
        if (!change) continue;

        if (!matchesFieldChangeCondition(fieldCfg, change)) continue;

        console.log(`🔄 field_changed trigger matched for workflow ${wf.id}: column "${columnName}" changed`);

        // Apply on-submit actions
        await applyOnSubmitActions(tableId, rowId, cfg.onSubmitActions);

        // Create tasks for assigned users (same as row_created trigger)
        if (wf.projectId) {
            await createTasksForWorkflow({
                workflow: wf,
                tableId,
                rowId,
                rowData,
            });
        }
    }
}

/**
 * Cancel/delete pending tasks when the trigger-monitored column value is cleared.
 * e.g. User typed "Ashi" → task created, then user clears that cell → task should be removed.
 */
export async function cancelTasksForClearedFields(params: {
    tableId: string;
    rowId: string;
    clearedColumns: string[]; // columnNames that were cleared (value → null)
}) {
    const { tableId, rowId, clearedColumns } = params;

    if (!clearedColumns.length) return;

    const workflowsForTable = await getActiveWorkflowsForTable(tableId);
    if (workflowsForTable.length === 0) return;

    const idToName = await getColumnIdToNameMap(tableId);
    const db = getDrizzleDB();

    // Find workflows whose trigger column was cleared
    const workflowIdsToCancel: string[] = [];
    for (const wf of workflowsForTable) {
        const cfg = (wf.formConfig || {}) as WorkflowFormConfig;
        const trigger = cfg.trigger;
        const triggerType = trigger?.type || 'none';

        if (triggerType === 'field_changed' && trigger?.fieldChangedConfig) {
            const columnName = idToName.get(trigger.fieldChangedConfig.columnId);
            if (columnName && clearedColumns.includes(columnName)) {
                workflowIdsToCancel.push(wf.id);
            }
        }

        // For row_created and 'none' triggers: cancel if row has no real data left
        if (triggerType === 'row_created' || triggerType === 'none') {
            workflowIdsToCancel.push(wf.id);
        }
    }

    if (workflowIdsToCancel.length === 0) return;

    // For row_created / 'none' workflows, only cancel if the ENTIRE row was cleared
    let rowHasRealData = true;
    const hasRowLevelWorkflows = workflowsForTable.some(wf => {
        const trigger = ((wf.formConfig || {}) as WorkflowFormConfig).trigger;
        const t = trigger?.type || 'none';
        return (t === 'row_created' || t === 'none') && workflowIdsToCancel.includes(wf.id);
    });

    if (hasRowLevelWorkflows) {
        try {
            const row = await getHydratedTableRowById(rowId, db);

            if (row) {
                const data = row.data || {};
                rowHasRealData = Object.entries(data).some(([key, val]) => {
                    if (key.startsWith('_')) return false;
                    if (val === null || val === undefined) return false;
                    if (typeof val !== 'object') return String(val) !== '';
                    const obj = val as Record<string, unknown>;
                    if ('v' in obj) return obj.v !== null && obj.v !== undefined && obj.v !== '';
                    return false;
                });
            }
        } catch (err) {
            // Could not check row data; keep tasks to be safe
        }
    }

    // Build final list of workflow IDs to cancel tasks for
    const finalCancelIds = workflowIdsToCancel.filter(wfId => {
        const wf = workflowsForTable.find(w => w.id === wfId);
        const trigger = ((wf?.formConfig || {}) as WorkflowFormConfig).trigger;
        const t = trigger?.type || 'none';
        // For field_changed: always cancel when the monitored column is cleared
        if (t === 'field_changed') return true;
        // For row_created / 'none': only cancel if row has NO real data left
        if (t === 'row_created' || t === 'none') return !rowHasRealData;
        return false;
    });

    if (finalCancelIds.length === 0) return;

    // Delete pending tasks for these workflows + row
    try {
        await db
            .delete(tasks)
            .where(
                and(
                    eq(tasks.rowId, rowId),
                    eq(tasks.status, 'pending'),
                    inArray(tasks.workflowId, finalCancelIds)
                )
            );
    } catch (err) {
        console.error('Error cancelling tasks for cleared fields:', err);
    }
}

/**
 * Cancel/delete pending tasks when a workflow transitions from "trigger-only" to "submitted".
 * e.g. WF2 had a pending task because only WF1's columns had data. Now user typed in WF2's
 * columns too, so WF2 is submitted → remove the pending task since the work is done.
 */
export async function cancelTasksForSubmittedWorkflows(params: {
    rowId: string;
    workflowIds: string[];
    resolvedVia?: string;
}) {
    const { rowId, workflowIds, resolvedVia = 'workflow_submission' } = params;
    if (!workflowIds.length) return;

    const db = getDrizzleDB();
    try {
        const openTasks = await db
            .select({
                id: tasks.id,
                status: tasks.status,
                completionData: tasks.completionData,
            })
            .from(tasks)
            .where(
                and(
                    eq(tasks.rowId, rowId),
                    inArray(tasks.status, ['pending', 'in_progress']),
                    inArray(tasks.workflowId, workflowIds)
                )
            );

        if (openTasks.length === 0) return;

        const resolvedAt = new Date();
        const resolvedAtIso = resolvedAt.toISOString();

        await db.transaction(async (tx) => {
            for (const task of openTasks) {
                const existingCompletionData =
                    task.completionData && typeof task.completionData === 'object' && !Array.isArray(task.completionData)
                        ? (task.completionData as Record<string, unknown>)
                        : task.completionData !== null && task.completionData !== undefined
                            ? { previousCompletionData: task.completionData }
                            : {};

                await tx
                    .update(tasks)
                    .set({
                        status: 'skipped',
                        completedAt: resolvedAt,
                        completionData: {
                            ...existingCompletionData,
                            autoResolved: true,
                            resolvedVia,
                            resolvedAt: resolvedAtIso,
                            previousStatus: task.status,
                        },
                        updatedAt: resolvedAt,
                    })
                    .where(eq(tasks.id, task.id));
            }
        });
    } catch (err) {
        console.error('Error auto-resolving tasks for submitted workflows:', err);
    }
}
