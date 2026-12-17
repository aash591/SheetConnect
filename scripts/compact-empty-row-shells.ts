/**
 * Removes a caller-specified, contiguous range of verified-empty row shells,
 * then compacts the remaining visual row positions. The command is a dry run
 * unless --apply is supplied.
 *
 * Example:
 *   npm run repair:empty-row-shells -- --table-id=<uuid> --from=655 --to=1148
 *   npm run repair:empty-row-shells -- --table-id=<uuid> --from=655 --to=1148 --apply
 */

import * as dotenv from 'dotenv';
import postgres from 'postgres';
import { randomUUID } from 'node:crypto';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });

const args = process.argv.slice(2);
const apply = args.includes('--apply');

function getRequiredArgument(name: string): string {
    const value = args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3).trim();
    if (!value) throw new Error(`--${name} is required`);
    return value;
}

const tableId = getRequiredArgument('table-id');
const fromPosition = Number(getRequiredArgument('from'));
const toPosition = Number(getRequiredArgument('to'));

if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tableId)) {
    throw new Error('Invalid --table-id UUID');
}
if (!Number.isSafeInteger(fromPosition) || !Number.isSafeInteger(toPosition) || fromPosition < 1 || toPosition < fromPosition) {
    throw new Error('--from and --to must define a positive position range');
}

const dbHost = process.env.DB_HOST;
const dbPassword = process.env.DB_PASSWORD || process.env.SUPABASE_DB_PASSWORD;
if (!dbHost || !dbPassword) {
    throw new Error('DB_HOST and DB_PASSWORD (or SUPABASE_DB_PASSWORD) are required');
}

const dbUser = process.env.DB_USER || 'postgres';
const dbPort = process.env.DB_PORT || '5432';
const dbName = process.env.DB_NAME || 'postgres';
const sslMode = process.env.DB_SSL === 'true' ? 'require' : 'disable';
const connectionString = `postgresql://${dbUser}:${dbPassword}@${dbHost}:${dbPort}/${dbName}?sslmode=${sslMode}`;
const sql = postgres(connectionString, { max: 1, connect_timeout: 30 });

const projectEnvironment = (process.env.PROJECT_ENVIRONMENT || 'DEVELOPMENT').toUpperCase();
const schemaName = projectEnvironment === 'PRODUCTION'
    ? (process.env.DB_SCHEMA_NAME_PROD || 'public')
    : (process.env.DB_SCHEMA_NAME_DEV || 'public');

type AuditResult = {
    project: string | null;
    tableName: string;
    totalRows: number | string;
    rangeRows: number | string;
    verifiedEmptyRows: number | string;
    rowsWithTasks: number | string;
    rowsWithSharedFormulas: number | string;
    meaningfulRows: number | string;
};

const hasRealCellValue = sql`(
    real_cell.number_value IS NOT NULL
    OR real_cell.date_value IS NOT NULL
    OR real_cell.bool_value IS NOT NULL
    OR NULLIF(BTRIM(COALESCE(real_cell.text_value, '')), '') IS NOT NULL
)`;

