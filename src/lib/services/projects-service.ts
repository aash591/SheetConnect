import { and, eq, inArray, sql } from 'drizzle-orm';
import { getDrizzleDB } from '../drizzle/db';
import { projects } from '../drizzle/schema/projects';
import { teams, teamMembers } from '../drizzle/schema/teams';
import { adminUsers } from '../drizzle/schema/admin';
import { tables } from '../drizzle/schema/tables';
import { tableColumns } from '../drizzle/schema/table-columns';
import { tableRows } from '../drizzle/schema/table-rows';
import { sheetCells } from '../drizzle/schema/sheet-cells';
import { workflows } from '../drizzle/schema/workflows';
import { charts } from '../drizzle/schema/charts';
import { normalizeTeamPermissions, TEAM_PERMISSION_FULL } from '@/lib/shared/permission-model';
import { sanitizeTableName } from '@/lib/shared/identifier-utils';
import {
    cloneSheetSharedFormulaRecords,
    getResolvedRowOrder,
    resyncTableRowsForTable,
} from './sheet-row-storage';

const TABLE_ID_KEYS = new Set(['tableId', 'sourceTableId', 'relationTableId']);
const TABLE_ID_ARRAY_KEYS = new Set<string>([]);
const TEAM_ID_KEYS = new Set(['assignedTeamId', 'assignToTeamId', 'teamId']);
const TEAM_ID_ARRAY_KEYS = new Set(['teamIds']);
const COLUMN_ID_KEYS = new Set([
    'columnId',
    'sourceColumnId',
    'groupByColumnId',
    'valueColumnId',
    'pivotRowColumnId',
    'pivotColumnColumnId',
]);
const COLUMN_ID_ARRAY_KEYS = new Set(['valueColumnIds', 'pivotFilterColumnIds', 'columnIds']);

type IdMaps = {
    tableIdMap: Map<string, string>;
    teamIdMap: Map<string, string>;
    columnIdMap: Map<string, string>;
};

type DuplicateProjectMode = 'withData' | 'structureOnly';

const ROW_DUPLICATION_BATCH_SIZE = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function cloneJson<T>(value: T): T {
    if (value === null || value === undefined) {
        return value;
    }
    return JSON.parse(JSON.stringify(value)) as T;
}

function mapStringByKey(key: string, value: string, maps: IdMaps): string {
    if (TABLE_ID_KEYS.has(key)) return maps.tableIdMap.get(value) ?? value;
    if (TEAM_ID_KEYS.has(key)) return maps.teamIdMap.get(value) ?? value;
    if (COLUMN_ID_KEYS.has(key)) return maps.columnIdMap.get(value) ?? value;
    return value;
}

function remapArrayByKey(key: string, values: unknown[], maps: IdMaps): unknown[] {
    if (TABLE_ID_ARRAY_KEYS.has(key)) {
        return values.map((item) => (typeof item === 'string' ? maps.tableIdMap.get(item) ?? item : item));
    }
    if (TEAM_ID_ARRAY_KEYS.has(key)) {
        return values.map((item) => (typeof item === 'string' ? maps.teamIdMap.get(item) ?? item : item));
    }
    if (COLUMN_ID_ARRAY_KEYS.has(key)) {
        return values.map((item) => (typeof item === 'string' ? maps.columnIdMap.get(item) ?? item : item));
    }
    return values.map((item) => remapKnownReferences(item, maps));
}

function remapKnownReferences(value: unknown, maps: IdMaps, parentKey?: string): unknown {
    if (Array.isArray(value)) {
        return parentKey ? remapArrayByKey(parentKey, value, maps) : value.map((item) => remapKnownReferences(item, maps));
    }

    if (!isRecord(value)) {
        return value;
    }

    const next: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
        if (typeof child === 'string') {
            next[key] = mapStringByKey(key, child, maps);
            continue;
        }

        if (Array.isArray(child)) {
            next[key] = remapArrayByKey(key, child, maps);
            continue;
        }

        next[key] = remapKnownReferences(child, maps, key);
    }

    return next;
}

