/**
 * Admin Tables Schema
 * Admin users and sessions
 */

import { uuid, varchar, text, boolean, timestamp, index } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { createSchemaAwareTable } from '../schema-helper';

/**
 * User roles:
 * - super_admin: Can see all projects, manage all users
 * - admin: Can manage their own projects and teams
 * - member: Can only see assigned tasks (generic term, works for any industry)
 */
export const adminUsers = createSchemaAwareTable('admin_users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  // Unused: people sign in with email. The column is still required in the database,
  // so new rows get a random value. Drop it once no deployment reads it.
  username: varchar('username', { length: 100 }).notNull().unique()
    .$defaultFn(() => globalThis.crypto.randomUUID()),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  email: varchar('email', { length: 255 }).unique(),
  phone: varchar('phone', { length: 20 }),
  // Profile picture URL, refreshed on each Google sign-in
  avatarUrl: text('avatar_url'),
  // Global role determines base access level and which dashboard to show
  role: varchar('role', { length: 50 }).notNull().default('member'), // super_admin, admin, member
  isActive: boolean('is_active').notNull().default(true),
  // Retain identity for submission and task history after account deletion.
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  lastLogin: timestamp('last_login', { withTimezone: true }),
}, (table) => ({
  usernameIdx: index('idx_admin_users_username').on(table.username),
  emailIdx: index('idx_admin_users_email').on(table.email),
}));

export const adminSessions = createSchemaAwareTable('admin_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  adminUserId: uuid('admin_user_id').references(() => adminUsers.id, { onDelete: 'cascade' }),
  sessionToken: varchar('session_token', { length: 255 }).notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  ipAddress: varchar('ip_address', { length: 255 }),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  adminUserIdIdx: index('idx_admin_sessions_admin_user_id').on(table.adminUserId),
  sessionTokenIdx: index('idx_admin_sessions_session_token').on(table.sessionToken),
  expiresAtIdx: index('idx_admin_sessions_expires_at').on(table.expiresAt),
}));

export const adminRelations = relations(adminUsers, ({ many }) => ({
  sessions: many(adminSessions),
}));

export const adminSessionsRelations = relations(adminSessions, ({ one }) => ({
  adminUser: one(adminUsers, {
    fields: [adminSessions.adminUserId],
    references: [adminUsers.id],
  }),
}));

