/**
 * Table Builder Service
 * Handles dynamic DDL operations for creating tables and columns
 */

import { sql } from 'drizzle-orm';
import { getDrizzleDB } from '../drizzle/db';
import { getSchemaName } from '../drizzle/schema-helper';
import {
  sanitizeColumnName as sanitizeSharedColumnName,
  sanitizeTableName as sanitizeSharedTableName,
} from '../shared/identifier-utils';

export function sanitizeColumnName(name: string): string {
  return sanitizeSharedColumnName(name);
}

export function sanitizeTableName(name: string): string {
  return sanitizeSharedTableName(name);
}

/**
 * Map question type to SQL data type
 */
export function mapQuestionTypeToSQL(
  questionType: string,
  options?: { min?: number; max?: number; maxLength?: number }
): string {
  switch (questionType) {
    case 'text':
      return 'TEXT';
    case 'textarea':
      return 'TEXT';
    case 'email':
      return 'VARCHAR(255)';
    case 'number':
      // Use NUMERIC for decimal support, INTEGER for whole numbers
      if (options?.min !== undefined || options?.max !== undefined) {
        return 'NUMERIC';
      }
      return 'INTEGER';
    case 'date':
      return 'TIMESTAMP WITH TIME ZONE';
    case 'select':
      return 'VARCHAR(50)';
    case 'multiselect':
      return 'TEXT[]';
    case 'url':
      return 'VARCHAR(500)';
    case 'relation':
      return 'UUID'; // Foreign keys are usually UUIDs in our system
    case 'image':
      return 'TEXT'; // Stores URL(s)
    case 'created_at':
      return 'TIMESTAMP WITH TIME ZONE';
    case 'updated_at':
      return 'TIMESTAMP WITH TIME ZONE';
    default:
      return 'TEXT';
  }
}

/**
 * Create a new table with standard columns (id, created_at, updated_at)
 */
