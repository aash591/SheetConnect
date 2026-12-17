import { jsonb, timestamp, uuid } from 'drizzle-orm/pg-core';
import { createSchemaAwareTable } from '../schema-helper';
import { projects } from './projects';

export interface StoredSheetPermissionObject {
    objectID: string;
    unitID: string;
    objectType: number;
    name: string;
    shareOn?: boolean;
    shareRole?: number;
    shareScope?: number;
    scope?: { read?: number; edit?: number } | null;
    creator?: { userID: string; name: string; avatar?: string } | null;
    strategies?: Array<{ action: number; role: number }>;
    actions?: Array<{ action: number; allowed: boolean }>;
    collaborators?: Array<{
        id: string;
        role: number;
        subject?: { userID: string; name: string; avatar?: string } | null;
    }>;
}

/**
 * Persistent state used by Univer's authorization adapter.
 * This is intentionally separate from action/task permissions: it is read only
 * by spreadsheet endpoints and the Univer sheet client.
 */
export const sheetPermissionState = createSchemaAwareTable('sheet_permission_state', {
    projectId: uuid('project_id')
        .primaryKey()
        .references(() => projects.id, { onDelete: 'cascade' }),
    resources: jsonb('resources').$type<unknown[]>().notNull().default([]),
    objects: jsonb('objects').$type<StoredSheetPermissionObject[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
