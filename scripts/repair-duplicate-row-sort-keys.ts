/**
 * Finds table rows that share the same visual position and, with --apply,
 * appends the colliding rows after the table's current maximum position.
 *
 * Dry run (default): npm run repair:row-positions
 * Apply:             npm run repair:row-positions -- --apply
 * One table:         npm run repair:row-positions -- --table-id=<uuid> --apply
 */

import * as dotenv from 'dotenv';
import postgres from 'postgres';
import { randomUUID } from 'node:crypto';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const tableIdArg = args.find((arg) => arg.startsWith('--table-id='));
const tableId = tableIdArg?.slice('--table-id='.length).trim() || null;

if (tableId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tableId)) {
    throw new Error('Invalid --table-id UUID');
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

type AffectedTable = {
    tableId: string;
    project: string | null;
    tableName: string;
    rowRecords: number;
    visiblePositions: number;
    hiddenRows: number;
};

async function getAffectedTables(): Promise<AffectedTable[]> {
    const rows = await sql<{
        tableId: string;
        project: string | null;
        tableName: string;
        rowRecords: number | string;
        visiblePositions: number | string;
        hiddenRows: number | string;
    }[]>`
        SELECT
            t.id::text AS "tableId",
            p.name AS project,
            t.display_name AS "tableName",
            COUNT(*)::int AS "rowRecords",
            COUNT(DISTINCT tr.sort_key)::int AS "visiblePositions",
            (COUNT(*) - COUNT(DISTINCT tr.sort_key))::int AS "hiddenRows"
        FROM table_rows tr
        JOIN tables t ON t.id = tr.table_id
        LEFT JOIN projects p ON p.id = t.project_id
        WHERE (${tableId}::uuid IS NULL OR t.id = ${tableId}::uuid)
        GROUP BY t.id, p.name, t.display_name
        HAVING COUNT(*) > COUNT(DISTINCT tr.sort_key)
        ORDER BY "hiddenRows" DESC, p.name, t.display_name
    `;

    return rows.map((row) => ({
        ...row,
        rowRecords: Number(row.rowRecords),
        visiblePositions: Number(row.visiblePositions),
        hiddenRows: Number(row.hiddenRows),
    }));
}

async function applyRepair(): Promise<number> {
    const repairRunId = randomUUID();

    return sql.begin(async (tx) => {
        // This table lock prevents a submission from being inserted by an older
        // application version while positions are being repaired.
        await tx`LOCK TABLE table_rows IN SHARE ROW EXCLUSIVE MODE`;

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

        const result = await tx<{ repairedCount: number | string }[]>`
            WITH ranked AS (
                SELECT
                    tr.*,
                    ROW_NUMBER() OVER (
                        PARTITION BY tr.table_id, tr.sort_key
                        ORDER BY tr.created_at, tr.id
                    ) AS duplicate_rank
                FROM table_rows tr
                WHERE (${tableId}::uuid IS NULL OR tr.table_id = ${tableId}::uuid)
            ),
            table_max AS (
                SELECT table_id, MAX(sort_key) AS max_sort_key
                FROM table_rows
                WHERE (${tableId}::uuid IS NULL OR table_id = ${tableId}::uuid)
                GROUP BY table_id
            ),
            reassigned AS (
                SELECT
                    ranked.id,
                    ranked.table_id,
                    ranked.sort_key AS old_sort_key,
                    table_max.max_sort_key + ROW_NUMBER() OVER (
                        PARTITION BY ranked.table_id
                        ORDER BY ranked.sort_key, ranked.created_at, ranked.id
                    ) AS new_sort_key,
                    to_jsonb(ranked) - 'duplicate_rank' AS row_snapshot
                FROM ranked
                JOIN table_max USING (table_id)
                WHERE ranked.duplicate_rank > 1
            ),
            backed_up AS (
                INSERT INTO _migration_data_backup
                    (operation, reason, source_schema, source_table, row_data)
                SELECT
                    'REINDEX_DUPLICATE_SORT_KEY',
                    ${`repair_run_id=${repairRunId}`},
                    ${schemaName},
                    'table_rows',
                    reassigned.row_snapshot || jsonb_build_object(
                        '_repair_new_sort_key', reassigned.new_sort_key
                    )
                FROM reassigned
                RETURNING (row_data->>'id')::uuid AS row_id,
                          (row_data->>'_repair_new_sort_key')::bigint AS new_sort_key
            ),
            updated AS (
                UPDATE table_rows tr
                -- Row placement is structural metadata. Preserve the business
                -- updated_at timestamp so repaired rows do not look edited.
                SET sort_key = backed_up.new_sort_key
                FROM backed_up
                WHERE tr.id = backed_up.row_id
                RETURNING tr.table_id
            ),
            touched AS (
                UPDATE tables t
                SET data_version = t.data_version + 1,
                    updated_at = now()
                WHERE t.id IN (SELECT DISTINCT table_id FROM updated)
                RETURNING t.id
            )
            SELECT COUNT(*)::int AS "repairedCount" FROM updated
        `;

        const remaining = await tx<{ count: number | string }[]>`
            SELECT COUNT(*)::int AS count
            FROM (
                SELECT table_id, sort_key
                FROM table_rows
                WHERE (${tableId}::uuid IS NULL OR table_id = ${tableId}::uuid)
                GROUP BY table_id, sort_key
                HAVING COUNT(*) > 1
            ) duplicate_positions
        `;

        if (Number(remaining[0]?.count ?? 0) !== 0) {
            throw new Error('Duplicate row positions remain; rolling back the repair');
        }

        return Number(result[0]?.repairedCount ?? 0);
    });
}

async function main(): Promise<void> {
    await sql`SET search_path TO ${sql(schemaName)}`;
    const affected = await getAffectedTables();

    if (affected.length === 0) {
        console.log('No duplicate row positions found.');
        return;
    }

    console.table(affected);
    const hiddenTotal = affected.reduce((sum, row) => sum + row.hiddenRows, 0);

    if (!apply) {
        console.log(`Dry run only: ${hiddenTotal} hidden row(s) would be repaired.`);
        console.log('Re-run with --apply to update row positions.');
        return;
    }

    const repairedCount = await applyRepair();
    console.log(`Repaired ${repairedCount} row position(s). A backup was saved in ${schemaName}._migration_data_backup.`);
}

main()
    .catch((error) => {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await sql.end({ timeout: 5 });
    });
