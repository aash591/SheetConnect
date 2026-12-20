import { timestamp, varchar } from 'drizzle-orm/pg-core';
import { createSchemaAwareTable } from '../schema-helper';

// A durable marker prevents account deletion from reopening public setup.
export const instanceSetup = createSchemaAwareTable('instance_setup', {
  id: varchar('id', { length: 32 }).primaryKey(),
  completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
});

// Applied by the original migration script alongside other schema SQL exports.
export const INSTANCE_SETUP_SQL = `
INSERT INTO "\${schemaName}"."instance_setup" ("id")
SELECT 'initial-admin' WHERE EXISTS (SELECT 1 FROM "\${schemaName}"."admin_users")
ON CONFLICT DO NOTHING;
`;
