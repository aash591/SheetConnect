/**
 * Run Drizzle Migrations (Generic)
 * This script runs all pending migrations on the database
 * Handles existing tables gracefully - only creates new tables
 * Also applies triggers and constraints from schema files
 * 
 * Configuration:
 * - DATABASE_URL: PostgreSQL connection string (required)
 * - DRIZZLE_MIGRATIONS_FOLDER: Path to migrations folder (default: ./drizzle/migrations)
 * - DRIZZLE_SCHEMA_FOLDER: Path to schema folder for triggers/constraints (default: ./src/lib/drizzle/schema)
 * - DRIZZLE_SCHEMA_FILES: Comma-separated list of schema files to check (optional, auto-detects if not set)
 * - DRIZZLE_VERIFY_CONSTRAINTS: Set to 'false' to disable constraint verification (default: enabled)
 * - DRIZZLE_DROP_LEGACY_COLUMNS: Set to 'false' to keep DB-only columns (default: enabled)
 * - DRIZZLE_SAFETY_BACKUPS: Set to 'false' to disable pre-change row backups (default: enabled)
 * 
 * Usage: 
 * - npx tsx scripts/run-migrations.ts (runs migrations and applies constraints)
 * - npx tsx scripts/run-migrations.ts --add-to-migration (adds constraints to latest migration file before running)
 */

import * as dotenv from 'dotenv';
import postgres from 'postgres';
import * as path from 'path';
import * as fs from 'fs';
import * as readline from 'readline';

// Load environment variables
dotenv.config({ path: '.env.local' });
dotenv.config();

// Parse command-line arguments early for environment and mode flags
const args = process.argv.slice(2);
const addToMigrationOnly = args.includes('--add-to-migration') && args.length === 1;
const addToMigration = args.includes('--add-to-migration');

function getArgValue(name: string): string | null {
  const prefix = `--${name}=`;
  const match = args.find(arg => arg.startsWith(prefix));
  if (!match) return null;
  const value = match.slice(prefix.length).trim();
  return value || null;
}

// Get database schema name based on environment
// Uses DB_SCHEMA_NAME_PROD for production, DB_SCHEMA_NAME_DEV for dev
// Falls back to generic defaults
const envFromArg = getArgValue('env');
const projectEnvironment = (envFromArg || process.env.PROJECT_ENVIRONMENT || 'DEV').toUpperCase();
const isProduction = projectEnvironment === 'PRODUCTION';
const dbSchema = isProduction
  ? (process.env.DB_SCHEMA_NAME_PROD || 'public')
  : (process.env.DB_SCHEMA_NAME_DEV || 'public');

// Log schema selection
console.log(`\n📋 Database schema configuration`);
console.log(`   Environment: ${projectEnvironment}`);
console.log(`   Active schema: ${dbSchema}`);
console.log(`   DB_SCHEMA_NAME_PROD: ${process.env.DB_SCHEMA_NAME_PROD || '(not set, default used)'}`);
console.log(`   DB_SCHEMA_NAME_DEV: ${process.env.DB_SCHEMA_NAME_DEV || '(not set, default used)'}\n`);

// Get database connection string
// Priority: DATABASE_URL > DRIZZLE_DATABASE_URL > drizzle.config.ts logic
let connectionString: string | undefined = process.env.DATABASE_URL || process.env.DRIZZLE_DATABASE_URL;