async function audit(db: postgres.Sql): Promise<AuditResult> {
    const result = await db<AuditResult[]>`
        WITH target_rows AS (
            SELECT tr.*,
                NOT tr.has_meaningful_data
                AND cardinality(tr.submitted_workflow_ids) = 0
                AND NOT EXISTS (
                    SELECT 1
                    FROM sheet_cells real_cell
                    WHERE real_cell.row_id = tr.id
                      AND ${hasRealCellValue}
                ) AS is_verified_empty
            FROM table_rows tr
            WHERE tr.table_id = ${tableId}::uuid
              AND tr.sort_key BETWEEN ${fromPosition} AND ${toPosition}
        )
        SELECT
            p.name AS project,
            t.display_name AS "tableName",
            (SELECT COUNT(*) FROM table_rows WHERE table_id = t.id)::int AS "totalRows",
            COUNT(target_rows.id)::int AS "rangeRows",
            COUNT(target_rows.id) FILTER (WHERE target_rows.is_verified_empty)::int AS "verifiedEmptyRows",
            COUNT(DISTINCT task.id)::int AS "rowsWithTasks",
            COUNT(DISTINCT formula.id)::int AS "rowsWithSharedFormulas",
            (SELECT COUNT(*) FROM table_rows WHERE table_id = t.id AND has_meaningful_data)::int AS "meaningfulRows"
        FROM tables t
        LEFT JOIN projects p ON p.id = t.project_id
        LEFT JOIN target_rows ON TRUE
        LEFT JOIN tasks task ON task.row_id = target_rows.id
        LEFT JOIN sheet_shared_formulas formula ON formula.anchor_row_id = target_rows.id
        WHERE t.id = ${tableId}::uuid
        GROUP BY p.name, t.id, t.display_name
    `;

    if (!result[0]) throw new Error(`Table ${tableId} was not found`);
    return result[0];
}

function validateAudit(result: AuditResult): number {
    const expectedRows = toPosition - fromPosition + 1;
    const rangeRows = Number(result.rangeRows);
    const verifiedEmptyRows = Number(result.verifiedEmptyRows);
    const rowsWithTasks = Number(result.rowsWithTasks);
    const rowsWithSharedFormulas = Number(result.rowsWithSharedFormulas);

    if (rangeRows !== expectedRows) {
        throw new Error(`Expected ${expectedRows} row shells in the range, found ${rangeRows}; no changes made`);
    }
    if (verifiedEmptyRows !== rangeRows) {
        throw new Error(`Only ${verifiedEmptyRows} of ${rangeRows} row shells are verified empty; no changes made`);
    }
    if (rowsWithTasks !== 0 || rowsWithSharedFormulas !== 0) {
        throw new Error(`The range has ${rowsWithTasks} task(s) and ${rowsWithSharedFormulas} shared formula(s); no changes made`);
    }
    return rangeRows;
}

