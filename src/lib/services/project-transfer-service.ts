import { eq, inArray } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import {
    charts,
    projects,
    sheetAlignments,
    sheetBorders,
    sheetCells,
    sheetFills,
    sheetFonts,
    sheetSharedFormulas,
    sheetStyles,
    tableColumns,
    tableRows,
    tables,
    teamMembers,
    teams,
    workflows,
} from '@/lib/drizzle/schema';
import {
    DEFAULT_PROJECT_TRANSFER_OPTIONS,
    PROJECT_TRANSFER_FORMAT,
    PROJECT_TRANSFER_VERSION,
    type ProjectTransferOptions,
    type ProjectTransferPackage,
} from '@/lib/project-transfer-types';
import { sanitizeTableName } from '@/lib/shared/identifier-utils';
import { normalizeTeamPermissions, TEAM_PERMISSION_FULL } from '@/lib/shared/permission-model';
import { resyncTableRowsForTable } from '@/lib/services/sheet-row-storage';

const IMPORT_BATCH_SIZE = 500;
const TABLE_ID_KEYS = new Set(['tableId', 'sourceTableId', 'relationTableId']);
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

type TransferIdMaps = {
    tableIdMap: Map<string, string>;
    teamIdMap: Map<string, string>;
    columnIdMap: Map<string, string>;
};

function records(value: unknown): Record<string, unknown>[] {
    return value as Record<string, unknown>[];
}

function stringValue(value: unknown): string | null {
    return typeof value === 'string' && value.length > 0 ? value : null;
}

function numberValue(value: unknown, fallback = 0): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function booleanValue(value: unknown, fallback: boolean): boolean {
    return typeof value === 'boolean' ? value : fallback;
}

