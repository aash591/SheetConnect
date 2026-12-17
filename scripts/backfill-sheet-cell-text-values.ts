/**
 * Converts legacy sheet_cells.value_jsonb values into canonical text_value
 * storage before the legacy JSONB column is dropped.
 *
 * Dry run: npm run migrate:cell-text-values
 * Apply:   npm run migrate:cell-text-values -- --apply
 *
 * Run the apply command while writes are paused, deploy the text-value-only
 * application image, and then drop value_jsonb. The command is idempotent and
 * can be run again immediately before deployment.
 */

import * as dotenv from 'dotenv';
import postgres from 'postgres';
import { randomUUID } from 'node:crypto';
import { rebuildCellPayloadFromStorage, STRUCTURED_CELL_VALUE_TYPE } from '../src/lib/utils/sheet-cell-storage';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });

const apply = process.argv.slice(2).includes('--apply');
const dbHost = process.env.DB_HOST;
const dbPassword = process.env.DB_PASSWORD || process.env.SUPABASE_DB_PASSWORD;

if (!dbHost || !dbPassword) {
    throw new Error('DB_HOST and DB_PASSWORD (or SUPABASE_DB_PASSWORD) are required');
}

const connectionString = `postgresql://${process.env.DB_USER || 'postgres'}:${dbPassword}@${dbHost}:${process.env.DB_PORT || '5432'}/${process.env.DB_NAME || 'postgres'}?sslmode=${process.env.DB_SSL === 'true' ? 'require' : 'disable'}`;
const sql = postgres(connectionString, { max: 1, connect_timeout: 30 });
const projectEnvironment = (process.env.PROJECT_ENVIRONMENT || 'DEVELOPMENT').toUpperCase();
const schemaName = projectEnvironment === 'PRODUCTION'
    ? (process.env.DB_SCHEMA_NAME_PROD || 'public')
    : (process.env.DB_SCHEMA_NAME_DEV || 'public');

type AuditResult = {
    totalCells: number | string;
    legacyValues: number | string;
    rowsToChange: number | string;
    missingTextValues: number | string;
    structuredValues: number | string;
    explicitTypeConflicts: number | string;
};

const canonicalTextSql = sql`
    CASE jsonb_typeof(value_jsonb)
        WHEN 'string' THEN value_jsonb #>> '{}'
        WHEN 'null' THEN NULL
        ELSE value_jsonb::text
    END
`;

const canonicalTypeSql = sql`
    CASE jsonb_typeof(value_jsonb)
        WHEN 'string' THEN CASE WHEN value_type = 4 THEN 4 ELSE 1 END
        WHEN 'number' THEN 2
        WHEN 'boolean' THEN 3
        WHEN 'array' THEN -1
        WHEN 'object' THEN -1
        ELSE value_type
    END
`;

async function legacyColumnExists(db: postgres.Sql): Promise<boolean> {
    const rows = await db<{ exists: boolean }[]>`
        SELECT EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = ${schemaName}
              AND table_name = 'sheet_cells'
              AND column_name = 'value_jsonb'
        ) AS exists
    `;
    return rows[0]?.exists === true;
}

async function audit(db: postgres.Sql): Promise<AuditResult> {
    const rows = await db<AuditResult[]>`
        SELECT
            COUNT(*)::int AS "totalCells",
            COUNT(*) FILTER (WHERE value_jsonb IS NOT NULL)::int AS "legacyValues",
            COUNT(*) FILTER (
                WHERE value_jsonb IS NOT NULL
                  AND (
                    text_value IS DISTINCT FROM (${canonicalTextSql})
                    OR value_type IS DISTINCT FROM (${canonicalTypeSql})
                  )
            )::int AS "rowsToChange",
            COUNT(*) FILTER (
                WHERE value_jsonb IS NOT NULL
                  AND jsonb_typeof(value_jsonb) <> 'null'
                  AND text_value IS NULL
            )::int AS "missingTextValues",
            COUNT(*) FILTER (WHERE jsonb_typeof(value_jsonb) IN ('array', 'object'))::int AS "structuredValues",
            COUNT(*) FILTER (
                WHERE value_type IS NOT NULL
                  AND (
                    (jsonb_typeof(value_jsonb) = 'string' AND value_type NOT IN (1, 4))
                    OR (jsonb_typeof(value_jsonb) = 'number' AND value_type <> 2)
                    OR (jsonb_typeof(value_jsonb) = 'boolean' AND value_type <> 3)
                  )
            )::int AS "explicitTypeConflicts"
        FROM sheet_cells
    `;
    return rows[0];
}

function printAudit(result: AuditResult): void {
    console.table([{
        schema: schemaName,
        totalCells: Number(result.totalCells),
        legacyValues: Number(result.legacyValues),
        rowsToChange: Number(result.rowsToChange),
        missingTextValues: Number(result.missingTextValues),
        structuredValues: Number(result.structuredValues),
        explicitTypeConflicts: Number(result.explicitTypeConflicts),
    }]);
}