function stripTeamAssignments(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map((item) => stripTeamAssignments(item));
    }

    if (!isRecord(value)) {
        return value;
    }

    const next: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
        if (TEAM_ID_KEYS.has(key)) {
            next[key] = null;
            continue;
        }

        if (TEAM_ID_ARRAY_KEYS.has(key) || key === 'memberIds') {
            next[key] = [];
            continue;
        }

        if (key === 'assignments') {
            const sanitizedAssignments = isRecord(child) ? stripTeamAssignments(child) : {};
            next[key] = {
                ...(isRecord(sanitizedAssignments) ? sanitizedAssignments : {}),
                teamIds: [],
                memberIds: [],
            };
            continue;
        }

        next[key] = stripTeamAssignments(child);
    }

    return next;
}

function remapWorkflowFormConfig(formConfig: unknown, maps: IdMaps): unknown {
    if (!isRecord(formConfig)) {
        return formConfig;
    }

    const cloned = stripTeamAssignments(remapKnownReferences(cloneJson(formConfig), maps));
    if (!isRecord(cloned) || !Array.isArray(cloned.fields)) {
        return cloned;
    }

    cloned.fields = cloned.fields.map((field) => {
        if (!isRecord(field)) {
            return field;
        }

        const nextField = { ...field };
        if (typeof nextField.columnId === 'string') {
            nextField.columnId = maps.columnIdMap.get(nextField.columnId) ?? nextField.columnId;
        }
        if (typeof nextField.id === 'string' && maps.columnIdMap.has(nextField.id)) {
            nextField.id = maps.columnIdMap.get(nextField.id)!;
        }

        return stripTeamAssignments(remapKnownReferences(nextField, maps));
    });

    return cloned;
}

function remapSubmittedWorkflowIds(
    submittedWorkflowIds: unknown,
    workflowIdMap: Map<string, string>
) {
    if (!Array.isArray(submittedWorkflowIds)) {
        return [];
    }

    return Array.from(new Set(
        submittedWorkflowIds
            .map((value) => (typeof value === 'string' ? workflowIdMap.get(value) : null))
            .filter((value): value is string => typeof value === 'string' && value.length > 0)
    ));
}

async function makeDuplicateProjectName(
    tx: any,
    originalName: string
): Promise<string> {
    const existingProjects = await tx
        .select({ name: projects.name })
        .from(projects);

    const existingNames = new Set(
        existingProjects
            .map((project: { name: string | null }) => project.name?.trim())
            .filter((name: string | undefined): name is string => !!name)
    );

    let index = 1;
    let candidate = `${originalName}_${index}`;

    while (existingNames.has(candidate)) {
        index += 1;
        candidate = `${originalName}_${index}`;
    }

    return candidate;
}

export async function createProject(data: {
    name: string;
    description?: string;
    ownerId: string; // Required: who is creating this project
}) {
    const db = getDrizzleDB();

    // 1. Create the project with owner
    const [project] = await db.insert(projects).values({
        name: data.name,
        description: data.description,
        ownerId: data.ownerId,
    }).returning();

    // 2. Create default "Admins" team for this project
    const [adminTeam] = await db.insert(teams).values({
        projectId: project.id,
        name: 'Admins',
        description: 'Project administrators with full access',
        permissions: TEAM_PERMISSION_FULL,
        isDefault: true,
    }).returning();

    // 3. Add the owner to the Admins team as "lead"
    await db.insert(teamMembers).values({
        teamId: adminTeam.id,
        userId: data.ownerId,
        role: 'lead',
    });

    return project;
}