async function applyRepair(): Promise<{ deleted: number; reindexed: number; finalRows: number }> {
    const repairRunId = randomUUID();

    return sql.begin(async (tx) => {
        await tx`LOCK TABLE table_rows IN SHARE ROW EXCLUSIVE MODE`;
        await tx`SELECT pg_advisory_xact_lock(hashtext('sheetconnect:table-row-positions'), hashtext(${tableId}))`;

        const before = await audit(tx);
        const rowsToDelete = validateAudit(before);

        await tx`
            CREATE TABLE IF NOT EXISTS _migration_data_backup (
                id bigserial PRIMARY KEY,
                backup_at timestamptz NOT NULL DEFAULT now(),
                operation text NOT NULL,
                reason text NOT NULL,
                source_schema text NOT NULL,
                source_table text NOT NULL,
                row_data jsonb NOT NULL
            )
        `;

        const reason = `repair_run_id=${repairRunId};table_id=${tableId};range=${fromPosition}-${toPosition}`;

        await tx`
            INSERT INTO _migration_data_backup
                (operation, reason, source_schema, source_table, row_data)
            SELECT
                'DELETE_VERIFIED_EMPTY_ROW_SHELL',
                ${reason},
                ${schemaName},
                'table_rows',
                to_jsonb(tr) || jsonb_build_object(
                    '_sheet_cells', COALESCE((
                        SELECT jsonb_agg(to_jsonb(sc) ORDER BY sc.column_id, sc.id)
                        FROM sheet_cells sc
                        WHERE sc.row_id = tr.id
                    ), '[]'::jsonb)
                )
            FROM table_rows tr
            WHERE tr.table_id = ${tableId}::uuid
              AND tr.sort_key BETWEEN ${fromPosition} AND ${toPosition}
        `;

        const deleted = await tx<{ id: string }[]>`
            DELETE FROM table_rows tr
            WHERE tr.table_id = ${tableId}::uuid
              AND tr.sort_key BETWEEN ${fromPosition} AND ${toPosition}
            RETURNING tr.id::text AS id
        `;
        if (deleted.length !== rowsToDelete) {
            throw new Error(`Expected to delete ${rowsToDelete} empty row shells, deleted ${deleted.length}; rolling back`);
        }

        const reindexed = await tx<{ id: string }[]>`
            WITH ranked AS (
                SELECT
                    tr.id,
                    tr.sort_key AS old_sort_key,
                    ROW_NUMBER() OVER (ORDER BY tr.sort_key, tr.created_at, tr.id)::bigint AS new_sort_key,
                    to_jsonb(tr) AS row_snapshot
                FROM table_rows tr
                WHERE tr.table_id = ${tableId}::uuid
            ),
            backed_up AS (
                INSERT INTO _migration_data_backup
                    (operation, reason, source_schema, source_table, row_data)
                SELECT
                    'COMPACT_ROW_SORT_KEY',
                    ${reason},
                    ${schemaName},
                    'table_rows',
                    ranked.row_snapshot || jsonb_build_object('_repair_new_sort_key', ranked.new_sort_key)
                FROM ranked
                WHERE ranked.old_sort_key <> ranked.new_sort_key
                RETURNING (row_data->>'id')::uuid AS row_id,
                          (row_data->>'_repair_new_sort_key')::bigint AS new_sort_key
            )
            UPDATE table_rows tr
            SET sort_key = backed_up.new_sort_key
            FROM backed_up
            WHERE tr.id = backed_up.row_id
            RETURNING tr.id::text AS id
        `;

        await tx`
            UPDATE tables
            SET data_version = data_version + 1,
                updated_at = now()
            WHERE id = ${tableId}::uuid
        `;

        const verification = await tx<{
            rows: number | string;
            positions: number | string;
            minPosition: number | string | null;
            maxPosition: number | string | null;
            meaningfulRows: number | string;
        }[]>`
            SELECT
                COUNT(*)::int AS rows,
                COUNT(DISTINCT sort_key)::int AS positions,
                MIN(sort_key) AS "minPosition",
                MAX(sort_key) AS "maxPosition",
                COUNT(*) FILTER (WHERE has_meaningful_data)::int AS "meaningfulRows"
            FROM table_rows
            WHERE table_id = ${tableId}::uuid
        `;
        const final = verification[0];
        const finalRows = Number(final?.rows ?? 0);
        if (
            finalRows !== Number(final?.positions ?? -1)
            || Number(final?.minPosition ?? 0) !== 1
            || Number(final?.maxPosition ?? 0) !== finalRows
        ) {
            throw new Error('Row positions are not contiguous and unique after compaction; rolling back');
        }

        return { deleted: deleted.length, reindexed: reindexed.length, finalRows };
    });
}

async function main(): Promise<void> {
    await sql`SET search_path TO ${sql(schemaName)}`;
    const result = await audit(sql);
    console.table([{
        project: result.project,
        tableName: result.tableName,
        totalRows: Number(result.totalRows),
        meaningfulRows: Number(result.meaningfulRows),
        range: `${fromPosition}-${toPosition}`,
        rangeRows: Number(result.rangeRows),
        verifiedEmptyRows: Number(result.verifiedEmptyRows),
        tasks: Number(result.rowsWithTasks),
        sharedFormulas: Number(result.rowsWithSharedFormulas),
    }]);
    validateAudit(result);

    if (!apply) {
        console.log('Dry run only. Re-run with --apply to back up, remove, and compact these verified-empty row shells.');
        return;
    }

    const repaired = await applyRepair();
    console.log(`Removed ${repaired.deleted} verified-empty row shell(s), reindexed ${repaired.reindexed} row(s), and retained ${repaired.finalRows} data row(s).`);
    console.log(`A backup was saved in ${schemaName}._migration_data_backup.`);
}

main()
    .catch((error) => {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    })
    .finally(async () => sql.end({ timeout: 5 }));
