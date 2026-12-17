import { customType, pgSchema, pgTable } from 'drizzle-orm/pg-core';

/**
 * postgres-js already decodes json/jsonb values. Drizzle's built-in jsonb
 * mapper parses string results a second time, which turns JSON string values
 * such as phone numbers ("0123") into numbers. Keep the postgres-js decoded
 * value unchanged while retaining normal JSON serialization on writes.
 */
export const postgresJsJsonb = customType<{
  data: unknown;
  driverData: unknown;
}>({
  dataType() {
    return 'jsonb';
  },
  toDriver(value) {
    return JSON.stringify(value);
  },
  fromDriver(value) {
    return value;
  },
});

/**
 * Get schema name based on environment
 */
export function getSchemaName(): string {
  const projectEnvironment = (process.env.PROJECT_ENVIRONMENT || 'DEVELOPMENT').toUpperCase();
  const isProduction = projectEnvironment === 'PRODUCTION';
  
  return isProduction
    ? (process.env.DB_SCHEMA_NAME_PROD || 'public')
    : (process.env.DB_SCHEMA_NAME_DEV || 'public');
}

/**
 * Create a schema-aware table helper
 * Handles both custom schemas and 'public' schema
 */
export function createSchemaAwareTable<TColumns extends Record<string, any>>(
  name: string,
  columns: TColumns,
  extraConfig?: (table: any) => any
) {
  const schemaName = getSchemaName();
  const usePublicSchema = schemaName.toLowerCase() === 'public';
  
  if (usePublicSchema) {
    return pgTable(name, columns, extraConfig);
  } else {
    const customSchema = pgSchema(schemaName);
    return customSchema.table(name, columns, extraConfig);
  }
}