async function countRoundTripMismatches(db: postgres.Sql): Promise<number> {
    const cells = await db<{
        legacyValue: unknown;
        textValue: string | null;
        valueType: number | null;
        richTextJsonb: unknown;
        formula: string | null;
        formulaSi: string | null;
        formulaRefJsonb: unknown;
        formulaXfJsonb: unknown;
    }[]>`
        SELECT
            value_jsonb AS "legacyValue",
            text_value AS "textValue",
            value_type AS "valueType",
            rich_text_jsonb AS "richTextJsonb",
            formula,
            formula_si AS "formulaSi",
            formula_ref_jsonb AS "formulaRefJsonb",
            formula_xf_jsonb AS "formulaXfJsonb"
        FROM sheet_cells
        WHERE value_jsonb IS NOT NULL
          AND jsonb_typeof(value_jsonb) <> 'null'
    `;

    let mismatches = 0;
    for (const cell of cells) {
        const rebuilt = rebuildCellPayloadFromStorage({
            textValue: cell.textValue,
            valueType: cell.valueType,
            richTextJsonb: cell.richTextJsonb,
            formula: cell.formula,
            formulaSi: cell.formulaSi,
            formulaRefJsonb: cell.formulaRefJsonb,
            formulaXfJsonb: cell.formulaXfJsonb,
        });
        let rebuiltValue: unknown = rebuilt;
        if (rebuilt && typeof rebuilt === 'object' && !Array.isArray(rebuilt)) {
            const record = rebuilt as Record<string, unknown>;
            if ('v' in record) {
                rebuiltValue = record.v;
            } else if (cell.valueType !== STRUCTURED_CELL_VALUE_TYPE) {
                rebuiltValue = null;
            }
        }
        if (JSON.stringify(rebuiltValue) !== JSON.stringify(cell.legacyValue)) {
            mismatches += 1;
        }
    }
    return mismatches;
}

async function applyBackfill(): Promise<number> {
    const migrationRunId = randomUUID();

    return sql.begin(async (tx) => {
        await tx`LOCK TABLE sheet_cells IN SHARE ROW EXCLUSIVE MODE`;
        const before = await audit(tx);
        if (Number(before.explicitTypeConflicts) > 0) {
            throw new Error(`${before.explicitTypeConflicts} cell(s) have conflicting explicit value types; no changes made`);
        }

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

        const reason = `migration_run_id=${migrationRunId};canonical_value_column=text_value`;
        const changed = await tx<{ id: string }[]>`
            WITH candidates AS (
                SELECT
                    sc.id,
                    (${canonicalTextSql}) AS canonical_text,
                    (${canonicalTypeSql}) AS canonical_type,
                    to_jsonb(sc) AS row_snapshot
                FROM sheet_cells sc
                WHERE sc.value_jsonb IS NOT NULL
                  AND (
                    sc.text_value IS DISTINCT FROM (${canonicalTextSql})
                    OR sc.value_type IS DISTINCT FROM (${canonicalTypeSql})
                  )
            ),
            backed_up AS (
                INSERT INTO _migration_data_backup
                    (operation, reason, source_schema, source_table, row_data)
                SELECT
                    'CANONICALIZE_SHEET_CELL_TEXT_VALUE',
                    ${reason},
                    ${schemaName},
                    'sheet_cells',
                    candidates.row_snapshot
                FROM candidates
                RETURNING (row_data->>'id')::uuid AS cell_id,
                          row_data->>'value_jsonb' AS legacy_value
            )
            UPDATE sheet_cells sc
            SET
                text_value = candidates.canonical_text,
                value_type = candidates.canonical_type,
                updated_at = sc.updated_at
            FROM candidates
            JOIN backed_up ON backed_up.cell_id = candidates.id
            WHERE sc.id = candidates.id
            RETURNING sc.id::text AS id
        `;

        const after = await audit(tx);
        if (Number(after.rowsToChange) !== 0 || Number(after.explicitTypeConflicts) !== 0) {
            throw new Error('Canonical text-value verification failed; rolling back');
        }
        const roundTripMismatches = await countRoundTripMismatches(tx);
        if (roundTripMismatches !== 0) {
            throw new Error(`${roundTripMismatches} cell value(s) failed application round-trip verification; rolling back`);
        }
        return changed.length;
    });
}

async function main(): Promise<void> {
    await sql`SET search_path TO ${sql(schemaName)}`;
    if (!(await legacyColumnExists(sql))) {
        console.log(`${schemaName}.sheet_cells.value_jsonb is already absent; no backfill is needed.`);
        return;
    }

    const before = await audit(sql);
    printAudit(before);
    if (Number(before.explicitTypeConflicts) > 0) {
        throw new Error('Resolve explicit cell value-type conflicts before backfilling');
    }

    if (!apply) {
        console.log('Dry run only. Re-run with --apply while sheet writes are paused.');
        return;
    }

    const changed = await applyBackfill();
    console.log(`Canonicalized ${changed} sheet cell(s). Backup saved in ${schemaName}._migration_data_backup.`);
    console.log('Deploy the text-value-only image before dropping sheet_cells.value_jsonb.');
}

main()
    .catch((error) => {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    })
    .finally(async () => sql.end({ timeout: 5 }));