export async function getProjects(options?: {
    userId?: string;
    role?: 'super_admin' | 'admin' | 'member';
}) {
    const db = getDrizzleDB();

    // Helper to get select fields (DRY)
    const selectFields = {
        id: projects.id,
        name: projects.name,
        description: projects.description,
        ownerId: projects.ownerId,
        status: projects.status,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
        ownerName: adminUsers.name,
    };

    // Super admins see all projects
    if (!options?.userId || options.role === 'super_admin') {
        return db.select(selectFields)
            .from(projects)
            .leftJoin(adminUsers, eq(projects.ownerId, adminUsers.id))
            .orderBy(projects.createdAt);
    }

    // Both admins and members see projects through team membership.
    // Admins additionally see projects they own (even if not in any team).
    const userTeams = await db
        .select({
            projectId: teams.projectId,
            isDefault: teams.isDefault,
            permissions: teams.permissions,
        })
        .from(teamMembers)
        .innerJoin(teams, eq(teamMembers.teamId, teams.id))
        .where(eq(teamMembers.userId, options.userId));

    const teamProjectIds = new Set(
        userTeams
            .filter((team) =>
                normalizeTeamPermissions(team.permissions, {
                    isDefaultTeam: Boolean(team.isDefault),
                }).projects.read
            )
            .map((team) => team.projectId)
            .filter((projectId): projectId is string => Boolean(projectId))
    );

    // Admins also see projects they own (even if not in any team for that project)
    if (options.role === 'admin') {
        const ownedProjects = await db
            .select({ id: projects.id })
            .from(projects)
            .where(eq(projects.ownerId, options.userId));
        for (const p of ownedProjects) {
            teamProjectIds.add(p.id);
        }
    }

    const projectIds = Array.from(teamProjectIds);

    if (projectIds.length === 0) {
        return [];
    }

    // Use inArray for multiple project IDs
    return db.select(selectFields)
        .from(projects)
        .leftJoin(adminUsers, eq(projects.ownerId, adminUsers.id))
        .where(inArray(projects.id, projectIds))
        .orderBy(projects.createdAt);
}

export async function getProjectById(id: string) {
    const db = getDrizzleDB();
    const [project] = await db.select()
        .from(projects)
        .where(eq(projects.id, id))
        .limit(1);
    return project;
}

export async function updateProject(id: string, data: Partial<{ name: string; description: string; status: string }>) {
    const db = getDrizzleDB();
    const [updated] = await db.update(projects)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(projects.id, id))
        .returning();
    return updated;
}