function dateValue(value: unknown): Date | null {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
    if (typeof value !== 'string' && typeof value !== 'number') return null;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function cloneJson<T>(value: T): T {
    if (value === null || value === undefined) return value;
    return JSON.parse(JSON.stringify(value)) as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeProjectTransferOptions(input?: Partial<ProjectTransferOptions>): ProjectTransferOptions {
    const options = {
        ...DEFAULT_PROJECT_TRANSFER_OPTIONS,
        ...(input || {}),
    };

    // Actions, charts and rows reference table/column IDs and cannot be restored
    // safely without their sheet metadata.
    if (options.attachments) {
        options.data = true;
    }
    if (options.actionStructure || options.charts || options.data) {
        options.sheetStructure = true;
    }

    return options;
}

function remapReferences(value: unknown, maps: TransferIdMaps, parentKey?: string): unknown {
    if (Array.isArray(value)) {
        if (parentKey === 'memberIds') return [];
        if (parentKey && TEAM_ID_ARRAY_KEYS.has(parentKey)) {
            return value.flatMap((item) => {
                const mapped = typeof item === 'string' ? maps.teamIdMap.get(item) : null;
                return mapped ? [mapped] : [];
            });
        }
        if (parentKey && COLUMN_ID_ARRAY_KEYS.has(parentKey)) {
            return value.flatMap((item) => {
                const mapped = typeof item === 'string' ? maps.columnIdMap.get(item) : null;
                return mapped ? [mapped] : [];
            });
        }
        return value.map((item) => remapReferences(item, maps));
    }

    if (!isRecord(value)) return value;

    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
        if (typeof child === 'string') {
            if (TABLE_ID_KEYS.has(key)) result[key] = maps.tableIdMap.get(child) ?? null;
            else if (TEAM_ID_KEYS.has(key)) result[key] = maps.teamIdMap.get(child) ?? null;
            else if (COLUMN_ID_KEYS.has(key)) result[key] = maps.columnIdMap.get(child) ?? null;
            else result[key] = child;
            continue;
        }
        result[key] = remapReferences(child, maps, key);
    }
    return result;
}

function uniqueStrings(values: Array<unknown>): string[] {
    return Array.from(new Set(values.filter((value): value is string => typeof value === 'string' && value.length > 0)));
}

async function selectByIds(tx: any, table: any, idColumn: any, ids: string[]) {
    if (ids.length === 0) return [];
    return tx.select().from(table).where(inArray(idColumn, ids));
}

export function isProjectTransferPackage(value: unknown): value is ProjectTransferPackage {
    if (!isRecord(value) || value.format !== PROJECT_TRANSFER_FORMAT || value.version !== PROJECT_TRANSFER_VERSION) {
        return false;
    }
    if (!isRecord(value.project) || !stringValue(value.project.name) || !isRecord(value.content)) {
        return false;
    }
    const content = value.content;
    return ['tables', 'columns', 'workflows', 'teams', 'charts', 'rows', 'cells', 'sharedFormulas', 'attachments']
        .every((key) => Array.isArray(content[key]));
}

export async function exportProjectPackage(
    projectId: string,
    requestedOptions?: Partial<ProjectTransferOptions>
): Promise<ProjectTransferPackage> {
    const db = getDrizzleDB();
    const options = normalizeProjectTransferOptions(requestedOptions);
    const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!project) throw new Error('Project not found');

    const sourceTables = options.sheetStructure
        ? await db.select().from(tables).where(eq(tables.projectId, projectId)).orderBy(tables.createdAt)
        : [];
    const tableIds = sourceTables.map((table) => table.id);
    const sourceColumns = tableIds.length > 0
        ? await db.select().from(tableColumns).where(inArray(tableColumns.tableId, tableIds)).orderBy(tableColumns.order, tableColumns.createdAt)
        : [];
    const sourceTeams = options.teamStructure
        ? await db.select().from(teams).where(eq(teams.projectId, projectId)).orderBy(teams.createdAt)
        : [];
    const sourceWorkflows = options.actionStructure
        ? await db.select().from(workflows).where(eq(workflows.projectId, projectId)).orderBy(workflows.stageNumber, workflows.createdAt)
        : [];
    const sourceCharts = options.charts
        ? await db.select().from(charts).where(eq(charts.projectId, projectId)).orderBy(charts.sortOrder, charts.createdAt)
        : [];
    const sourceRows = options.data && tableIds.length > 0
        ? await db.select().from(tableRows).where(inArray(tableRows.tableId, tableIds)).orderBy(tableRows.tableId, tableRows.sortKey, tableRows.id)
        : [];
    const sourceCells = options.data && tableIds.length > 0
        ? await db.select().from(sheetCells).where(inArray(sheetCells.tableId, tableIds)).orderBy(sheetCells.tableId, sheetCells.rowId, sheetCells.columnId)
        : [];
    const sourceSharedFormulas = options.data && tableIds.length > 0
        ? await db.select().from(sheetSharedFormulas).where(inArray(sheetSharedFormulas.tableId, tableIds)).orderBy(sheetSharedFormulas.tableId, sheetSharedFormulas.si)
        : [];

    const referencedStyleIds = uniqueStrings([
        ...sourceTables.map((item) => item.defaultStyleId),
        ...sourceColumns.map((item) => item.defaultStyleId),
        ...sourceRows.map((item) => item.defaultStyleId),
        ...sourceCells.map((item) => item.styleId),
    ]);
    const sourceStyles = await selectByIds(db, sheetStyles, sheetStyles.id, referencedStyleIds);
    const sourceFonts = await selectByIds(db, sheetFonts, sheetFonts.id, uniqueStrings(sourceStyles.map((item: any) => item.fontId)));
    const sourceFills = await selectByIds(db, sheetFills, sheetFills.id, uniqueStrings(sourceStyles.map((item: any) => item.fillId)));
    const sourceBorders = await selectByIds(db, sheetBorders, sheetBorders.id, uniqueStrings(sourceStyles.map((item: any) => item.borderId)));
    const sourceAlignments = await selectByIds(db, sheetAlignments, sheetAlignments.id, uniqueStrings(sourceStyles.map((item: any) => item.alignmentId)));

    return {
        format: PROJECT_TRANSFER_FORMAT,
        version: PROJECT_TRANSFER_VERSION,
        exportedAt: new Date().toISOString(),
        options,
        project: {
            name: project.name,
            description: project.description,
            status: project.status,
        },
        content: {
            tables: records(sourceTables),
            columns: records(sourceColumns),
            workflows: records(sourceWorkflows),
            teams: records(sourceTeams),
            charts: records(sourceCharts),
            rows: records(sourceRows),
            cells: records(sourceCells),
            sharedFormulas: records(sourceSharedFormulas),
            attachments: [],
            styles: {
                fonts: records(sourceFonts),
                fills: records(sourceFills),
                borders: records(sourceBorders),
                alignments: records(sourceAlignments),
                styles: records(sourceStyles),
            },
        },
    };
}