// If not set, try to replicate drizzle.config.ts logic
if (!connectionString) {
  try {
    const configPath = path.join(process.cwd(), 'drizzle.config.ts');
    if (fs.existsSync(configPath)) {
      const configContent = fs.readFileSync(configPath, 'utf-8');

      // Try to extract direct connection string from config
      const urlMatch = configContent.match(/url:\s*(['"`])([^'"`]+)\1/);
      if (urlMatch && urlMatch[2] && !urlMatch[2].includes('process.env') && !urlMatch[2].includes('connectionString')) {
        connectionString = urlMatch[2];
      }
    }
  } catch (error) {
    // Ignore errors reading config
  }
}

// Fallback: Construct connection string from individual env variables if not set
if (!connectionString) {
  const host = process.env.DB_HOST || 'localhost';
  const port = process.env.DB_PORT || '5432';
  const user = process.env.DB_USER || 'postgres';
  const password = process.env.DB_PASSWORD || process.env.SUPABASE_DB_PASSWORD || '';
  const dbName = process.env.DB_NAME || 'postgres';
  const sslMode = process.env.DB_SSL === 'true' ? 'require' : 'disable';

  if (process.env.DB_HOST) {
    connectionString = `postgresql://${user}:${password}@${host}:${port}/${dbName}?sslmode=${sslMode}`;
  }
}

if (!connectionString && !addToMigrationOnly) {
  throw new Error(
    'DATABASE_URL or DRIZZLE_DATABASE_URL environment variable is required.\n' +
    'Alternatively, ensure drizzle.config.ts connection logic can be resolved with env vars.'
  );
}

// Get migrations folder path
const migrationsFolder = process.env.DRIZZLE_MIGRATIONS_FOLDER
  ? path.resolve(process.cwd(), process.env.DRIZZLE_MIGRATIONS_FOLDER)
  : path.join(process.cwd(), 'drizzle', 'migrations');

// Get schema folder for triggers/constraints (optional)
const schemaFolder = process.env.DRIZZLE_SCHEMA_FOLDER
  ? path.resolve(process.cwd(), process.env.DRIZZLE_SCHEMA_FOLDER)
  : path.join(process.cwd(), 'src', 'lib', 'drizzle', 'schema');

// Get specific schema files to check (optional)
const schemaFilesEnv = process.env.DRIZZLE_SCHEMA_FILES;
const specificSchemaFiles = schemaFilesEnv
  ? schemaFilesEnv.split(',').map(f => f.trim())
  : null;

// Controls whether columns that are no longer present in migration-defined schema
// should be removed from existing tables.
const dropLegacyColumns = process.env.DRIZZLE_DROP_LEGACY_COLUMNS === 'true';
const safetyBackupsEnabled = process.env.DRIZZLE_SAFETY_BACKUPS !== 'false';
const migrationBackupTableName = '_migration_data_backup';
let migrationBackupTableReady = false;

type MigrationRunStats = {
  filesProcessed: number;
  newTablesCreated: number;
  addedColumns: number;
  droppedLegacyColumns: number;
  droppedLegacyTables: number;
  backedUpRows: number;
  backupOperations: number;
};

let currentRunStats: MigrationRunStats | null = null;

function quoteIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function escapeSqlLiteral(value: string): string {
  return value.replace(/'/g, "''");
}

function isAffirmativeAnswer(answer: string): boolean {
  const normalized = answer.trim().toLowerCase();
  return normalized === 'y' || normalized === 'yes';
}

function shouldTakeBackupBeforeDrop(answer: string): boolean {
  const normalized = answer.trim().toLowerCase();
  if (!normalized) return true;
  return normalized === 'y' || normalized === 'yes';
}

function getProtectedLegacyReconciliationTables(): Set<string> {
  return new Set<string>([
    migrationBackupTableName,
    '__drizzle_migrations',
    'drizzle_migrations',
    '_prisma_migrations',
  ]);
}

async function ensureMigrationBackupTable(sql: postgres.Sql, schemaName?: string): Promise<void> {
  if (!safetyBackupsEnabled || migrationBackupTableReady) {
    return;
  }

  const schema = schemaName || dbSchema;
  const schemaIdent = quoteIdent(schema);
  const backupTableIdent = quoteIdent(migrationBackupTableName);

  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS ${schemaIdent}.${backupTableIdent} (
      id bigserial PRIMARY KEY,
      backup_at timestamptz NOT NULL DEFAULT now(),
      operation text NOT NULL,
      reason text NOT NULL,
      source_schema text NOT NULL,
      source_table text NOT NULL,
      row_data jsonb NOT NULL
    )
  `);

  migrationBackupTableReady = true;
}

async function backupRowsBeforeChange(
  sql: postgres.Sql,
  schemaName: string,
  tableName: string,
  whereClause: string,
  operation: string,
  reason: string,
): Promise<number> {
  if (!safetyBackupsEnabled) {
    return 0;
  }

  await ensureMigrationBackupTable(sql, schemaName);

  const schemaIdent = quoteIdent(schemaName);
  const tableIdent = quoteIdent(tableName);
  const backupTableIdent = quoteIdent(migrationBackupTableName);
  const operationLiteral = escapeSqlLiteral(operation);
  const reasonLiteral = escapeSqlLiteral(reason);
  const schemaLiteral = escapeSqlLiteral(schemaName);
  const tableLiteral = escapeSqlLiteral(tableName);

  const countRows = await sql.unsafe(`
    SELECT COUNT(*)::int AS count
    FROM ${schemaIdent}.${tableIdent} t
    WHERE ${whereClause}
  `);

  const rowCount = Number(countRows?.[0]?.count ?? 0);
  if (rowCount <= 0) {
    return 0;
  }

  await sql.unsafe(`
    INSERT INTO ${schemaIdent}.${backupTableIdent}
      (operation, reason, source_schema, source_table, row_data)
    SELECT
      '${operationLiteral}',
      '${reasonLiteral}',
      '${schemaLiteral}',
      '${tableLiteral}',
      to_jsonb(t)
    FROM ${schemaIdent}.${tableIdent} t
    WHERE ${whereClause}
  `);

  if (currentRunStats) {
    currentRunStats.backedUpRows += rowCount;
    currentRunStats.backupOperations += 1;
  }

  console.log(`      Backed up ${rowCount} row(s) to ${schemaName}.${migrationBackupTableName}`);
  return rowCount;
}

/**
 * Extract table names from CREATE TABLE statements
 * Handles both schema-qualified (schema.table) and unqualified table names
 */
function extractTableNames(sql: string): string[] {
  const tableNames: string[] = [];
  // Match: CREATE TABLE [schema.]table or CREATE TABLE "schema"."table"
  // Captures the table name (last identifier)
  const createTableRegex = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:["']?[a-zA-Z_][a-zA-Z0-9_]*["']?\.)?["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?/gi;
  let match;

  while ((match = createTableRegex.exec(sql)) !== null) {
    tableNames.push(match[1]); // match[1] is the table name (last identifier)
  }

  return tableNames;
}

/**
 * Check if a table exists in the configured schema only
 */
async function tableExists(sql: postgres.Sql, tableName: string): Promise<boolean> {
  try {
    const result = await sql`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = ${dbSchema} 
        AND table_name = ${tableName}
        AND table_type = 'BASE TABLE'
      );
    `;
    return result[0]?.exists === true;
  } catch (error) {
    console.error(`Error checking if table ${tableName} exists:`, error);
    return false;
  }
}

/**
 * Modify SQL to add IF NOT EXISTS to CREATE TABLE statements
 */
function addIfNotExists(sql: string): string {
  // Add IF NOT EXISTS to CREATE TABLE statements
  let modified = sql.replace(
    /CREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS)(["']?[a-zA-Z_][a-zA-Z0-9_]*["']?)/gi,
    'CREATE TABLE IF NOT EXISTS $1'
  );

  // Add IF NOT EXISTS to CREATE INDEX statements, but avoiding duplication
  modified = modified.replace(
    /CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?!IF\s+NOT\s+EXISTS)(["']?[a-zA-Z_][a-zA-Z0-9_]*["']?)/gi,
    (match, name) => {
      if (match.includes('IF NOT EXISTS')) return match;
      const isUnique = match.toUpperCase().includes('UNIQUE');
      return `CREATE ${isUnique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS ${name}`;
    }
  );

  return modified;
}

/**
 * Extract ALTER TABLE statements from SQL
 */
function extractAlterStatements(sql: string): string[] {
  const alterStatements: string[] = [];
  // Match ALTER TABLE statements (including multi-line)
  const alterRegex = /ALTER\s+TABLE\s+[^;]+;/gi;
  let match;

  while ((match = alterRegex.exec(sql)) !== null) {
    alterStatements.push(match[0].trim());
  }

  return alterStatements;
}

/**
 * Extract DROP/ADD CONSTRAINT statements
 */
function extractConstraintStatements(sql: string): string[] {
  const statements: string[] = [];
  // Match CREATE UNIQUE INDEX, CREATE INDEX, DROP INDEX, etc.
  const constraintRegex = /(?:CREATE\s+(?:UNIQUE\s+)?INDEX|DROP\s+(?:INDEX|CONSTRAINT)|ALTER\s+TABLE.*(?:ADD|DROP)\s+CONSTRAINT)[^;]+;/gi;
  let match;

  while ((match = constraintRegex.exec(sql)) !== null) {
    statements.push(match[0].trim());
  }

  return statements;
}

/**
 * Check if a column exists in a table
 */
async function columnExists(sql: postgres.Sql, tableName: string, columnName: string, schemaName?: string): Promise<boolean> {
  const schema = schemaName || dbSchema;
  try {
    const result = await sql`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = ${schema} 
        AND table_name = ${tableName}
        AND column_name = ${columnName}
      );
    `;
    return result[0]?.exists === true;
  } catch (error) {
    console.error(`Error checking if column ${schema}.${tableName}.${columnName} exists:`, error);
    return false;
  }
}

/**
 * Extract column definitions from CREATE TABLE statement
 */
function extractColumnsFromCreateTable(createTableSql: string): Array<{ name: string; definition: string }> {
  const columns: Array<{ name: string; definition: string }> = [];

  // Extract the column definitions part (between parentheses)
  const columnSectionMatch = createTableSql.match(/\(([\s\S]*)\)/);
  if (!columnSectionMatch) {
    return columns;
  }

  const columnSection = columnSectionMatch[1];

  // Parse columns by splitting on commas, but handle commas inside parentheses
  // We'll use a state machine approach
  let currentColumn = '';
  let parenDepth = 0;
  let inQuotes = false;

  for (let i = 0; i < columnSection.length; i++) {
    const char = columnSection[i];
    const prevChar = i > 0 ? columnSection[i - 1] : '';

    // Handle quotes
    if ((char === '"' || char === "'") && prevChar !== '\\') {
      inQuotes = !inQuotes;
      currentColumn += char;
      continue;
    }

    // Track parentheses depth (only when not in quotes)
    if (!inQuotes) {
      if (char === '(') parenDepth++;
      if (char === ')') parenDepth--;
    }

    currentColumn += char;

    // If we hit a comma at depth 0 and not in quotes, it's a column separator
    if (char === ',' && parenDepth === 0 && !inQuotes) {
      const columnDef = currentColumn.trim().replace(/,$/, '').trim();
      if (columnDef && !columnDef.match(/^(CONSTRAINT|PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY)/i)) {
        // Extract column name and definition
        const colMatch = columnDef.match(/^["']([a-zA-Z_][a-zA-Z0-9_]*)["']\s+(.+)$/);
        if (colMatch) {
          columns.push({ name: colMatch[1], definition: colMatch[2].trim() });
        }
      }
      currentColumn = '';
    }
  }

  // Handle the last column (no trailing comma)
  if (currentColumn.trim()) {
    const columnDef = currentColumn.trim();
    if (columnDef && !columnDef.match(/^(CONSTRAINT|PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY)/i)) {
      const colMatch = columnDef.match(/^["']([a-zA-Z_][a-zA-Z0-9_]*)["']\s+(.+)$/);
      if (colMatch) {
        columns.push({ name: colMatch[1], definition: colMatch[2].trim() });
      }
    }
  }

  return columns;
}

function extractExpectedColumnType(columnDefinition: string): string | null {
  const trimmedDefinition = columnDefinition.trim().replace(/\s+/g, ' ');
  if (!trimmedDefinition) {
    return null;
  }

  const lowerDefinition = trimmedDefinition.toLowerCase();
  const constraintMarkers = [
    ' not null',
    ' default ',
    ' primary key',
    ' unique',
    ' references ',
    ' check ',
    ' constraint ',
    ' generated ',
    ' collate ',
    ' null',
  ];

  let typeEndIndex = trimmedDefinition.length;

  for (const marker of constraintMarkers) {
    const markerIndex = lowerDefinition.indexOf(marker);
    if (markerIndex !== -1 && markerIndex < typeEndIndex) {
      typeEndIndex = markerIndex;
    }
  }

  return trimmedDefinition.slice(0, typeEndIndex).trim();
}

function snakeToCamel(value: string): string {
  return value.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function buildTableRowsJsonCandidateKeys(columnName: string): string[] {
  const camelCaseName = snakeToCamel(columnName);
  return Array.from(new Set([
    `_${camelCaseName}`,
    camelCaseName,
    `_${columnName}`,
    columnName,
  ]));
}

function buildArrayProjectionExpression(jsonColumnName: string, jsonKey: string, elementCast: string): string {
  const jsonColumnIdent = quoteIdent(jsonColumnName);
  const jsonKeyLiteral = escapeSqlLiteral(jsonKey);
  const arrayType = `${elementCast}[]`;

  if (elementCast === 'uuid') {
    return `
      CASE
        WHEN jsonb_typeof(${jsonColumnIdent} -> '${jsonKeyLiteral}') = 'array' THEN
          ARRAY(
            SELECT value::uuid
            FROM jsonb_array_elements_text(${jsonColumnIdent} -> '${jsonKeyLiteral}') AS value
            WHERE value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          )::${arrayType}
        ELSE NULL
      END
    `.trim();
  }

  if (elementCast === 'text' || elementCast === 'varchar') {
    return `
      CASE
        WHEN jsonb_typeof(${jsonColumnIdent} -> '${jsonKeyLiteral}') = 'array' THEN
          ARRAY(
            SELECT value
            FROM jsonb_array_elements_text(${jsonColumnIdent} -> '${jsonKeyLiteral}') AS value
            WHERE value <> ''
          )::text[]
        ELSE NULL
      END
    `.trim();
  }

  return `
    CASE
      WHEN jsonb_typeof(${jsonColumnIdent} -> '${jsonKeyLiteral}') = 'array' THEN
        ARRAY(
          SELECT value::${elementCast}
          FROM jsonb_array_elements_text(${jsonColumnIdent} -> '${jsonKeyLiteral}') AS value
        )::${arrayType}
      ELSE NULL
    END
  `.trim();
}

function buildScalarProjectionExpression(
  jsonColumnName: string,
  jsonKey: string,
  dataType: string,
  udtName: string,
): string | null {
  const jsonColumnIdent = quoteIdent(jsonColumnName);
  const jsonKeyLiteral = escapeSqlLiteral(jsonKey);

  if (dataType === 'ARRAY') {
    const elementCastMap: Record<string, string> = {
      _uuid: 'uuid',
      _text: 'text',
      _varchar: 'varchar',
      _int4: 'integer',
      _int8: 'bigint',
      _numeric: 'numeric',
      _bool: 'boolean',
    };
    const elementCast = elementCastMap[udtName];
    return elementCast ? buildArrayProjectionExpression(jsonColumnName, jsonKey, elementCast) : null;
  }

  if (dataType === 'jsonb') {
    return `${jsonColumnIdent} -> '${jsonKeyLiteral}'`;
  }

  const textValueExpr = `${jsonColumnIdent} ->> '${jsonKeyLiteral}'`;

  if (dataType === 'boolean') {
    return `
      CASE
        WHEN lower(${textValueExpr}) IN ('true', 'false') THEN (${textValueExpr})::boolean
        ELSE NULL
      END
    `.trim();
  }

  if (dataType === 'uuid') {
    return `
      CASE
        WHEN ${textValueExpr} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          THEN (${textValueExpr})::uuid
        ELSE NULL
      END
    `.trim();
  }

  if (dataType === 'integer' || udtName === 'int4') {
    return `
      CASE
        WHEN ${textValueExpr} ~ '^-?[0-9]+$' THEN (${textValueExpr})::integer
        ELSE NULL
      END
    `.trim();
  }

  if (dataType === 'bigint' || udtName === 'int8') {
    return `
      CASE
        WHEN ${textValueExpr} ~ '^-?[0-9]+$' THEN (${textValueExpr})::bigint
        ELSE NULL
      END
    `.trim();
  }

  if (dataType === 'numeric') {
    return `
      CASE
        WHEN ${textValueExpr} ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (${textValueExpr})::numeric
        ELSE NULL
      END
    `.trim();
  }

  if (dataType === 'timestamp with time zone' || udtName === 'timestamptz') {
    return `NULLIF(${textValueExpr}, '')::timestamp with time zone`;
  }

  if (dataType === 'timestamp without time zone' || udtName === 'timestamp') {
    return `NULLIF(${textValueExpr}, '')::timestamp without time zone`;
  }

  if (dataType === 'character varying' || dataType === 'text' || udtName === 'varchar' || udtName === 'text') {
    return `NULLIF(${textValueExpr}, '')`;
  }

  return null;
}

async function backfillTableRowsDerivedColumns(
  sql: postgres.Sql,
  schemaName?: string,
): Promise<void> {
  const schema = schemaName || dbSchema;
  const tableName = 'table_rows';
  const jsonColumnName = 'data';
  const nonDerivedColumns = new Set<string>([
    'id',
    'table_id',
    'data',
    'row_index',
    'created_by',
    'assigned_to',
    'status',
    'created_at',
    'updated_at',
  ]);

  if (!(await tableExists(sql, tableName))) {
    return;
  }

  if (!(await columnExists(sql, tableName, jsonColumnName, schema))) {
    return;
  }

  const columns = await sql`
    SELECT column_name, data_type, udt_name, is_nullable
    FROM information_schema.columns
    WHERE table_schema = ${schema}
    AND table_name = ${tableName}
    ORDER BY ordinal_position;
  `;

  for (const column of columns) {
    const columnName = String(column.column_name || '');
    const dataType = String(column.data_type || '');
    const udtName = String(column.udt_name || '');
    const isNullable = String(column.is_nullable || '') === 'YES';

    if (!columnName || nonDerivedColumns.has(columnName)) {
      continue;
    }

    const targetCondition = dataType === 'ARRAY'
      ? `${quoteIdent(columnName)} IS NULL OR cardinality(${quoteIdent(columnName)}) = 0`
      : dataType === 'boolean'
        ? `${quoteIdent(columnName)} = false`
        : isNullable
          ? `${quoteIdent(columnName)} IS NULL`
          : `${quoteIdent(columnName)} IS NULL`;

    let totalUpdated = 0;
    for (const jsonKey of buildTableRowsJsonCandidateKeys(columnName)) {
      const projectionExpression = buildScalarProjectionExpression(jsonColumnName, jsonKey, dataType, udtName);
      if (!projectionExpression) {
        continue;
      }

      try {
        const result = await sql.unsafe(`
          UPDATE ${quoteIdent(schema)}.${quoteIdent(tableName)}
          SET ${quoteIdent(columnName)} = ${projectionExpression}
          WHERE (${targetCondition})
            AND ${quoteIdent(jsonColumnName)} ? '${escapeSqlLiteral(jsonKey)}'
            AND (${projectionExpression}) IS NOT NULL
        `);

        totalUpdated += Number((result as any)?.count ?? 0);
      } catch (error: any) {
        console.warn(
          `   Skipped JSON projection backfill for ${schema}.${tableName}.${columnName} from key '${jsonKey}': ${error?.message || error}`,
        );
      }
    }

    if (columnName === 'has_meaningful_data') {
      try {
        const meaningfulDataExpression = `
          EXISTS (
            SELECT 1
            FROM jsonb_each(${quoteIdent(jsonColumnName)}) AS entry(key, value)
            WHERE entry.key NOT LIKE '\\_%' ESCAPE '\\'
              AND (
                CASE
                  WHEN jsonb_typeof(entry.value) = 'object' THEN
                    COALESCE(
                      NULLIF(BTRIM(entry.value -> 'a' ->> 'v'), ''),
                      NULLIF(BTRIM(entry.value ->> 'v'), '')
                    ) IS NOT NULL
                  WHEN jsonb_typeof(entry.value) = 'string' THEN NULLIF(BTRIM(entry.value #>> '{}'), '') IS NOT NULL
                  WHEN jsonb_typeof(entry.value) = 'null' THEN FALSE
                  ELSE TRUE
                END
              )
          )
        `.trim();

        const result = await sql.unsafe(`
          UPDATE ${quoteIdent(schema)}.${quoteIdent(tableName)}
          SET ${quoteIdent(columnName)} = true
          WHERE (${targetCondition})
            AND (${meaningfulDataExpression})
        `);

        totalUpdated += Number((result as any)?.count ?? 0);
      } catch (error: any) {
        console.warn(`   Skipped computed backfill for ${schema}.${tableName}.${columnName}: ${error?.message || error}`);
      }
    }

    if (totalUpdated > 0) {
      console.log(`   Backfilled ${totalUpdated} row(s) for ${schema}.${tableName}.${columnName}`);
    }
  }
}

function ensureExpectedTableColumns(
  expectedColumnsByTable: Map<string, Set<string>>,
  tableName: string,
): Set<string> {
  let columnSet = expectedColumnsByTable.get(tableName);
  if (!columnSet) {
    columnSet = new Set<string>();
    expectedColumnsByTable.set(tableName, columnSet);
  }
  return columnSet;
}

/**
 * Update expected table columns by replaying ALTER TABLE ADD/DROP COLUMN statements.
 */
function updateExpectedColumnsFromAlterStatements(
  sqlContent: string,
  expectedColumnsByTable: Map<string, Set<string>>,
): void {
  const alterStatements = extractAlterStatements(sqlContent);

  for (const alterStmt of alterStatements) {
    const tableMatch = alterStmt.match(
      /ALTER\s+TABLE\s+(?:ONLY\s+)?(?:["']?[a-zA-Z_][a-zA-Z0-9_]*["']?\.)?["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?/i,
    );
    if (!tableMatch) continue;

    const tableName = tableMatch[1];
    const expectedColumns = ensureExpectedTableColumns(expectedColumnsByTable, tableName);

    const addColumnRegex = /ADD\s+COLUMN(?:\s+IF\s+NOT\s+EXISTS)?\s+["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?/gi;
    const dropColumnRegex = /DROP\s+COLUMN(?:\s+IF\s+EXISTS)?\s+["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?/gi;

    let addMatch: RegExpExecArray | null;
    addColumnRegex.lastIndex = 0;
    while ((addMatch = addColumnRegex.exec(alterStmt)) !== null) {
      expectedColumns.add(addMatch[1]);
    }

    let dropMatch: RegExpExecArray | null;
    dropColumnRegex.lastIndex = 0;
    while ((dropMatch = dropColumnRegex.exec(alterStmt)) !== null) {
      expectedColumns.delete(dropMatch[1]);
    }
  }
}

/**
 * Remove DB columns that are not present in migration-derived expected schema.
 * Never drops tables; only drops extra columns from managed tables.
 */
async function removeLegacyColumns(
  sql: postgres.Sql,
  expectedColumnsByTable: Map<string, Set<string>>,
  schemaName?: string,
): Promise<void> {
  const schema = schemaName || dbSchema;
  if (expectedColumnsByTable.size === 0) {
    return;
  }

  console.log(`\n  Reconciling legacy columns against expected schema...`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const askPrompt = (query: string): Promise<string> => new Promise(res => rl.question(query, res));

  for (const [tableName, expectedColumns] of Array.from(expectedColumnsByTable.entries())) {
    const exists = await tableExists(sql, tableName);
    if (!exists) continue;

    try {
      const existingColumnRows = await sql`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = ${schema}
        AND table_name = ${tableName}
        ORDER BY ordinal_position;
      `;

      const legacyColumns = existingColumnRows
        .map((row: any) => row.column_name as string)
        .filter((columnName: string) => !expectedColumns.has(columnName));

      if (legacyColumns.length === 0) {
        continue;
      }

      console.log(`    ${schema}.${tableName}: dropping legacy columns -> ${legacyColumns.join(', ')}`);

      for (const columnName of legacyColumns) {
        try {
          const answer = await askPrompt(`\n    ❓ Do you want to drop legacy column ${schema}.${tableName}.${columnName}? (y/N): `);
          if (!isAffirmativeAnswer(answer)) {
            console.log(`      ⏭️  Skipped dropping ${schema}.${tableName}.${columnName}`);
            continue;
          }

          const columnIdent = quoteIdent(columnName);
          await backupRowsBeforeChange(
            sql,
            schema,
            tableName,
            `${columnIdent} IS NOT NULL`,
            'drop_legacy_column',
            `Backing up rows before dropping legacy column ${schema}.${tableName}.${columnName}`,
          );
          await sql.unsafe(
            `ALTER TABLE "${schema}"."${tableName}" DROP COLUMN IF EXISTS "${columnName}" CASCADE`,
          );
          if (currentRunStats) {
            currentRunStats.droppedLegacyColumns += 1;
          }
          console.log(`      ✅ Dropped ${schema}.${tableName}.${columnName}`);
        } catch (error: any) {
          const isNonCriticalError =
            error?.code === '42703' || // undefined_column
            error?.message?.includes('does not exist') ||
            error?.severity === 'NOTICE';

          if (isNonCriticalError) {
            console.log(`      ${schema}.${tableName}.${columnName} already absent, skipping`);
          } else {
            console.error(
              `      Error dropping legacy column ${schema}.${tableName}.${columnName}:`,
              error?.message || error,
            );
          }
        }
      }
    } catch (error: any) {
      console.error(`    Error reconciling columns for ${schema}.${tableName}:`, error?.message || error);
    }
  }

  rl.close();
}

/**
 * Remove DB tables that are not present in migration-derived expected schema.
 * This pass is interactive and always asks before dropping each table.
 */
async function removeLegacyTables(
  sql: postgres.Sql,
  expectedTables: Set<string>,
  schemaName?: string,
): Promise<void> {
  const schema = schemaName || dbSchema;
  if (expectedTables.size === 0) {
    console.log(`\n  Skipping legacy table reconciliation: expected schema table set is empty`);
    return;
  }

  const protectedTables = getProtectedLegacyReconciliationTables();

  const existingTableRows = await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = ${schema}
    AND table_type = 'BASE TABLE'
    ORDER BY table_name;
  `;

  const legacyTables = existingTableRows
    .map((row: any) => row.table_name as string)
    .filter((tableName: string) => !expectedTables.has(tableName))
    .filter((tableName: string) => !protectedTables.has(tableName));

  if (legacyTables.length === 0) {
    console.log(`\n  No legacy tables to reconcile in schema '${schema}'`);
    return;
  }

  console.log(`\n  Reconciling legacy tables against expected schema...`);
  console.log(`    Found ${legacyTables.length} legacy table(s): ${legacyTables.join(', ')}`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const askPrompt = (query: string): Promise<string> => new Promise(res => rl.question(query, res));

  try {
    for (const tableName of legacyTables) {
      try {
        const dropAnswer = await askPrompt(`\n    ❓ Do you want to drop legacy table ${schema}.${tableName}? (y/N): `);
        if (!isAffirmativeAnswer(dropAnswer)) {
          console.log(`      ⏭️  Skipped dropping ${schema}.${tableName}`);
          continue;
        }

        if (safetyBackupsEnabled) {
          const backupAnswer = await askPrompt(`      Backup ${schema}.${tableName} rows before drop? (Y/n): `);
          if (shouldTakeBackupBeforeDrop(backupAnswer)) {
            await backupRowsBeforeChange(
              sql,
              schema,
              tableName,
              'TRUE',
              'drop_legacy_table',
              `Backing up rows before dropping legacy table ${schema}.${tableName}`,
            );
          } else {
            console.log(`      ⏭️  Skipped backup for ${schema}.${tableName}`);
          }
        }

        const schemaIdent = quoteIdent(schema);
        const tableIdent = quoteIdent(tableName);
        await sql.unsafe(`DROP TABLE IF EXISTS ${schemaIdent}.${tableIdent} CASCADE`);
        if (currentRunStats) {
          currentRunStats.droppedLegacyTables += 1;
        }
        console.log(`      ✅ Dropped ${schema}.${tableName}`);
      } catch (error: any) {
        const isNonCriticalError =
          error?.code === '42P01' || // undefined_table
          error?.message?.includes('does not exist') ||
          error?.severity === 'NOTICE';

        if (isNonCriticalError) {
          console.log(`      ${schema}.${tableName} already absent, skipping`);
        } else {
          console.error(`      Error dropping legacy table ${schema}.${tableName}:`, error?.message || error);
        }
      }
    }
  } finally {
    rl.close();
  }
}

/**
 * Check and fix column type mismatches
 */
async function checkAndFixColumnType(sql: postgres.Sql, tableName: string, columnName: string, expectedType: string, schemaName?: string): Promise<boolean> {
  const schema = schemaName || dbSchema;
  try {
    const columnInfo = await sql`
      SELECT data_type, udt_name, numeric_precision, numeric_scale, character_maximum_length
      FROM information_schema.columns 
      WHERE table_schema = ${schema} 
      AND table_name = ${tableName}
      AND column_name = ${columnName}
    `;

    if (columnInfo.length === 0) {
      return false; // Column doesn't exist
    }

    const currentType = columnInfo[0]?.data_type;
    const currentUdt = columnInfo[0]?.udt_name;
    const numericPrecision = columnInfo[0]?.numeric_precision;
    const numericScale = columnInfo[0]?.numeric_scale;
    const currentMaxLength = columnInfo[0]?.character_maximum_length;

    // Normalize types for comparison
    // serial is just integer with auto-increment, so treat it as integer
    let normalizedExpected = expectedType.toLowerCase().replace(/\s+/g, ' ').trim();
    if (normalizedExpected.includes('serial')) {
      normalizedExpected = 'integer';
    }
    const normalizedCurrent = currentType?.toLowerCase().replace(/\s+/g, ' ').trim() || '';
    const normalizedCurrentUdt = currentUdt?.toLowerCase().trim() || '';

    // Check if expected type is numeric/decimal
    const expectedIsNumeric = normalizedExpected.includes('numeric') || normalizedExpected.includes('decimal');
    const currentIsInteger = normalizedCurrent === 'integer' || normalizedCurrent === 'int4' || normalizedCurrent === 'int';
    const currentIsNumeric = normalizedCurrent === 'numeric' || normalizedCurrent === 'decimal';
    const expectedIsTimestampWithTimeZone = normalizedExpected === 'timestamp with time zone' || normalizedExpected === 'timestamptz';
    const expectedIsTimestampWithoutTimeZone = normalizedExpected === 'timestamp without time zone' || normalizedExpected === 'timestamp';
    const currentIsTimestampWithTimeZone = normalizedCurrent === 'timestamp with time zone' || normalizedCurrentUdt === 'timestamptz';
    const currentIsTimestampWithoutTimeZone = normalizedCurrent === 'timestamp without time zone' || normalizedCurrent === 'timestamp';
    const expectedIsTimeWithoutTimeZone = normalizedExpected === 'time';
    const currentIsTimeWithoutTimeZone = normalizedCurrent === 'time without time zone' || normalizedCurrent === 'time';

    // Check if types match
    const typeMatches =
      normalizedExpected.includes('integer') && (normalizedCurrent === 'integer' || normalizedCurrent === 'int4') ||
      normalizedExpected.includes('varchar') && (normalizedCurrent === 'character varying' || normalizedCurrent === 'varchar') ||
      expectedIsTimestampWithTimeZone && currentIsTimestampWithTimeZone ||
      expectedIsTimestampWithoutTimeZone && currentIsTimestampWithoutTimeZone ||
      expectedIsTimeWithoutTimeZone && currentIsTimeWithoutTimeZone ||
      expectedIsNumeric && currentIsNumeric || // Both are numeric
      normalizedExpected === normalizedCurrent;

    // If base types match, also check varchar length differences
    if (typeMatches && normalizedExpected.includes('varchar')) {
      const expectedLengthMatch = normalizedExpected.match(/varchar\((\d+)\)/);
      if (expectedLengthMatch && currentMaxLength) {
        const expectedLength = parseInt(expectedLengthMatch[1], 10);
        const currentLength = parseInt(currentMaxLength, 10);
        if (expectedLength !== currentLength) {
          console.log(`     Length mismatch detected: ${schema}.${tableName}.${columnName} is varchar(${currentLength}), expected varchar(${expectedLength})`);
          try {
            await sql.unsafe(`ALTER TABLE "${schema}"."${tableName}" ALTER COLUMN "${columnName}" TYPE varchar(${expectedLength})`);
            console.log(`     ✅ Changed ${schema}.${tableName}.${columnName} length from varchar(${currentLength}) to varchar(${expectedLength})`);
            return true;
          } catch (convertError: any) {
            console.error(`      Could not change varchar length:`, convertError?.message || convertError);
          }
        }
      }
    }

    if (!typeMatches) {
      // Type mismatch detected - need to convert
      console.log(`     Type mismatch detected: ${schema}.${tableName}.${columnName} is ${currentType}, expected ${expectedType}`);

      if (currentIsTimestampWithoutTimeZone && expectedIsTimestampWithTimeZone) {
        const columnIdent = quoteIdent(columnName);
        await backupRowsBeforeChange(
          sql,
          schema,
          tableName,
          `${columnIdent} IS NOT NULL`,
          'convert_timestamp_without_timezone_to_timestamptz',
          `Backing up rows before converting ${schema}.${tableName}.${columnName} from timestamp without time zone to timestamp with time zone (assuming existing values are UTC)`,
        );
        await sql.unsafe(
          `ALTER TABLE "${schema}"."${tableName}" ALTER COLUMN "${columnName}" TYPE timestamp with time zone USING "${columnName}" AT TIME ZONE 'UTC'`,
        );
        console.log(`     Changed ${schema}.${tableName}.${columnName} type from ${currentType} to timestamp with time zone`);
        return true;
      }

      if (currentIsTimestampWithTimeZone && expectedIsTimestampWithoutTimeZone) {
        const columnIdent = quoteIdent(columnName);
        await backupRowsBeforeChange(
          sql,
          schema,
          tableName,
          `${columnIdent} IS NOT NULL`,
          'convert_timestamptz_to_timestamp_without_timezone',
          `Backing up rows before converting ${schema}.${tableName}.${columnName} from timestamp with time zone to timestamp without time zone using UTC wall-clock values`,
        );
        await sql.unsafe(
          `ALTER TABLE "${schema}"."${tableName}" ALTER COLUMN "${columnName}" TYPE timestamp without time zone USING "${columnName}" AT TIME ZONE 'UTC'`,
        );
        console.log(`     Changed ${schema}.${tableName}.${columnName} type from ${currentType} to timestamp without time zone`);
        return true;
      }

      // Handle integer to numeric/decimal conversion (common for hours fields)
      if (currentIsInteger && expectedIsNumeric) {
        console.log(`     Converting ${schema}.${tableName}.${columnName} from ${currentType} to ${expectedType}...`);
        try {
          await sql.unsafe(`ALTER TABLE "${schema}"."${tableName}" ALTER COLUMN "${columnName}" TYPE ${expectedType} USING "${columnName}"::${expectedType}`);
          console.log(`     Changed ${schema}.${tableName}.${columnName} type from ${currentType} to ${expectedType}`);
          return true;
        } catch (convertError: any) {
          console.error(`      Could not convert type:`, convertError?.message || convertError);
          // Try with just 'numeric' if precision/scale caused issues
          try {
            await sql.unsafe(`ALTER TABLE "${schema}"."${tableName}" ALTER COLUMN "${columnName}" TYPE numeric USING "${columnName}"::numeric`);
            console.log(`     Changed ${schema}.${tableName}.${columnName} type from ${currentType} to numeric`);
            return true;
          } catch (fallbackError: any) {
            console.error(`      Fallback conversion also failed:`, fallbackError?.message || fallbackError);
          }
        }
        return false;
      }

      // Handle varchar to integer conversion
      if ((normalizedCurrent === 'character varying' || normalizedCurrent === 'varchar' || normalizedCurrent === 'text') && normalizedExpected.includes('integer')) {
        const columnIdent = quoteIdent(columnName);
        await backupRowsBeforeChange(
          sql,
          schema,
          tableName,
          `${columnIdent} IS NOT NULL AND NOT (${columnIdent} ~ '^[0-9]+$')`,
          'normalize_column_for_integer',
          `Backing up non-numeric values before converting ${schema}.${tableName}.${columnName} to integer`,
        );
        // Clean up data first - convert valid numeric strings to integers, set invalid ones to NULL
        await sql.unsafe(`
          UPDATE "${schema}"."${tableName}" 
          SET "${columnName}" = CASE 
            WHEN "${columnName}" ~ '^[0-9]+$' THEN ("${columnName}")::integer
            ELSE NULL
          END
          WHERE "${columnName}" IS NOT NULL
        `);
        console.log(`     Cleaned up ${schema}.${tableName}.${columnName} values`);

        // Change the column type to integer
        await sql.unsafe(`ALTER TABLE "${schema}"."${tableName}" ALTER COLUMN "${columnName}" TYPE integer USING "${columnName}"::integer`);
        console.log(`     Changed ${schema}.${tableName}.${columnName} type from ${currentType} to integer`);
        return true;
      }

      // Handle varchar to numeric/decimal conversion
      if ((normalizedCurrent === 'character varying' || normalizedCurrent === 'varchar' || normalizedCurrent === 'text') && expectedIsNumeric) {
        console.log(`     Converting ${schema}.${tableName}.${columnName} from ${currentType} to ${expectedType}...`);
        try {
          const columnIdent = quoteIdent(columnName);
          await backupRowsBeforeChange(
            sql,
            schema,
            tableName,
            `${columnIdent} IS NOT NULL AND NOT (${columnIdent} ~ '^[0-9]+(\\\\.[0-9]+)?$')`,
            'normalize_column_for_numeric',
            `Backing up non-numeric values before converting ${schema}.${tableName}.${columnName} to ${expectedType}`,
          );
          // Clean up data first - convert valid numeric strings, set invalid ones to NULL
          await sql.unsafe(`
            UPDATE "${schema}"."${tableName}" 
            SET "${columnName}" = CASE 
              WHEN "${columnName}" ~ '^[0-9]+(\\\\.[0-9]+)?$' THEN "${columnName}"
              ELSE NULL
            END
            WHERE "${columnName}" IS NOT NULL
          `);
          await sql.unsafe(`ALTER TABLE "${schema}"."${tableName}" ALTER COLUMN "${columnName}" TYPE ${expectedType} USING "${columnName}"::${expectedType}`);
          console.log(`     Changed ${schema}.${tableName}.${columnName} type from ${currentType} to ${expectedType}`);
          return true;
        } catch (convertError: any) {
          console.error(`      Could not convert type:`, convertError?.message || convertError);
        }
      }

      // For other type changes, try to convert directly
      if (!normalizedExpected.includes('serial')) {
        try {
          await sql.unsafe(`ALTER TABLE "${schema}"."${tableName}" ALTER COLUMN "${columnName}" TYPE ${expectedType} USING "${columnName}"::${expectedType}`);
          console.log(`     Changed ${schema}.${tableName}.${columnName} type from ${currentType} to ${expectedType}`);
          return true;
        } catch (convertError: any) {
          console.error(`      Could not convert type:`, convertError?.message || convertError);
        }
      }
    }

    return false;
  } catch (error: any) {
    console.error(`      Error checking column type for ${tableName}.${columnName}:`, error?.message || error);
    return false;
  }
}

/**
 * Ensure specific columns are stored as timestamptz, converting safely from timestamp.
 * This is used to migrate legacy timestamp columns (without timezone) to timestamptz
 * for critical audit/attendance tables.
 */
async function ensureTimestampWithTimeZoneColumns(sql: postgres.Sql, schemaName?: string): Promise<void> {
  const schema = schemaName || dbSchema;

  console.log(`\n🕒 Ensuring critical timestamp columns use timestamptz in schema '${schema}'...`);

  const targets: Array<{ table: string; column: string }> = [
    // Attendance logs - device punch time + created_at
    { table: 'att_logs', column: 'record_time' },
    { table: 'att_logs', column: 'created_at' },
  ];

  for (const target of targets) {
    try {
      const tableExistsResult = await sql`
        SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = ${schema}
          AND table_name = ${target.table}
        ) AS exists;
      `;
      const exists = tableExistsResult[0]?.exists === true;
      if (!exists) continue;

      const changed = await checkAndFixColumnType(
        sql,
        target.table,
        target.column,
        'timestamp with time zone',
        schema,
      );

      if (changed) {
        console.log(`   ✅ Normalized ${schema}.${target.table}.${target.column} to timestamptz`);
      }
    } catch (error: any) {
      console.error(`   Error normalizing ${schema}.${target.table}.${target.column}:`, error?.message || error);
    }
  }
}

/**
 * Add missing columns to an existing table based on CREATE TABLE statement
 */
async function addMissingColumns(sql: postgres.Sql, tableName: string, createTableSql: string, schemaName?: string): Promise<void> {
  const schema = schemaName || dbSchema;
  try {
    const expectedColumns = extractColumnsFromCreateTable(createTableSql);

    if (expectedColumns.length === 0) {
      console.log(`      No columns extracted from CREATE TABLE for ${tableName}`);
      return;
    }

    console.log(`     Found ${expectedColumns.length} expected columns in schema`);

    for (const col of expectedColumns) {
      const exists = await columnExists(sql, tableName, col.name, schema);
      if (!exists) {
        // Column is missing, add it
        console.log(`     Column ${schema}.${tableName}.${col.name} is missing, adding...`);
        // Use schema-qualified table name
        const alterSql = `ALTER TABLE "${schema}"."${tableName}" ADD COLUMN "${col.name}" ${col.definition}`;
        await sql.unsafe(alterSql);
        if (currentRunStats) {
          currentRunStats.addedColumns += 1;
        }
        console.log(`     ✅ Added missing column ${schema}.${tableName}.${col.name}`);
      } else {
        // Column exists, check if type matches
        const expectedType = extractExpectedColumnType(col.definition);
        if (expectedType) {
          await checkAndFixColumnType(sql, tableName, col.name, expectedType, schema);
        }
      }
    }
  } catch (error: any) {
    console.error(`      Error adding missing columns to ${tableName}:`, error?.message || error);
  }
}

/**
 * Apply schema changes to existing tables (ALTER statements)
 */
async function applySchemaChanges(sql: postgres.Sql, sqlContent: string, existingTables: string[]): Promise<void> {
  if (existingTables.length === 0) {
    return; // No existing tables, nothing to alter
  }

  console.log(`   Applying schema changes to existing tables...`);

  // Extract ALTER TABLE statements
  const alterStatements = extractAlterStatements(sqlContent);

  // Separate type changes from constraint additions - do type changes first
  const typeChangeStatements: string[] = [];
  const constraintStatements: string[] = [];
  const otherStatements: string[] = [];

  for (const alterStmt of alterStatements) {
    if (alterStmt.match(/ALTER\s+COLUMN.*SET\s+DATA\s+TYPE/i)) {
      typeChangeStatements.push(alterStmt);
    } else if (alterStmt.match(/ADD\s+CONSTRAINT[\s\S]*FOREIGN\s+KEY/i)) {
      constraintStatements.push(alterStmt);
    } else {
      otherStatements.push(alterStmt);
    }
  }

  // Process type changes first
  for (const alterStmt of typeChangeStatements) {
    try {
      const alterTypeMatch = alterStmt.match(/ALTER\s+TABLE\s+["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?\s+ALTER\s+COLUMN\s+["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?\s+SET\s+DATA\s+TYPE\s+(\w+)/i);
      if (alterTypeMatch) {
        const [, tableName, columnName, newType] = alterTypeMatch;
        if (existingTables.includes(tableName)) {
          try {
            // Check current column type
            const currentType = await sql`
              SELECT data_type 
              FROM information_schema.columns 
              WHERE table_schema = ${dbSchema} 
              AND table_name = ${tableName}
              AND column_name = ${columnName}
            `;

            if (currentType.length > 0) {
              const currentDataType = currentType[0]?.data_type;
              // If changing from varchar/text to integer, need to handle conversion
              if ((currentDataType === 'character varying' || currentDataType === 'varchar' || currentDataType === 'text') && newType.toLowerCase() === 'integer') {
                console.log(`     Converting ${tableName}.${columnName} from ${currentDataType} to ${newType}...`);
                // First, try to convert valid numeric strings to integers, set invalid ones to NULL
                await sql.unsafe(`
                  UPDATE "${tableName}" 
                  SET "${columnName}" = CASE 
                    WHEN "${columnName}" ~ '^[0-9]+$' THEN "${columnName}"::integer
                    ELSE NULL
                  END
                  WHERE "${columnName}" IS NOT NULL
                `);
                console.log(`     Cleaned up ${tableName}.${columnName} values`);
              }
            }
          } catch (typeCheckError: any) {
            console.log(`      Could not check current type, proceeding with type change:`, typeCheckError?.message);
          }
        }
      }

      // Execute ALTER statement
      await sql.unsafe(alterStmt);
      console.log(`     Applied type change: ${alterStmt.substring(0, 60)}...`);
    } catch (error: any) {
      const isNonCriticalError =
        error?.code === '42710' || // duplicate_object
        error?.code === '42P07' || // duplicate_table
        error?.code === '42701' || // duplicate_column
        error?.message?.includes('already exists') ||
        error?.message?.includes('duplicate') ||
        error?.severity === 'NOTICE';

      if (isNonCriticalError) {
        console.log(`      ${alterStmt.substring(0, 50)}... (already exists, skipping)`);
      } else {
        console.error(`      Error applying type change: ${alterStmt.substring(0, 50)}...`, error?.message || error);
      }
    }
  }

  // Process other ALTER statements (non-type, non-constraint)
  for (const alterStmt of otherStatements) {
    try {
      // Handle ADD COLUMN with IF NOT EXISTS check
      if (alterStmt.match(/ADD\s+COLUMN/i)) {
        const addMatch = alterStmt.match(/ALTER\s+TABLE\s+["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?\s+ADD\s+COLUMN\s+["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?/i);
        if (addMatch) {
          const tableName = addMatch[1];
          const columnName = addMatch[2];

          if (existingTables.includes(tableName)) {
            const exists = await columnExists(sql, tableName, columnName, dbSchema);
            if (exists) {
              console.log(`      Column ${dbSchema}.${tableName}.${columnName} already exists, skipping`);
              continue;
            }
          }
        }
      }

      // Execute ALTER statement
      await sql.unsafe(alterStmt);
      console.log(`     Applied: ${alterStmt.substring(0, 60)}...`);
    } catch (error: any) {
      const isNonCriticalError =
        error?.code === '42710' || // duplicate_object
        error?.code === '42P07' || // duplicate_table
        error?.code === '42701' || // duplicate_column
        error?.message?.includes('already exists') ||
        error?.message?.includes('duplicate') ||
        error?.severity === 'NOTICE';

      if (isNonCriticalError) {
        console.log(`      ${alterStmt.substring(0, 50)}... (already exists, skipping)`);
      } else {
        console.error(`      Error applying: ${alterStmt.substring(0, 50)}...`, error?.message || error);
      }
    }
  }

  // Process foreign key constraints last (after type changes are done)
  for (const alterStmt of constraintStatements) {
    // Extract foreign key details (declare outside try for error handler)
    // Matches: FOREIGN KEY ("col") REFERENCES "schema"."table"("col")
    const fkMatch = alterStmt.match(/FOREIGN\s+KEY\s+\(["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?\)\s+REFERENCES\s+(?:["']?[a-zA-Z_][a-zA-Z0-9_]*["']?\.)?["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?\s*\(["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?\)/i);

    // Matches: ALTER TABLE "schema"."table" or ALTER TABLE "table"
    const tableMatch = alterStmt.match(/ALTER\s+TABLE\s+(?:["']?[a-zA-Z_][a-zA-Z0-9_]*["']?\.)?["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?/i);

    const constraintMatch = alterStmt.match(/ADD\s+CONSTRAINT\s+["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?/i);

    try {
      if (fkMatch && tableMatch && constraintMatch) {
        const [, fkColumn, refTable, refColumn] = fkMatch;
        const tableName = tableMatch[1];
        const constraintName = constraintMatch[1];

        // Check if constraint exists and verify its delete rule
        const existingConstraint = await sql`
          SELECT rc.delete_rule 
          FROM information_schema.table_constraints tc
          JOIN information_schema.referential_constraints rc 
            ON tc.constraint_name = rc.constraint_name 
            AND tc.constraint_schema = rc.constraint_schema
          WHERE tc.constraint_schema = ${dbSchema} 
          AND tc.constraint_name = ${constraintName}
          AND tc.table_name = ${tableName}
        `;

        if (existingConstraint.length > 0) {
          const currentRule = existingConstraint[0].delete_rule;

          // Determine expected delete rule from SQL
          let expectedRule = 'NO ACTION';
          if (alterStmt.match(/ON\s+DELETE\s+CASCADE/i)) expectedRule = 'CASCADE';
          else if (alterStmt.match(/ON\s+DELETE\s+SET\s+NULL/i)) expectedRule = 'SET NULL';
          else if (alterStmt.match(/ON\s+DELETE\s+RESTRICT/i)) expectedRule = 'RESTRICT';

          if (currentRule === expectedRule) {
            console.log(`      Constraint ${constraintName} already exists with correct rule (${currentRule}), skipping`);
            continue;
          }

          console.log(`     Constraint ${constraintName} exists with wrong rule (Current: ${currentRule}, Expected: ${expectedRule}). Dropping to recreate...`);
          try {
            await sql.unsafe(`ALTER TABLE "${dbSchema}"."${tableName}" DROP CONSTRAINT "${constraintName}"`);
            console.log(`     Dropped old constraint ${constraintName}`);
          } catch (dropError: any) {
            console.error(`      Failed to drop constraint ${constraintName}:`, dropError?.message || dropError);
            // If drop fails, we might still try to create (will fail with duplicate) or just skip
            continue;
          }
        }

        // Clean up invalid foreign key values before adding constraint
        // Always attempt cleanup if we have valid table/column names
        if (tableName && refTable && fkColumn && refColumn) {
          console.log(`     Cleaning up orphaned records in ${tableName}.${fkColumn} referencing ${refTable}.${refColumn}...`);
          try {
            // Check if column is nullable
            const isNullable = await sql`
              SELECT is_nullable 
              FROM information_schema.columns 
              WHERE table_schema = ${dbSchema} 
              AND table_name = ${tableName} 
              AND column_name = ${fkColumn}
            `;

            const columnIsNullable = isNullable[0]?.is_nullable === 'YES';
            const fkColumnIdent = quoteIdent(fkColumn);
            const refColumnIdent = quoteIdent(refColumn);
            const refTableIdent = quoteIdent(refTable);
            const orphanedFkWhereClause = `${fkColumnIdent} IS NOT NULL AND ${fkColumnIdent} NOT IN (SELECT ${refColumnIdent} FROM "${dbSchema}".${refTableIdent})`;

            if (columnIsNullable) {
              await backupRowsBeforeChange(
                sql,
                dbSchema,
                tableName,
                orphanedFkWhereClause,
                'fk_orphan_nullify',
                `Backing up orphan FK rows before NULL cleanup on ${dbSchema}.${tableName}.${fkColumn}`,
              );
              // If nullable, set to NULL
              await sql.unsafe(`
                UPDATE "${dbSchema}"."${tableName}" 
                SET "${fkColumn}" = NULL 
                WHERE "${fkColumn}" IS NOT NULL 
                AND "${fkColumn}" NOT IN (SELECT "${refColumn}" FROM "${dbSchema}"."${refTable}")
              `);
              console.log(`     Set orphaned ${tableName}.${fkColumn} values to NULL`);
            } else {
              await backupRowsBeforeChange(
                sql,
                dbSchema,
                tableName,
                orphanedFkWhereClause,
                'fk_orphan_delete',
                `Backing up orphan FK rows before delete on ${dbSchema}.${tableName}.${fkColumn}`,
              );
              // If NOT nullable (like att_logs.user_id), we MUST delete the rows
              // or the constraint creation will fail.
              await sql.unsafe(`
                DELETE FROM "${dbSchema}"."${tableName}" 
                WHERE "${fkColumn}" IS NOT NULL 
                AND "${fkColumn}" NOT IN (SELECT "${refColumn}" FROM "${dbSchema}"."${refTable}")
              `);
              console.log(`     Deleted orphaned rows from ${tableName} where ${fkColumn} was invalid`);
            }
          } catch (cleanupError: any) {
            console.log(`      Could not clean up foreign key values (non-critical):`, cleanupError?.message);
          }
        }
      }

      // Execute ALTER statement to add constraint
      await sql.unsafe(alterStmt);
      console.log(`     Applied foreign key constraint: ${alterStmt.substring(0, 60)}...`);
    } catch (error: any) {
      const isNonCriticalError =
        error?.code === '42710' || // duplicate_object
        error?.code === '42P07' || // duplicate_table
        error?.message?.includes('already exists') ||
        error?.message?.includes('duplicate') ||
        error?.severity === 'NOTICE';

      const isForeignKeyError =
        error?.message?.includes('foreign key') ||
        error?.message?.includes('violates foreign key') ||
        error?.code === '23503'; // foreign_key_violation

      if (isNonCriticalError) {
        console.log(`      ${alterStmt.substring(0, 50)}... (already exists, skipping)`);
      } else if (isForeignKeyError) {
        console.error(`      Error applying foreign key constraint: ${alterStmt.substring(0, 50)}...`, error?.message || error);
        if (fkMatch && tableMatch) {
          console.error(`     Tip: Check for invalid ${fkMatch[1]} values in ${tableMatch[1]} that don't exist in ${fkMatch[2]}`);
        }
      } else {
        console.error(`      Error applying: ${alterStmt.substring(0, 50)}...`, error?.message || error);
      }
    }
  }
}

/**
 * Extract and apply constraints and indexes
 */
async function applyConstraintsAndIndexes(sql: postgres.Sql, sqlContent: string): Promise<void> {
  const constraintStatements = extractConstraintStatements(sqlContent);

  if (constraintStatements.length === 0) {
    return;
  }

  console.log(`   Applying constraints and indexes...`);

  for (const stmt of constraintStatements) {
    try {
      await sql.unsafe(stmt);
      console.log(`     Applied: ${stmt.substring(0, 60)}...`);
    } catch (error: any) {
      const isNonCriticalError =
        error?.code === '42710' || // duplicate_object
        error?.code === '42P07' || // duplicate_table
        error?.message?.includes('already exists') ||
        error?.message?.includes('duplicate') ||
        error?.severity === 'NOTICE';

      if (isNonCriticalError) {
        console.log(`      Constraint/index already exists (non-critical)`);
      } else {
        console.error(`      Error creating constraint/index:`, error?.message || error);
      }
    }
  }
}

/**
 * Get triggers and constraints SQL from schema files
 * Uses the same pattern matching as apply-triggers-and-constraints.ts
 */
function getTriggersAndConstraintsSQL(): string {
  const sqlParts: string[] = [];

  if (!fs.existsSync(schemaFolder)) {
    return '';
  }

  // Determine which files to check
  let filesToCheck: string[] = [];

  if (specificSchemaFiles) {
    // Use specified files
    filesToCheck = specificSchemaFiles.map(file => {
      // Add .ts extension if not present
      if (!file.endsWith('.ts') && !file.endsWith('.js')) {
        file = file + '.ts';
      }
      return path.join(schemaFolder, file);
    }).filter(fs.existsSync);
  } else {
    // Auto-detect: find all TypeScript files in schema folder
    filesToCheck = fs.readdirSync(schemaFolder)
      .filter(file => (file.endsWith('.ts') || file.endsWith('.js')) && !file.endsWith('.d.ts'))
      .map(file => path.join(schemaFolder, file));
  }

  if (filesToCheck.length === 0) {
    return '';
  }

  // Common patterns for SQL exports (same as apply-triggers-and-constraints.ts)
  const sqlPatterns = [
    // Specific patterns (higher priority)
    /export\s+const\s+[\w_]*TRIGGER[\w_]*SQL\s*=\s*`([\s\S]*?)`;/gi,
    /export\s+const\s+[\w_]*CONSTRAINT[\w_]*SQL\s*=\s*`([\s\S]*?)`;/gi,
    /export\s+const\s+[\w_]*FOREIGN[\w_]*KEY[\w_]*SQL\s*=\s*`([\s\S]*?)`;/gi,
    // Generic pattern (lower priority)
    /export\s+const\s+[\w_]*SQL\s*=\s*`([\s\S]*?)`;/gi,
  ];

  for (const filePath of filesToCheck) {
    try {
      const content = fs.readFileSync(filePath, 'utf-8');

      // Try each pattern
      for (const pattern of sqlPatterns) {
        const matches = Array.from(content.matchAll(pattern));
        for (const match of matches) {
          if (match[1]) {
            const sql = match[1].trim();
            if (sql && !sqlParts.includes(sql)) {
              sqlParts.push(sql);
            }
          }
        }
      }
    } catch (error) {
      // Ignore errors reading individual files
      console.warn(`  Warning: Could not read schema file ${path.basename(filePath)}`);
    }
  }

  return sqlParts.join('\n\n');
}

/**
 * Check if SQL content already exists in migration file
 */
function sqlAlreadyExists(content: string, sql: string): boolean {
  // Extract key identifiers from SQL to check if it's already present
  const keyIdentifiers: string[] = [];

  // Extract constraint names
  const constraintMatches = Array.from(sql.matchAll(/CONSTRAINT\s+["']?([\w_]+)["']?/gi));
  for (const match of constraintMatches) {
    keyIdentifiers.push(match[1]);
  }

  // Extract function/trigger names
  const functionMatches = Array.from(
    sql.matchAll(/(?:CREATE|DROP)\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|TRIGGER)\s+["']?([\w_]+)["']?/gi),
  );
  for (const match of functionMatches) {
    keyIdentifiers.push(match[1]);
  }

  // Check if ALL key identifiers exist in content
  // We use .every() instead of .some() because some constraints (like unique constraints)
  // might be auto-generated by Drizzle, but we still want to append our custom SQL
  // if other constraints (like Foreign Keys with CASCADE) are missing.
  if (keyIdentifiers.length > 0) {
    // Check if the specific foreign key we care about exists
    // heuristic: if we have significant constraints, ensure they ALL exist
    return keyIdentifiers.every(id => content.includes(id));
  }

  // Fallback: check if a significant portion of SQL exists
  const sqlLines = sql.split('\n').filter(line => line.trim() && !line.trim().startsWith('--'));
  if (sqlLines.length > 0) {
    const sampleLine = sqlLines[0].trim().substring(0, 50);
    return content.includes(sampleLine);
  }

  return false;
}

/**
 * Add triggers/constraints to the latest migration file
 */
function addToLatestMigration(): boolean {
  try {
    const combinedSQL = getTriggersAndConstraintsSQL();

    if (!combinedSQL.trim()) {
      console.log('  No triggers/constraints found in schema files, skipping addition to migration');
      return false;
    }

    // Check if migrations folder exists
    if (!fs.existsSync(migrationsFolder)) {
      console.log('  Migrations folder not found, skipping addition to migration');
      return false;
    }

    // Get all SQL migration files
    const migrationFiles = fs.readdirSync(migrationsFolder)
      .filter(file => file.endsWith('.sql'))
      .sort()
      .reverse(); // Sort descending to get latest first

    if (migrationFiles.length === 0) {
      console.log('  No migration files found, skipping addition to migration');
      return false;
    }

    // Get the latest migration file
    const latestMigration = migrationFiles[0];
    const latestMigrationPath = path.join(migrationsFolder, latestMigration);

    // Read current content
    let currentContent = fs.readFileSync(latestMigrationPath, 'utf-8');

    // Check if SQL already exists in this migration
    if (sqlAlreadyExists(currentContent, combinedSQL)) {
      console.log(`  Triggers/constraints already exist in ${latestMigration}, skipping`);
      return false;
    }

    // Append SQL to the migration
    const updatedContent = currentContent + '\n\n' + combinedSQL;

    // Write back to file
    fs.writeFileSync(latestMigrationPath, updatedContent, 'utf-8');

    console.log(` Added triggers and constraints SQL to ${latestMigration}`);
    return true;
  } catch (error) {
    console.error(' Error adding to migration:', error);
    throw error;
  }
}

/**
 * Verify constraints and triggers in the database
 */
async function verifyConstraints(sql: postgres.Sql): Promise<void> {
  if (process.env.DRIZZLE_VERIFY_CONSTRAINTS === 'false') {
    return;
  }

  try {
    console.log('\n Verifying constraints...');

    // Check for foreign key constraints
    const fkConstraints = await sql`
      SELECT 
        tc.constraint_name,
        tc.table_name,
        kcu.column_name,
        ccu.table_name AS foreign_table_name,
        ccu.column_name AS foreign_column_name
      FROM information_schema.table_constraints AS tc
      JOIN information_schema.key_column_usage AS kcu
        ON tc.constraint_name = kcu.constraint_name
      JOIN information_schema.constraint_column_usage AS ccu
        ON ccu.constraint_name = tc.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema = ${dbSchema}
      ORDER BY tc.table_name, tc.constraint_name;
    `;

    if (fkConstraints.length > 0) {
      console.log(`   Found ${fkConstraints.length} foreign key constraint(s)`);
    }

    // Check for triggers
    const triggers = await sql`
      SELECT trigger_name, event_object_table 
      FROM information_schema.triggers 
      WHERE trigger_schema = ${dbSchema}
      ORDER BY event_object_table, trigger_name;
    `;

    if (triggers.length > 0) {
      console.log(`   Found ${triggers.length} trigger(s)`);
    }
  } catch (verifyError) {
    // Verification is optional, don't fail if it errors
    console.log('    Could not verify constraints (non-critical)');
  }
}

/**
 * Ensure the current database user can create objects in the target schema.
 */
async function assertSchemaMigrationPrivileges(sql: postgres.Sql): Promise<void> {
  const currentUserResult = await sql`SELECT current_user AS user_name`;
  const currentUser = currentUserResult[0]?.user_name || '(unknown)';

  const privilegeResult = await sql`
    SELECT
      has_schema_privilege(current_user, ${dbSchema}, 'USAGE') AS has_usage,
      has_schema_privilege(current_user, ${dbSchema}, 'CREATE') AS has_create;
  `;

  const hasUsage = privilegeResult[0]?.has_usage === true;
  const hasCreate = privilegeResult[0]?.has_create === true;

  if (hasUsage && hasCreate) {
    console.log(` Schema privileges verified for user '${currentUser}' on '${dbSchema}' (USAGE, CREATE)\n`);
    return;
  }

  const missing: string[] = [];
  if (!hasUsage) missing.push('USAGE');
  if (!hasCreate) missing.push('CREATE');

  throw new Error(
    `Missing schema privilege(s) on '${dbSchema}' for user '${currentUser}': ${missing.join(', ')}.\n` +
    `Run as an admin/superuser:\n` +
    `GRANT USAGE, CREATE ON SCHEMA "${dbSchema}" TO "${currentUser}";`
  );
}

/**
 * Run migrations with smart handling of existing tables
 */
async function runMigrations() {
  currentRunStats = {
    filesProcessed: 0,
    newTablesCreated: 0,
    addedColumns: 0,
    droppedLegacyColumns: 0,
    droppedLegacyTables: 0,
    backedUpRows: 0,
    backupOperations: 0,
  };

  // Step 1: Add to migration file (if requested)
  if (addToMigration) {
    console.log('📝 Preparing latest migration file: append triggers/constraints\n');
    const added = addToLatestMigration();
    if (added) {
      console.log(' Added to migration file\n');
    } else {
      console.log('⏭️  Skipped: already present or no schema SQL found\n');
    }

    // If only adding to migration, exit early (no database connection needed)
    if (addToMigrationOnly) {
      console.log('✅ Done (migration file updated only; DB migration not executed)');
      return;
    }
  }

  // From here on, we need a database connection
  if (!connectionString) {
    throw new Error('Database connection is required to run migrations');
  }

  console.log('🔌 Connecting to database...');
  const connectionStringForLog = connectionString.replace(/:[^:@]+@/, ':****@');
  console.log('📡 Connection:', connectionStringForLog);

  // Create postgres client
  const sql = postgres(connectionString, { max: 1 });

  // Check if migrations folder exists
  if (!fs.existsSync(migrationsFolder)) {
    throw new Error(`Migrations folder not found: ${migrationsFolder}`);
  }

  console.log('📂 Migrations folder:', migrationsFolder);

  // Ensure schema exists (skip for 'public' schema as it always exists)
  if (dbSchema.toLowerCase() !== 'public') {
    console.log(`📋 Ensuring schema exists: ${dbSchema}`);
    try {
      // Use unsafe to properly quote schema name
      await sql.unsafe(`CREATE SCHEMA IF NOT EXISTS "${dbSchema}"`);
      console.log(`✅ Schema '${dbSchema}' is ready\n`);
    } catch (error: any) {
      console.warn(`⚠️  Could not create schema (may already exist): ${error.message}\n`);
    }
  } else {
    console.log(`ℹ️  Using default 'public' schema (no creation needed)\n`);
  }

  // Fail early with a clear permission error before processing migrations.
  await assertSchemaMigrationPrivileges(sql);

  // Get all migration SQL files
  const migrationFiles = fs.readdirSync(migrationsFolder)
    .filter(file => file.endsWith('.sql'))
    .sort();

  if (migrationFiles.length === 0) {
    console.log('ℹ️  No migration files found');
    await sql.end();
    return;
  }

  console.log(`📦 Found ${migrationFiles.length} migration file(s)\n`);

  try {
    // Get existing tables
    const existingTablesResult = await sql`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = ${dbSchema} 
      AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `;
    const existingTables = existingTablesResult.map((row: any) => row.table_name);

    console.log(`📊 Existing tables in schema '${dbSchema}': ${existingTables.length}\n`);

    // Process each migration file
    const expectedColumnsByTable = new Map<string, Set<string>>();
    for (const migrationFile of migrationFiles) {
      currentRunStats!.filesProcessed += 1;
      console.log(`📄 Processing migration: ${migrationFile}`);
      const migrationPath = path.join(migrationsFolder, migrationFile);
      let sqlContent = fs.readFileSync(migrationPath, 'utf-8');

      // Replace ${schemaName} placeholders with actual schema name
      // This handles cases where migration files have template placeholders
      sqlContent = sqlContent.replace(/\\?\$\{schemaName\}/g, dbSchema);

      // Extract table names from this migration
      const tableNames = extractTableNames(sqlContent);
      const newTables = tableNames.filter(table => !existingTables.includes(table));

      if (newTables.length > 0) {
        console.log(`🧱 Creating ${newTables.length} new table(s): ${newTables.join(', ')}`);
      }

      // Split SQL into table creation and other statements
      // First, handle statement-breakpoint markers - replace them with newlines
      // This handles both inline (same line) and standalone breakpoints
      let processedSql = sqlContent.replace(/--> statement-breakpoint/g, '\n');
      // Clean up multiple consecutive newlines
      processedSql = processedSql.replace(/\n{3,}/g, '\n\n');

      const createTableRegex = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?[^;]*;/gi;
      let tableSql = processedSql;
      let triggersSql = '';

      // Check if there's a separator for triggers/constraints (common pattern)
      const triggerSeparator = /--\s*TRIGGERS|--\s*CONSTRAINTS|--\s*CUSTOM/i;
      if (triggerSeparator.test(processedSql)) {
        const parts = processedSql.split(triggerSeparator);
        tableSql = parts[0];
        triggersSql = parts.slice(1).join('\n');
        // Replace schema name in triggers SQL as well
        triggersSql = triggersSql.replace(/\\?\$\{schemaName\}/g, dbSchema);
      }

      // Extract and execute CREATE TABLE statements for new tables only
      // Handle schema-qualified table names: "schema"."table" or schema.table
      const createTableRegex2 = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:["']?[a-zA-Z_][a-zA-Z0-9_]*["']?\.)?["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?[^;]*;/gi;
      let match;
      const statements: { tableName: string; sql: string }[] = [];
      const allTableStatements: { tableName: string; sql: string }[] = [];

      // Reset regex to scan from beginning
      createTableRegex2.lastIndex = 0;
      while ((match = createTableRegex2.exec(tableSql)) !== null) {
        const tableName = match[1];
        const fullMatch = match[0];
        allTableStatements.push({ tableName, sql: fullMatch });
        if (newTables.includes(tableName)) {
          statements.push({ tableName, sql: fullMatch });
        }
      }

      // Build expected table columns from CREATE TABLE statements.
      // This lets us reconcile legacy DB-only columns safely after all migrations are processed.
      for (const stmt of allTableStatements) {
        const expectedColumns = ensureExpectedTableColumns(expectedColumnsByTable, stmt.tableName);
        const extracted = extractColumnsFromCreateTable(stmt.sql);
        for (const col of extracted) {
          expectedColumns.add(col.name);
        }
      }

      // Replay ALTER TABLE ADD/DROP COLUMN to keep expected schema in sync with later migrations.
      updateExpectedColumnsFromAlterStatements(tableSql, expectedColumnsByTable);

      // Execute CREATE TABLE for new tables with IF NOT EXISTS
      for (const stmt of statements) {
        // Extract table definition (everything after table name)
        // Handle schema-qualified names: match "schema"."table" or schema.table
        const tableDef = stmt.sql.replace(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:["']?[a-zA-Z_][a-zA-Z0-9_]*["']?\.)?["']?[a-zA-Z_][a-zA-Z0-9_]*["']?\s*/i, '');
        // Always use the configured schema (dbSchema) for table creation
        const finalSql = `CREATE TABLE IF NOT EXISTS "${dbSchema}"."${stmt.tableName}" ${tableDef}`;

        try {
          await sql.unsafe(finalSql);
        } catch (error: any) {
          if (error?.severity !== 'NOTICE' && error?.code !== '42P07') {
            throw error;
          }
        }
      }

      // Check existing tables for missing columns from CREATE TABLE definitions
      // Only check tables in the configured schema (dbSchema)
      for (const stmt of allTableStatements) {
        if (existingTables.includes(stmt.tableName)) {
          console.log(`   Checking ${dbSchema}.${stmt.tableName} for missing columns...`);
          await addMissingColumns(sql, stmt.tableName, stmt.sql, dbSchema);
        }
      }

      // Apply schema changes (ALTER TABLE statements) for existing tables
      await applySchemaChanges(sql, tableSql, existingTables);

      // Execute rest of SQL (ALTER, indexes, etc.) with IF NOT EXISTS for existing tables
      const restOfSql = tableSql.replace(createTableRegex2, '');
      if (restOfSql.trim()) {
        const modifiedRest = addIfNotExists(restOfSql);
        try {
          await sql.unsafe(modifiedRest);
        } catch (error: any) {
          // Handle duplicate constraint/index errors gracefully
          const isNonCriticalError =
            error?.severity === 'NOTICE' ||
            error?.code === '42P07' || // duplicate_table
            error?.code === '42710' || // duplicate_object (constraints, indexes)
            error?.code === '23505' || // unique_violation
            error?.message?.includes('already exists') ||
            error?.message?.includes('duplicate');

          if (isNonCriticalError) {
            console.log(`      Some constraints/indexes already exist (non-critical)`);
          } else {
            throw error;
          }
        }
      }

      // Apply constraints and indexes
      await applyConstraintsAndIndexes(sql, tableSql);
      await backfillTableRowsDerivedColumns(sql, dbSchema);

      // ALWAYS execute triggers and constraints SQL, even if tables exist
      if (triggersSql.trim()) {
        console.log(`   Applying triggers and constraints from migration...`);
        try {
          await sql.unsafe(triggersSql);
          console.log(`   Triggers and constraints applied`);
        } catch (triggerError: any) {
          // Log but don't fail - triggers/constraints might already exist
          const isNonCriticalError =
            triggerError?.code === '42P07' || // duplicate_table
            triggerError?.code === '42710' || // duplicate_object (constraints, indexes)
            triggerError?.code === '23505' || // unique_violation
            triggerError?.message?.includes('already exists') ||
            triggerError?.message?.includes('duplicate') ||
            triggerError?.severity === 'NOTICE';

          if (isNonCriticalError) {
            console.log(`    Some triggers/constraints already exist (non-critical)`);
          } else {
            console.error(`    Error applying triggers:`, triggerError?.message || triggerError);
            // Don't throw - continue with migration (triggers might have been applied before)
          }
        }
      }

      // Verify new tables were actually created
      const createdTables: string[] = [];
      for (const tableName of newTables) {
        const exists = await tableExists(sql, tableName);
        if (exists) {
          createdTables.push(tableName);
        }
      }

      if (createdTables.length > 0) {
        if (currentRunStats) {
          currentRunStats.newTablesCreated += createdTables.length;
        }
        console.log(`   Migration applied (created ${createdTables.length} new table(s): ${createdTables.join(', ')})`);
      } else if (newTables.length === 0) {
        console.log(`   Migration processed (no new tables)`);
      }

      console.log(''); // Empty line between migrations
    }

    const expectedTables = new Set(Array.from(expectedColumnsByTable.keys()));

    if (dropLegacyColumns) {
      await removeLegacyColumns(sql, expectedColumnsByTable, dbSchema);
      await removeLegacyTables(sql, expectedTables, dbSchema);
    } else {
      console.log('\n⏭️  Skipping legacy column/table reconciliation (DRIZZLE_DROP_LEGACY_COLUMNS=false)');
    }

    // Apply triggers and constraints from schema files (if any)
    // This ensures constraints are applied even if they weren't in migration files
    let schemaTriggersSQL = getTriggersAndConstraintsSQL();
    // Replace ${schemaName} placeholders with actual schema name
    schemaTriggersSQL = schemaTriggersSQL.replace(/\\?\$\{schemaName\}/g, dbSchema);
    if (schemaTriggersSQL.trim()) {
      const sqlSources = schemaTriggersSQL.split('\n\n').filter(s => s.trim()).length;
      console.log(`\n🔧 Applying triggers and constraints from schema files...`);
      console.log(`   Found SQL from ${sqlSources} source(s) in ${schemaFolder}`);

      // Show what will be applied (first 200 chars of each SQL block)
      const sqlBlocks = schemaTriggersSQL.split('\n\n').filter(s => s.trim());
      sqlBlocks.forEach((block, idx) => {
        const preview = block.split('\n').slice(0, 2).join(' ').substring(0, 100);
        console.log(`   [${idx + 1}] ${preview}...`);
      });

      try {
        await sql.unsafe(schemaTriggersSQL);
        console.log('✅ Triggers and constraints from schema files applied successfully');
      } catch (error: any) {
        const isNonCriticalError =
          error?.code === '42710' || // duplicate_object
          error?.code === '42P07' || // duplicate_table
          error?.code === '23505' || // unique_violation
          error?.message?.includes('already exists') ||
          error?.message?.includes('duplicate') ||
          error?.severity === 'NOTICE';

        if (isNonCriticalError) {
          console.log('ℹ️  Some triggers/constraints already exist in database (non-critical)');
          console.log('   This is normal if constraints were applied previously.');
        } else {
          console.error('❌ Error applying triggers/constraints from schema:', error?.message || error);
          // Don't throw - continue (constraints might have been applied before)
        }
      }

      // Verify constraints (optional)
      await verifyConstraints(sql);
    } else {
      console.log(`\nℹ️  No triggers/constraints found in schema files`);
      console.log(`   Checked folder: ${schemaFolder}`);
      if (specificSchemaFiles) {
        console.log(`   Looking for: ${specificSchemaFiles.join(', ')}`);
      } else {
        console.log(`   Looking for exported constants like: *TRIGGER*SQL, *CONSTRAINT*SQL, *FOREIGN*KEY*SQL, etc.`);
      }
    }

    // Final safety pass: ensure key timestamp columns are timestamptz (UTC-based)
    await ensureTimestampWithTimeZoneColumns(sql, dbSchema);
    await backfillTableRowsDerivedColumns(sql, dbSchema);

    console.log('\n✅ All migrations completed successfully!');
    if (currentRunStats) {
      console.log('\n📌 Migration summary');
      console.log(`   Files processed: ${currentRunStats.filesProcessed}`);
      console.log(`   New tables created: ${currentRunStats.newTablesCreated}`);
      console.log(`   Missing columns added: ${currentRunStats.addedColumns}`);
      console.log(`   Legacy columns dropped: ${currentRunStats.droppedLegacyColumns}`);
      console.log(`   Legacy tables dropped: ${currentRunStats.droppedLegacyTables}`);
      console.log(`   Backup operations: ${currentRunStats.backupOperations}`);
      console.log(`   Rows backed up: ${currentRunStats.backedUpRows}`);
      console.log(`   Safety backups: ${safetyBackupsEnabled ? 'enabled' : 'disabled'}`);
      console.log(`   Legacy reconciliation: ${dropLegacyColumns ? 'enabled' : 'disabled'}`);
    }

  } catch (error) {
    console.error('\n❌ Error running migrations:', error);
    throw error;
  } finally {
    await sql.end();
    console.log('🔌 Database connection closed');
    currentRunStats = null;
  }
}

// Run migrations
runMigrations()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
