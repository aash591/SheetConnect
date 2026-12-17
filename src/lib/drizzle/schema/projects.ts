/**
 * Projects Schema
 * Grouping for tables and workflows (e.g., "Wedding Season 2025")
 * Each project has an owner (the admin who created it)
 */

import { uuid, varchar, text, timestamp, index } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { createSchemaAwareTable } from '../schema-helper';
import { tables } from './tables';
import { adminUsers } from './admin';

export const projects = createSchemaAwareTable('projects', {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description'),
    // Owner is the admin who created this project
    ownerId: uuid('owner_id').references(() => adminUsers.id, { onDelete: 'set null' }),
    status: varchar('status', { length: 50 }).default('active'), // active, archived
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
    nameIdx: index('idx_projects_name').on(table.name),
    ownerIdx: index('idx_projects_owner').on(table.ownerId),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
    owner: one(adminUsers, {
        fields: [projects.ownerId],
        references: [adminUsers.id],
    }),
    tables: many(tables),
}));