async function importHashRecords(
    tx: any,
    schemaTable: any,
    sourceRows: Record<string, unknown>[],
    buildValues: (row: Record<string, unknown>) => Record<string, unknown>
): Promise<Map<string, string>> {
    const idMap = new Map<string, string>();
    for (const source of sourceRows) {
        const oldId = stringValue(source.id);
        const hash = stringValue(source.hash);
        if (!oldId || !hash) continue;

        let [target] = await tx.select({ id: schemaTable.id }).from(schemaTable).where(eq(schemaTable.hash, hash)).limit(1);
        if (!target) {
            [target] = await tx.insert(schemaTable).values(buildValues(source)).onConflictDoNothing().returning({ id: schemaTable.id });
        }
        if (!target) {
            [target] = await tx.select({ id: schemaTable.id }).from(schemaTable).where(eq(schemaTable.hash, hash)).limit(1);
        }
        if (target?.id) idMap.set(oldId, target.id);
    }
    return idMap;
}

function withoutId(row: Record<string, unknown>): Record<string, unknown> {
    const { id: _id, ...values } = row;
    return values;
}

export async function importProjectPackage(params: {
    packageData: ProjectTransferPackage;
    ownerId: string;
    name?: string;
    attachmentUrls?: Map<string, string>;
    onProgress?: (progress: number, message: string) => void;
}) {
    const db = getDrizzleDB();
    const packageData = params.packageData;
    const content = packageData.content;
    const requestedName = params.name?.trim();
    const projectName = (requestedName || `${packageData.project.name} (Imported)`).slice(0, 255);
    const report = (progress: number, message: string) => params.onProgress?.(Math.max(0, Math.min(1, progress)), message);

    return db.transaction(async (tx) => {
        report(0.02, 'Creating project...');
        const [newProject] = await tx.insert(projects).values({
            name: projectName,
            description: packageData.project.description,
            ownerId: params.ownerId,
            status: packageData.project.status || 'active',
        }).returning();

        const [defaultTeam] = await tx.insert(teams).values({
            projectId: newProject.id,
            name: 'Admins',
            description: 'Project administrators with full access',
            permissions: TEAM_PERMISSION_FULL,
            isDefault: true,
        }).returning();
        await tx.insert(teamMembers).values({ teamId: defaultTeam.id, userId: params.ownerId, role: 'lead' });

        const fontMap = await importHashRecords(tx, sheetFonts, content.styles?.fonts || [], withoutId);
        const fillMap = await importHashRecords(tx, sheetFills, content.styles?.fills || [], withoutId);
        const borderMap = await importHashRecords(tx, sheetBorders, content.styles?.borders || [], withoutId);
        const alignmentMap = await importHashRecords(tx, sheetAlignments, content.styles?.alignments || [], withoutId);
        const styleMap = await importHashRecords(tx, sheetStyles, content.styles?.styles || [], (row) => ({
            hash: row.hash,
            fontId: stringValue(row.fontId) ? fontMap.get(String(row.fontId)) ?? null : null,
            fillId: stringValue(row.fillId) ? fillMap.get(String(row.fillId)) ?? null : null,
            borderId: stringValue(row.borderId) ? borderMap.get(String(row.borderId)) ?? null : null,
            alignmentId: stringValue(row.alignmentId) ? alignmentMap.get(String(row.alignmentId)) ?? null : null,
            numFmtPattern: stringValue(row.numFmtPattern),
        }));
        report(0.12, 'Restoring sheet styles...');

        const tableIdMap = new Map<string, string>();
        const columnIdMap = new Map<string, string>();
        const teamIdMap = new Map<string, string>();
        const workflowIdMap = new Map<string, string>();
        const rowIdMap = new Map<string, string>();
        const sharedFormulaIdMap = new Map<string, string>();
        const maps: TransferIdMaps = { tableIdMap, columnIdMap, teamIdMap };

        for (const sourceTeam of content.teams) {
            const oldId = stringValue(sourceTeam.id);
            if (!oldId) continue;
            if (booleanValue(sourceTeam.isDefault, false)) {
                await tx.update(teams).set({
                    description: stringValue(sourceTeam.description),
                    permissions: normalizeTeamPermissions(sourceTeam.permissions, { isDefaultTeam: true }),
                    updatedAt: new Date(),
                }).where(eq(teams.id, defaultTeam.id));
                teamIdMap.set(oldId, defaultTeam.id);
                continue;
            }
            const [created] = await tx.insert(teams).values({
                projectId: newProject.id,
                name: (stringValue(sourceTeam.name) || 'Imported team').slice(0, 255),
                description: stringValue(sourceTeam.description),
                permissions: normalizeTeamPermissions(sourceTeam.permissions, { isDefaultTeam: false }),
                isDefault: false,
            }).returning({ id: teams.id });
            teamIdMap.set(oldId, created.id);
        }
        report(0.2, 'Restoring team structure...');

        for (let index = 0; index < content.tables.length; index += 1) {
            const sourceTable = content.tables[index];
            const oldId = stringValue(sourceTable.id);
            if (!oldId) continue;
            const displayName = stringValue(sourceTable.displayName) || `Sheet ${index + 1}`;
            const [created] = await tx.insert(tables).values({
                projectId: newProject.id,
                tableName: sanitizeTableName(stringValue(sourceTable.tableName) || displayName, {
                    uniqueSuffix: `import_${Date.now().toString(36)}_${index + 1}`,
                }),
                displayName,
                description: stringValue(sourceTable.description),
                tabColor: stringValue(sourceTable.tabColor),
                layout: cloneJson(sourceTable.layout),
                defaultStyleId: stringValue(sourceTable.defaultStyleId) ? styleMap.get(String(sourceTable.defaultStyleId)) ?? null : null,
                schemaName: stringValue(sourceTable.schemaName) || 'app',
            }).returning({ id: tables.id });
            tableIdMap.set(oldId, created.id);
        }
        report(0.3, 'Restoring sheets...');

        for (const sourceColumn of content.columns) {
            const oldId = stringValue(sourceColumn.id);
            const mappedTableId = stringValue(sourceColumn.tableId) ? tableIdMap.get(String(sourceColumn.tableId)) : null;
            if (!oldId || !mappedTableId) continue;
            const relationTableId = stringValue(sourceColumn.relationTableId);
            const [created] = await tx.insert(tableColumns).values({
                tableId: mappedTableId,
                columnName: (stringValue(sourceColumn.columnName) || 'column').slice(0, 100),
                displayName: stringValue(sourceColumn.displayName),
                questionId: stringValue(sourceColumn.questionId),
                dataType: stringValue(sourceColumn.dataType) || 'text',
                relationTableId: relationTableId ? tableIdMap.get(relationTableId) ?? null : null,
                relationColumnName: stringValue(sourceColumn.relationColumnName),
                isNullable: booleanValue(sourceColumn.isNullable, true),
                defaultValue: stringValue(sourceColumn.defaultValue),
                isIndexed: booleanValue(sourceColumn.isIndexed, false),
                isUnique: booleanValue(sourceColumn.isUnique, false),
                order: numberValue(sourceColumn.order),
                data: cloneJson(sourceColumn.data),
                defaultStyleId: stringValue(sourceColumn.defaultStyleId) ? styleMap.get(String(sourceColumn.defaultStyleId)) ?? null : null,
            }).returning({ id: tableColumns.id });
            columnIdMap.set(oldId, created.id);
        }
        report(0.42, 'Restoring columns...');

        for (const sourceWorkflow of content.workflows) {
            const oldId = stringValue(sourceWorkflow.id);
            if (!oldId) continue;
            const sourceTableId = stringValue(sourceWorkflow.tableId);
            const sourceTeamId = stringValue(sourceWorkflow.assignedTeamId);
            const [created] = await tx.insert(workflows).values({
                projectId: newProject.id,
                tableId: sourceTableId ? tableIdMap.get(sourceTableId) ?? null : null,
                assignedTeamId: sourceTeamId ? teamIdMap.get(sourceTeamId) ?? null : null,
                name: (stringValue(sourceWorkflow.name) || 'Imported action').slice(0, 255),
                description: stringValue(sourceWorkflow.description),
                stageNumber: numberValue(sourceWorkflow.stageNumber, 1),
                canCreate: booleanValue(sourceWorkflow.canCreate, false),
                canRead: booleanValue(sourceWorkflow.canRead, true),
                canUpdate: booleanValue(sourceWorkflow.canUpdate, false),
                canDelete: booleanValue(sourceWorkflow.canDelete, false),
                formConfig: remapReferences(cloneJson(sourceWorkflow.formConfig), maps),
                isActive: booleanValue(sourceWorkflow.isActive, true),
            }).returning({ id: workflows.id });
            workflowIdMap.set(oldId, created.id);
        }
        report(0.5, 'Restoring actions...');

        for (let offset = 0; offset < content.rows.length; offset += IMPORT_BATCH_SIZE) {
            const batch = content.rows.slice(offset, offset + IMPORT_BATCH_SIZE);
            const validRows = batch.filter((row) => {
                const oldId = stringValue(row.id);
                const oldTableId = stringValue(row.tableId);
                return !!oldId && !!oldTableId && tableIdMap.has(oldTableId);
            });
            if (validRows.length === 0) continue;
            const inserted = await tx.insert(tableRows).values(validRows.map((row) => ({
                tableId: tableIdMap.get(String(row.tableId))!,
                sortKey: numberValue(row.sortKey),
                submittedWorkflowIds: Array.isArray(row.submittedWorkflowIds)
                    ? row.submittedWorkflowIds.flatMap((id) => typeof id === 'string' && workflowIdMap.has(id) ? [workflowIdMap.get(id)!] : [])
                    : [],
                submittedAtLatest: dateValue(row.submittedAtLatest) || new Date(),
                submittedByLatest: null,
                defaultStyleId: stringValue(row.defaultStyleId) ? styleMap.get(String(row.defaultStyleId)) ?? null : null,
                createdBy: null,
                assignedTo: null,
            }))).returning({ id: tableRows.id });
            validRows.forEach((row, index) => {
                const oldId = stringValue(row.id);
                if (oldId && inserted[index]?.id) rowIdMap.set(oldId, inserted[index].id);
            });
            report(0.5 + ((offset + batch.length) / Math.max(1, content.rows.length)) * 0.16, 'Restoring row structure...');
        }

        for (const sourceFormula of content.sharedFormulas) {
            const oldId = stringValue(sourceFormula.id);
            const mappedTableId = stringValue(sourceFormula.tableId) ? tableIdMap.get(String(sourceFormula.tableId)) : null;
            const mappedRowId = stringValue(sourceFormula.anchorRowId) ? rowIdMap.get(String(sourceFormula.anchorRowId)) : null;
            const mappedColumnId = stringValue(sourceFormula.anchorColumnId) ? columnIdMap.get(String(sourceFormula.anchorColumnId)) : null;
            if (!oldId || !mappedTableId || !mappedRowId || !mappedColumnId) continue;
            const [created] = await tx.insert(sheetSharedFormulas).values({
                tableId: mappedTableId,
                si: stringValue(sourceFormula.si) || oldId,
                anchorRowId: mappedRowId,
                anchorColumnId: mappedColumnId,
                formula: stringValue(sourceFormula.formula) || '',
                refJsonb: cloneJson(sourceFormula.refJsonb),
                xfJsonb: cloneJson(sourceFormula.xfJsonb),
            }).returning({ id: sheetSharedFormulas.id });
            sharedFormulaIdMap.set(oldId, created.id);
        }
        report(0.7, 'Restoring shared formulas...');

        for (let offset = 0; offset < content.cells.length; offset += IMPORT_BATCH_SIZE) {
            const batch = content.cells.slice(offset, offset + IMPORT_BATCH_SIZE).flatMap((cell) => {
                const mappedTableId = stringValue(cell.tableId) ? tableIdMap.get(String(cell.tableId)) : null;
                const mappedRowId = stringValue(cell.rowId) ? rowIdMap.get(String(cell.rowId)) : null;
                const mappedColumnId = stringValue(cell.columnId) ? columnIdMap.get(String(cell.columnId)) : null;
                if (!mappedTableId || !mappedRowId || !mappedColumnId) return [];
                const oldFormulaId = stringValue(cell.sharedFormulaId);
                const oldCellId = stringValue(cell.id);
                const attachmentUrl = oldCellId ? params.attachmentUrls?.get(oldCellId) : undefined;
                return [{
                    tableId: mappedTableId,
                    rowId: mappedRowId,
                    columnId: mappedColumnId,
                    valueType: typeof cell.valueType === 'number' ? cell.valueType : null,
                    richTextJsonb: attachmentUrl ? null : cloneJson(cell.richTextJsonb),
                    textValue: attachmentUrl || stringValue(cell.textValue),
                    numberValue: typeof cell.numberValue === 'number' ? cell.numberValue : null,
                    dateValue: dateValue(cell.dateValue),
                    boolValue: typeof cell.boolValue === 'boolean' ? cell.boolValue : null,
                    formatPattern: stringValue(cell.formatPattern),
                    formula: stringValue(cell.formula),
                    formulaSi: stringValue(cell.formulaSi),
                    formulaRefJsonb: cloneJson(cell.formulaRefJsonb),
                    formulaXfJsonb: cloneJson(cell.formulaXfJsonb),
                    sharedFormulaId: oldFormulaId ? sharedFormulaIdMap.get(oldFormulaId) ?? null : null,
                    styleId: stringValue(cell.styleId) ? styleMap.get(String(cell.styleId)) ?? null : null,
                }];
            });
            if (batch.length > 0) await tx.insert(sheetCells).values(batch);
            report(0.7 + ((offset + Math.min(IMPORT_BATCH_SIZE, content.cells.length - offset)) / Math.max(1, content.cells.length)) * 0.2, 'Restoring sparse cell data...');
        }

        for (const sourceChart of content.charts) {
            const sourceTableId = stringValue(sourceChart.tableId);
            await tx.insert(charts).values({
                projectId: newProject.id,
                tableId: sourceTableId ? tableIdMap.get(sourceTableId) ?? null : null,
                name: (stringValue(sourceChart.name) || 'Imported chart').slice(0, 255),
                chartType: stringValue(sourceChart.chartType) || 'bar',
                config: remapReferences(cloneJson(sourceChart.config), maps),
                sortOrder: numberValue(sourceChart.sortOrder),
                isActive: booleanValue(sourceChart.isActive, true),
            });
        }
        report(0.94, 'Restoring charts...');

        for (const tableId of Array.from(tableIdMap.values())) {
            await resyncTableRowsForTable({ db: tx, tableId });
        }
        report(1, 'Finalizing imported project...');

        return newProject;
    });
}