export async function duplicateProject(params: {
    sourceProjectId: string;
    ownerId: string;
    name?: string;
    mode?: DuplicateProjectMode;
}) {
    const db = getDrizzleDB();
    const uniqueSuffixBase = Date.now().toString(36);
    const duplicationMode: DuplicateProjectMode = params.mode === 'structureOnly' ? 'structureOnly' : 'withData';

    return db.transaction(async (tx) => {
        const [sourceProject] = await tx
            .select()
            .from(projects)
            .where(eq(projects.id, params.sourceProjectId))
            .limit(1);

        if (!sourceProject) {
            throw new Error('Source project not found');
        }

        const projectName = params.name?.trim() || await makeDuplicateProjectName(tx, sourceProject.name);
        const [newProject] = await tx
            .insert(projects)
            .values({
                name: projectName,
                description: sourceProject.description,
                ownerId: params.ownerId,
                status: sourceProject.status,
            })
            .returning();

        // Every project must have a default Admins team; owner is added as lead.
        const [targetDefaultTeam] = await tx
            .insert(teams)
            .values({
                projectId: newProject.id,
                name: 'Admins',
                description: 'Project administrators with full access',
                permissions: TEAM_PERMISSION_FULL,
                isDefault: true,
            })
            .returning();

        await tx
            .insert(teamMembers)
            .values({
                teamId: targetDefaultTeam.id,
                userId: params.ownerId,
                role: 'lead',
            })
            .onConflictDoNothing();

        // Team setup and memberships are intentionally not copied on project duplication.
        const teamIdMap = new Map<string, string>();

        const sourceTables = await tx
            .select()
            .from(tables)
            .where(eq(tables.projectId, params.sourceProjectId))
            .orderBy(tables.createdAt);

        const tableIdMap = new Map<string, string>();
        const columnIdMap = new Map<string, string>();
        const workflowIdMap = new Map<string, string>();
        const maps: IdMaps = { tableIdMap, teamIdMap, columnIdMap };

        for (let tableIndex = 0; tableIndex < sourceTables.length; tableIndex += 1) {
            const sourceTable = sourceTables[tableIndex];
            const uniqueSuffix = `${uniqueSuffixBase}_${tableIndex + 1}`;
            const copiedTableName = sanitizeTableName(sourceTable.tableName || sourceTable.displayName, {
                uniqueSuffix,
            });

            const [createdTable] = await tx
                .insert(tables)
                .values({
                    projectId: newProject.id,
                    tableName: copiedTableName,
                    displayName: sourceTable.displayName,
                    description: sourceTable.description,
                    tabColor: sourceTable.tabColor,
                    layout: sourceTable.layout,
                    defaultStyleId: sourceTable.defaultStyleId,
                    schemaName: sourceTable.schemaName,
                })
                .returning();

            tableIdMap.set(sourceTable.id, createdTable.id);
        }

        for (const sourceTable of sourceTables) {
            const mappedTableId = tableIdMap.get(sourceTable.id);
            if (!mappedTableId) {
                continue;
            }

            const sourceCols = await tx
                .select()
                .from(tableColumns)
                .where(eq(tableColumns.tableId, sourceTable.id))
                .orderBy(tableColumns.order, tableColumns.createdAt);

            for (const sourceCol of sourceCols) {
                const mappedRelationTableId = sourceCol.relationTableId
                    ? tableIdMap.get(sourceCol.relationTableId) ?? sourceCol.relationTableId
                    : null;

                const [createdCol] = await tx
                    .insert(tableColumns)
                    .values({
                        tableId: mappedTableId,
                        columnName: sourceCol.columnName,
                        displayName: sourceCol.displayName,
                        questionId: sourceCol.questionId,
                        dataType: sourceCol.dataType,
                        relationTableId: mappedRelationTableId,
                        relationColumnName: sourceCol.relationColumnName,
                        isNullable: sourceCol.isNullable,
                        defaultValue: sourceCol.defaultValue,
                        isIndexed: sourceCol.isIndexed,
                        isUnique: sourceCol.isUnique,
                        order: sourceCol.order,
                        data: sourceCol.data,
                        defaultStyleId: sourceCol.defaultStyleId,
                    })
                    .returning({ id: tableColumns.id });

                columnIdMap.set(sourceCol.id, createdCol.id);
            }
        }

        const sourceWorkflows = await tx
            .select()
            .from(workflows)
            .where(eq(workflows.projectId, params.sourceProjectId))
            .orderBy(workflows.stageNumber, workflows.createdAt);

        for (const sourceWorkflow of sourceWorkflows) {
            const mappedWorkflowTableId = sourceWorkflow.tableId
                ? tableIdMap.get(sourceWorkflow.tableId) ?? null
                : null;

            const [createdWorkflow] = await tx
                .insert(workflows)
                .values({
                    projectId: newProject.id,
                    tableId: mappedWorkflowTableId,
                    assignedTeamId: null,
                    name: sourceWorkflow.name,
                    description: sourceWorkflow.description,
                    stageNumber: sourceWorkflow.stageNumber,
                    canCreate: sourceWorkflow.canCreate,
                    canRead: sourceWorkflow.canRead,
                    canUpdate: sourceWorkflow.canUpdate,
                    canDelete: sourceWorkflow.canDelete,
                    formConfig: remapWorkflowFormConfig(sourceWorkflow.formConfig, maps),
                    isActive: sourceWorkflow.isActive,
                })
                .returning({ id: workflows.id });

            workflowIdMap.set(sourceWorkflow.id, createdWorkflow.id);
        }

        if (duplicationMode === 'withData') {
            for (const sourceTable of sourceTables) {
                const mappedTableId = tableIdMap.get(sourceTable.id);
                if (!mappedTableId) {
                    continue;
                }

                const rowIdMap = new Map<string, string>();
                let offset = 0;

                while (true) {
                    const sourceRows = await tx
                        .select({
                            id: tableRows.id,
                            sortKey: tableRows.sortKey,
                            submittedWorkflowIds: tableRows.submittedWorkflowIds,
                            submittedAtLatest: tableRows.submittedAtLatest,
                            submittedByLatest: tableRows.submittedByLatest,
                            defaultStyleId: tableRows.defaultStyleId,
                            createdBy: tableRows.createdBy,
                        })
                        .from(tableRows)
                        .where(eq(tableRows.tableId, sourceTable.id))
                        .orderBy(tableRows.createdAt, tableRows.id)
                        .limit(ROW_DUPLICATION_BATCH_SIZE)
                        .offset(offset);

                    if (sourceRows.length === 0) {
                        break;
                    }

                    const insertedRows = await tx.insert(tableRows).values(
                        sourceRows.map((row) => {
                            const sortKey = getResolvedRowOrder({
                                sortKey: row.sortKey,
                            });

                            return {
                                tableId: mappedTableId,
                                sortKey,
                                submittedWorkflowIds: remapSubmittedWorkflowIds(row.submittedWorkflowIds, workflowIdMap),
                                submittedAtLatest: row.submittedAtLatest,
                                submittedByLatest: row.submittedByLatest,
                                defaultStyleId: row.defaultStyleId,
                                createdBy: row.createdBy,
                                assignedTo: null,
                            };
                        })
                    ).returning({ id: tableRows.id });

                    sourceRows.forEach((row, index) => {
                        const insertedRow = insertedRows[index];
                        if (insertedRow?.id) {
                            rowIdMap.set(row.id, insertedRow.id);
                        }
                    });

                    offset += sourceRows.length;
                }

                const sharedFormulaIdMap = await cloneSheetSharedFormulaRecords({
                    db: tx,
                    sourceTableId: sourceTable.id,
                    targetTableId: mappedTableId,
                    rowIdMap,
                    columnIdMap,
                });

                offset = 0;

                while (true) {
                    const sourceRows = await tx
                        .select({
                            id: tableRows.id,
                        })
                        .from(tableRows)
                        .where(eq(tableRows.tableId, sourceTable.id))
                        .orderBy(tableRows.createdAt, tableRows.id)
                        .limit(ROW_DUPLICATION_BATCH_SIZE)
                        .offset(offset);

                    if (sourceRows.length === 0) {
                        break;
                    }

                    const sourceRowIds = sourceRows.map((row) => row.id);
                    const sourceSparseCells = await tx
                        .select({
                            rowId: sheetCells.rowId,
                            columnId: sheetCells.columnId,
                            textValue: sheetCells.textValue,
                            valueType: sheetCells.valueType,
                            richTextJsonb: sheetCells.richTextJsonb,
                            numberValue: sheetCells.numberValue,
                            dateValue: sheetCells.dateValue,
                            boolValue: sheetCells.boolValue,
                            formatPattern: sheetCells.formatPattern,
                            formula: sheetCells.formula,
                            formulaSi: sheetCells.formulaSi,
                            formulaRefJsonb: sheetCells.formulaRefJsonb,
                            formulaXfJsonb: sheetCells.formulaXfJsonb,
                            sharedFormulaId: sheetCells.sharedFormulaId,
                            styleId: sheetCells.styleId,
                            createdAt: sheetCells.createdAt,
                            updatedAt: sheetCells.updatedAt,
                        })
                        .from(sheetCells)
                        .where(and(
                            eq(sheetCells.tableId, sourceTable.id),
                            inArray(sheetCells.rowId, sourceRowIds),
                        ));

                    const copiedSparseCells = sourceSparseCells
                        .map((cell) => {
                            const targetRowId = rowIdMap.get(cell.rowId);
                            const targetColumnId = columnIdMap.get(cell.columnId);
                            if (!targetRowId || !targetColumnId) {
                                return null;
                            }

                            return {
                                tableId: mappedTableId,
                                rowId: targetRowId,
                                columnId: targetColumnId,
                                textValue: cell.textValue,
                                valueType: cell.valueType,
                                richTextJsonb: cell.richTextJsonb,
                                numberValue: cell.numberValue,
                                dateValue: cell.dateValue,
                                boolValue: cell.boolValue,
                                formatPattern: cell.formatPattern,
                                formula: cell.formula,
                                formulaSi: cell.formulaSi,
                                formulaRefJsonb: cell.formulaRefJsonb,
                                formulaXfJsonb: cell.formulaXfJsonb,
                                sharedFormulaId: cell.sharedFormulaId
                                    ? sharedFormulaIdMap.get(cell.sharedFormulaId) ?? null
                                    : null,
                                styleId: cell.styleId,
                                createdAt: cell.createdAt,
                                updatedAt: cell.updatedAt,
                            };
                        })
                        .filter((cell): cell is NonNullable<typeof cell> => !!cell);

                    if (copiedSparseCells.length > 0) {
                        await tx
                            .insert(sheetCells)
                            .values(copiedSparseCells)
                            .onConflictDoUpdate({
                                target: [sheetCells.rowId, sheetCells.columnId],
                                set: {
                                    textValue: sql`excluded.text_value`,
                                    valueType: sql`excluded.value_type`,
                                    richTextJsonb: sql`excluded.rich_text_jsonb`,
                                    numberValue: sql`excluded.number_value`,
                                    dateValue: sql`excluded.date_value`,
                                    boolValue: sql`excluded.bool_value`,
                                    formatPattern: sql`excluded.format_pattern`,
                                    formula: sql`excluded.formula`,
                                    formulaSi: sql`excluded.formula_si`,
                                    formulaRefJsonb: sql`excluded.formula_ref_jsonb`,
                                    formulaXfJsonb: sql`excluded.formula_xf_jsonb`,
                                    sharedFormulaId: sql`excluded.shared_formula_id`,
                                    styleId: sql`excluded.style_id`,
                                    updatedAt: sql`excluded.updated_at`,
                                },
                            });
                    }

                    offset += sourceRows.length;
                }

                await resyncTableRowsForTable({
                    db: tx,
                    tableId: mappedTableId,
                });
            }
        }

        const sourceCharts = await tx
            .select()
            .from(charts)
            .where(eq(charts.projectId, params.sourceProjectId))
            .orderBy(charts.sortOrder, charts.createdAt);

        for (const sourceChart of sourceCharts) {
            const mappedChartTableId = sourceChart.tableId
                ? tableIdMap.get(sourceChart.tableId) ?? null
                : null;

            await tx.insert(charts).values({
                projectId: newProject.id,
                tableId: mappedChartTableId,
                name: sourceChart.name,
                chartType: sourceChart.chartType,
                config: stripTeamAssignments(remapKnownReferences(cloneJson(sourceChart.config), maps)),
                sortOrder: sourceChart.sortOrder,
                isActive: sourceChart.isActive,
            });
        }

        return newProject;
    });
}

