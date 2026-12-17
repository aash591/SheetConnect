/**
 * Tasks Schema
 * Stores task assignments for table rows, created via workflows
 */

import { uuid, varchar, text, jsonb, timestamp, integer, index, unique } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { createSchemaAwareTable } from '../schema-helper';
import { tableRows } from './table-rows';
import { workflows } from './workflows';
import { projects } from './projects';
import { tables } from './tables';
import { teams } from './teams';
import { adminUsers } from './admin';

export const tasks = createSchemaAwareTable('tasks', {
  id: uuid('id').primaryKey().defaultRandom(),

  // Core Links
  rowId: uuid('row_id')
    .references(() => tableRows.id, { onDelete: 'cascade' })
    .notNull(),
  workflowId: uuid('workflow_id').references(() => workflows.id, { onDelete: 'set null' }),
  projectId: uuid('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .notNull(),
  tableId: uuid('table_id')
    .references(() => tables.id, { onDelete: 'cascade' })
    .notNull(),

  // Assignment (individual user gets the task)
  assignedTo: uuid('assigned_to')
    .references(() => adminUsers.id, { onDelete: 'cascade' })
    .notNull(),
  assignedTeamId: uuid('assigned_team_id').references(() => teams.id, { onDelete: 'set null' }), // Original team

  // Task Status & Lifecycle
  status: varchar('status', { length: 50 }).default('pending'), // pending, in_progress, completed, cancelled, skipped, overdue
  priority: varchar('priority', { length: 20 }).default('normal'), // low, normal, high, urgent

  // Dates & Timing
  dueDate: timestamp('due_date', { withTimezone: true }),
  startedAt: timestamp('started_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  snoozedUntil: timestamp('snoozed_until', { withTimezone: true }), // If user defers task

  // Task Display
  title: varchar('title', { length: 255 }), // e.g., "Call Rahul Kumar" (from row data)
  displayData: jsonb('display_data'), // Key fields to show on task card (name, phone, etc.)

  // Task-specific data
  taskNotes: text('task_notes'), // Notes added by user working on task
  completionData: jsonb('completion_data'), // Data filled when task completed

  // Workflow Stage
  stageNumber: integer('stage_number'), // Which stage in workflow (1, 2, 3...)

  // Tracking
  createdBy: uuid('created_by').references(() => adminUsers.id, { onDelete: 'set null' }), // Who created (system or user)
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  assignedToIdx: index('idx_tasks_assigned_to').on(table.assignedTo),
  assignedToStatusCreatedAtIdIdx: index('idx_tasks_assigned_to_status_created_at_id').on(
    table.assignedTo,
    table.status,
    table.createdAt,
    table.id,
  ),
  assignedToProjectStatusCreatedAtIdIdx: index('idx_tasks_assigned_to_project_status_created_at_id').on(
    table.assignedTo,
    table.projectId,
    table.status,
    table.createdAt,
    table.id,
  ),
  rowIdIdx: index('idx_tasks_row_id').on(table.rowId),
  statusIdx: index('idx_tasks_status').on(table.status),
  dueDateIdx: index('idx_tasks_due_date').on(table.dueDate),
  projectIdIdx: index('idx_tasks_project_id').on(table.projectId),
  workflowIdIdx: index('idx_tasks_workflow_id').on(table.workflowId),
  // Unique constraint: one task per user per row per workflow
  uniqueRowUserWorkflow: unique('unique_row_user_workflow').on(table.rowId, table.assignedTo, table.workflowId),
}));

export const tasksRelations = relations(tasks, ({ one }) => ({
  row: one(tableRows, {
    fields: [tasks.rowId],
    references: [tableRows.id],
  }),
  workflow: one(workflows, {
    fields: [tasks.workflowId],
    references: [workflows.id],
  }),
  project: one(projects, {
    fields: [tasks.projectId],
    references: [projects.id],
  }),
  table: one(tables, {
    fields: [tasks.tableId],
    references: [tables.id],
  }),
  assignedUser: one(adminUsers, {
    fields: [tasks.assignedTo],
    references: [adminUsers.id],
  }),
  assignedTeam: one(teams, {
    fields: [tasks.assignedTeamId],
    references: [teams.id],
  }),
  creator: one(adminUsers, {
    fields: [tasks.createdBy],
    references: [adminUsers.id],
  }),
}));

// TypeScript types
export type Task = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;
