/**
 * Workflows Schema
 * Defines how users interact with tables (forms, tasks, assignments)
 */

import { uuid, varchar, jsonb, boolean, timestamp, integer } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { createSchemaAwareTable } from '../schema-helper';
import { tables } from './tables';
import { projects } from './projects';
import { teams } from './teams';

export const workflows = createSchemaAwareTable('workflows', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
  tableId: uuid('table_id').references(() => tables.id, { onDelete: 'cascade' }),
  assignedTeamId: uuid('assigned_team_id').references(() => teams.id), // Team that owns this workflow

  name: varchar('name', { length: 255 }).notNull(),
  description: varchar('description', { length: 500 }),

  stageNumber: integer('stage_number').default(1), // For ordering stages in the UI

  // Permissions
  canCreate: boolean('can_create').default(false),
  canRead: boolean('can_read').default(true),
  canUpdate: boolean('can_update').default(false),
  canDelete: boolean('can_delete').default(false),

  // Form Configuration (which columns to show, order, labels)
  formConfig: jsonb('form_config'),
  /* Expected format: 
     { 
       fields: [{ columnId: 'xyz', label: 'Phone', required: true, hidden: false }],
       layout: 'single_column' 
     } 
  */

  isActive: boolean('is_active').default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const workflowsRelations = relations(workflows, ({ one }) => ({
  project: one(projects, {
    fields: [workflows.projectId],
    references: [projects.id],
  }),
  table: one(tables, {
    fields: [workflows.tableId],
    references: [tables.id],
  }),
  assignedTeam: one(teams, {
    fields: [workflows.assignedTeamId],
    references: [teams.id],
  }),
}));