export async function createTable(
  tableName: string,
  displayName: string,
  description?: string,
  schemaName?: string
): Promise<{ success: boolean; tableName: string; error?: string }> {
  try {
    const db = getDrizzleDB();
    const schema = schemaName || getSchemaName();
    const sanitizedTableName = sanitizeTableName(tableName);

    // Check if table already exists
    const checkTable = sql`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = ${schema}
        AND table_name = ${sanitizedTableName}
      )
    `;

    const [exists] = await db.execute(checkTable);
    if (exists && (exists as any).exists) {
      return {
        success: false,
        tableName: sanitizedTableName,
        error: `Table ${sanitizedTableName} already exists`,
      };
    }

    // Create table with standard columns using proper SQL identifiers
    const createTableSQL = sql`
      CREATE TABLE ${sql.identifier(schema)}.${sql.identifier(sanitizedTableName)} (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
      )
    `;

    await db.execute(createTableSQL);

    // Set table owner to postgres (required for Supabase RLS management)
    try {
      await db.execute(sql`ALTER TABLE ${sql.identifier(schema)}.${sql.identifier(sanitizedTableName)} OWNER TO postgres`);
    } catch (error) {
      // Log but don't fail - ownership might not be critical in all setups
      console.warn('Could not set table owner to postgres:', error);
    }

    // Create trigger for updated_at
    const triggerName = `update_${sanitizedTableName}_updated_at`;
    const createTriggerSQL = sql`
      CREATE TRIGGER ${sql.identifier(triggerName)}
      BEFORE UPDATE ON ${sql.identifier(schema)}.${sql.identifier(sanitizedTableName)}
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column()
    `;

    try {
      await db.execute(createTriggerSQL);
    } catch (error) {
      // Trigger function might not exist, that's okay
      console.warn('Could not create updated_at trigger:', error);
    }

    return {
      success: true,
      tableName: sanitizedTableName,
    };
  } catch (error) {
    console.error('Error creating table:', error);
    return {
      success: false,
      tableName: sanitizeTableName(tableName),
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Add a column to an existing table
 */
export async function addColumn(
  tableName: string,
  columnName: string,
  dataType: string,
  options?: {
    isNullable?: boolean;
    defaultValue?: string;
    isIndexed?: boolean;
    isUnique?: boolean;
    relationTable?: string; // Target table for Foreign Key
  },
  schemaName?: string
): Promise<{ success: boolean; columnName: string; error?: string }> {
  try {
    const db = getDrizzleDB();
    const schema = schemaName || getSchemaName();
    const sanitizedTableName = sanitizeTableName(tableName);
    const sanitizedColumnName = sanitizeColumnName(columnName);

    // Check if column already exists
    const checkColumn = sql`
      SELECT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = ${schema}
        AND table_name = ${sanitizedTableName}
        AND column_name = ${sanitizedColumnName}
      )
    `;

    const [exists] = await db.execute(checkColumn);
    if (exists && (exists as any).exists) {
      return {
        success: false,
        columnName: sanitizedColumnName,
        error: `Column ${sanitizedColumnName} already exists in table ${sanitizedTableName}`,
      };
    }

    // Build ALTER TABLE statement using proper SQL identifiers
    const quotedSchema = `"${schema}"`;
    const quotedTable = `"${sanitizedTableName}"`;
    const quotedColumn = `"${sanitizedColumnName}"`;

    // Build SQL statement parts
    let alterSQL = `ALTER TABLE ${quotedSchema}.${quotedTable} ADD COLUMN ${quotedColumn} ${dataType}`;

    // Add Foreign Key reference if it's a relation
    if (options?.relationTable) {
      const sanitizedRelationTable = sanitizeTableName(options.relationTable);
      alterSQL += ` REFERENCES ${quotedSchema}."${sanitizedRelationTable}"(id)`;
    }

    if (options?.isNullable === false) {
      alterSQL += ' NOT NULL';
    }

    if (options?.defaultValue !== undefined) {
      alterSQL += ` DEFAULT ${options.defaultValue}`;
    }

    await db.execute(sql.raw(alterSQL));

    // Create index if needed (Relations should always be indexed basically)
    if (options?.isIndexed || options?.relationTable) {
      const indexName = `idx_${sanitizedTableName}_${sanitizedColumnName}`;
      const createIndexSQL = sql`
        CREATE INDEX ${sql.identifier(indexName)}
        ON ${sql.identifier(schema)}.${sql.identifier(sanitizedTableName)}(${sql.identifier(sanitizedColumnName)})
      `;
      await db.execute(createIndexSQL);
    }

    // Create unique constraint if needed
    if (options?.isUnique) {
      const constraintName = `${sanitizedTableName}_${sanitizedColumnName}_unique`;
      const createUniqueSQL = sql`
        ALTER TABLE ${sql.identifier(schema)}.${sql.identifier(sanitizedTableName)}
        ADD CONSTRAINT ${sql.identifier(constraintName)} UNIQUE (${sql.identifier(sanitizedColumnName)})
      `;
      await db.execute(createUniqueSQL);
    }

    return {
      success: true,
      columnName: sanitizedColumnName,
    };
  } catch (error) {
    console.error('Error adding column:', error);
    return {
      success: false,
      columnName: sanitizeColumnName(columnName),
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Create an index on a column
 */
export async function createIndex(
  tableName: string,
  columnName: string,
  schemaName?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const db = getDrizzleDB();
    const schema = schemaName || getSchemaName();
    const sanitizedTableName = sanitizeTableName(tableName);
    const sanitizedColumnName = sanitizeColumnName(columnName);

    const indexName = `idx_${sanitizedTableName}_${sanitizedColumnName}`;
    const createIndexSQL = sql`
      CREATE INDEX IF NOT EXISTS ${sql.identifier(indexName)}
      ON ${sql.identifier(schema)}.${sql.identifier(sanitizedTableName)}(${sql.identifier(sanitizedColumnName)})
    `;

    await db.execute(createIndexSQL);

    return { success: true };
  } catch (error) {
    console.error('Error creating index:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}