export async function deleteProject(id: string) {
    const db = getDrizzleDB();

    try {
        // 1. Get all tables for this project
        const projectTables = await db.select()
            .from(projects)
            .where(eq(projects.id, id));

        if (!projectTables || projectTables.length === 0) {
            return null; // Project not found
        }

        // 2. Get all tables associated with this project
        const { tables } = await import('../drizzle/schema/tables');
        const tablesToDelete = await db.select()
            .from(tables)
            .where(eq(tables.projectId, id));

        // 3. Drop each physical table from the database
        const { sql } = await import('drizzle-orm');
        const { getSchemaName } = await import('../drizzle/schema-helper');
        const schema = getSchemaName();

        for (const table of tablesToDelete) {
            try {
                const [physicalTableExists] = await db.execute(sql`
                    SELECT EXISTS (
                        SELECT FROM information_schema.tables
                        WHERE table_schema = ${schema}
                        AND table_name = ${table.tableName}
                    )
                `);

                if (!(physicalTableExists as { exists?: boolean } | undefined)?.exists) {
                    continue;
                }

                await db.execute(sql`
                    DROP TABLE ${sql.identifier(schema)}.${sql.identifier(table.tableName)} CASCADE
                `);
                console.log(`Dropped physical table: ${table.tableName}`);
            } catch (error) {
                console.error(`Error dropping table ${table.tableName}:`, error);
                // Continue with other tables even if one fails
            }
        }

        // 4. Delete all table metadata (columns will be cascade deleted via FK)
        await db.delete(tables).where(eq(tables.projectId, id));

        // 5. Delete the project
        const [deleted] = await db.delete(projects)
            .where(eq(projects.id, id))
            .returning();

        return deleted;
    } catch (error) {
        console.error('Error in cascade delete:', error);
        throw error;
    }
}
