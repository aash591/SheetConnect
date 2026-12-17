/**
 * Teams Schema
 * Teams are project-specific groups of users
 * Each project auto-creates an "Admins" team when created
 * 
 * Team roles (in teamMembers):
 * - lead: Can manage team members
 * - member: Regular team member
 */

import { uuid, varchar, text, timestamp, index, unique, boolean, jsonb } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { createSchemaAwareTable } from '../schema-helper';
import { adminUsers } from './admin';
import { projects } from './projects';
import {
    TeamPermissions,
    TEAM_PERMISSION_DEFAULTS,
} from '@/lib/shared/permission-model';

export const teams = createSchemaAwareTable('teams', {
    id: uuid('id').primaryKey().defaultRandom(),
    // Project this team belongs to
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
    name: varchar('name', { length: 255 }).notNull(),
    description: text('description'),
    permissions: jsonb('permissions').$type<TeamPermissions>().notNull().default(TEAM_PERMISSION_DEFAULTS),
    // Default team (Admins) is created automatically with the project
    isDefault: boolean('is_default').default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
    // Team names must be unique within a project
    uniqueProjectTeamName: unique('unique_project_team_name').on(table.projectId, table.name),
    projectIdx: index('idx_teams_project').on(table.projectId),
}));

export const teamMembers = createSchemaAwareTable('team_members', {
    id: uuid('id').primaryKey().defaultRandom(),
    teamId: uuid('team_id').references(() => teams.id, { onDelete: 'cascade' }).notNull(),
    userId: uuid('user_id').references(() => adminUsers.id, { onDelete: 'cascade' }).notNull(),
    role: varchar('role', { length: 50 }).default('member'), // member, lead
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow(),
}, (table) => ({
    teamUserIdx: index('idx_team_members_team_user').on(table.teamId, table.userId),
    // Unique constraint: prevent same user from being added to same team twice
    uniqueTeamUser: unique('unique_team_members_team_user').on(table.teamId, table.userId),
}));

export const teamsRelations = relations(teams, ({ one, many }) => ({
    project: one(projects, {
        fields: [teams.projectId],
        references: [projects.id],
    }),
    members: many(teamMembers),
}));

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
    team: one(teams, {
        fields: [teamMembers.teamId],
        references: [teams.id],
    }),
    user: one(adminUsers, {
        fields: [teamMembers.userId],
        references: [adminUsers.id],
    }),
}));
