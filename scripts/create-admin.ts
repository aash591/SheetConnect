/**
 * Interactive script to create a user, or change the role of an existing one.
 * Usage: npx tsx scripts/create-admin.ts
 *
 * Prompts for the email first.
 * - New email: asks for password (with confirmation), full name and role.
 * - Existing email: asks for a new role and a confirmation. Nothing else changes.
 *
 * Roles: super_admin, admin, member
 *
 * Database connection priority:
 * - DATABASE_URL / DRIZZLE_DATABASE_URL
 * - DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME
 */

import { randomUUID } from 'crypto';
import * as dotenv from 'dotenv';
import * as readline from 'readline';
import bcrypt from 'bcryptjs';
import postgres from 'postgres';
import { getSchemaName } from '../src/lib/drizzle/schema-helper';

dotenv.config({ path: '.env.local' });
dotenv.config();

const projectEnvironment = (process.env.PROJECT_ENVIRONMENT || 'DEVELOPMENT').toUpperCase();
const schemaName = getSchemaName();

const ROLES = [
  { value: 'super_admin', description: 'Full access to all projects, can manage all users' },
  { value: 'admin', description: 'Manages own projects, plus projects shared through teams' },
  { value: 'member', description: 'Access only through team membership' },
] as const;

type Role = (typeof ROLES)[number]['value'];

const DEFAULT_ROLE: Role = 'member';

function maskConnectionString(connectionString: string): string {
  return connectionString.replace(/:\/\/([^:]+):([^@]+)@/, '://$1:****@');
}

function getConnectionString(): string {
  const url = process.env.DATABASE_URL || process.env.DRIZZLE_DATABASE_URL;
  if (url) {
    return url;
  }

  const host = process.env.DB_HOST;
  const port = process.env.DB_PORT || '5432';
  const user = process.env.DB_USER || 'postgres';
  const password = process.env.DB_PASSWORD;
  const dbName = process.env.DB_NAME || 'postgres';
  const sslMode = process.env.DB_SSL === 'true' ? 'require' : 'disable';

  if (host && password) {
    return `postgresql://${user}:${password}@${host}:${port}/${dbName}?sslmode=${sslMode}`;
  }

  throw new Error(
    'Direct PostgreSQL connection is required. Set DATABASE_URL/DRIZZLE_DATABASE_URL or DB_HOST + DB_PASSWORD.'
  );
}

function createReadlineInterface(): readline.Interface {
  return readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
}

function question(rl: readline.Interface, query: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(query, resolve);
  });
}

function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

async function promptEmail(rl: readline.Interface): Promise<string> {
  while (true) {
    const email = (await question(rl, 'Email: ')).trim().toLowerCase();
    if (!email) {
      console.log('Error: Email cannot be empty. Please try again.\n');
      continue;
    }
    if (!isValidEmail(email)) {
      console.log('Error: Invalid email format. Please try again.\n');
      continue;
    }
    return email;
  }
}

async function promptPassword(rl: readline.Interface): Promise<string> {
  while (true) {
    const password = await question(rl, 'Password: ');
    if (password.length < 6) {
      console.log('Error: Password must be at least 6 characters long. Please try again.\n');
      continue;
    }

    const passwordConfirm = await question(rl, 'Confirm Password: ');
    if (password !== passwordConfirm) {
      console.log('Error: Passwords do not match. Please try again.\n');
      continue;
    }

    return password;
  }
}

async function promptName(rl: readline.Interface): Promise<string> {
  while (true) {
    const name = (await question(rl, 'Full Name: ')).trim();
    if (name) {
      return name;
    }
    console.log('Error: Name cannot be empty. Please try again.\n');
  }
}

/** With a fallback, an empty answer selects it. Without one, a choice is required. */
async function promptRole(rl: readline.Interface, fallback?: Role): Promise<Role> {
  console.log('\nAvailable roles:');
  ROLES.forEach((role, index) => {
    console.log(`${index + 1}. ${role.value} - ${role.description}`);
  });

  const fallbackNumber = ROLES.findIndex((role) => role.value === fallback) + 1;
  const hint = fallbackNumber > 0 ? `, default: ${fallbackNumber}` : '';

  while (true) {
    const choice = (await question(rl, `Select role (1-${ROLES.length}${hint}): `)).trim();
    if (!choice && fallback) {
      return fallback;
    }
    const selected = ROLES[Number(choice) - 1];
    if (selected) {
      return selected.value;
    }
    console.log(`Error: Invalid choice. Please enter a number from 1 to ${ROLES.length}.\n`);
  }
}

async function createAdmin() {
  const rl = createReadlineInterface();
  let client: postgres.Sql | null = null;

  try {
    console.log(`Database Schema: ${schemaName}`);
    console.log(`Environment: ${projectEnvironment}\n`);

    const connectionString = getConnectionString();
    console.log('Connecting to database...');
    console.log(`Connection: ${maskConnectionString(connectionString)}`);
    client = postgres(connectionString, { max: 1 });

    console.log('Checking if admin_users table exists in configured schema...');
    const tableCheck = await client`
      SELECT table_schema
      FROM information_schema.tables
      WHERE table_schema = ${schemaName}
      AND table_name = 'admin_users'
      LIMIT 1;
    `;

    if (tableCheck.length === 0) {
      throw new Error(
        `Table 'admin_users' not found in schema '${schemaName}'. Run npm run db:migrate first.`
      );
    }

    console.log(`Found table 'admin_users' in schema '${schemaName}'\n`);
    console.log('Create User or Change Role\n');

    const email = await promptEmail(rl);

    // Case-insensitive so an account stored with capital letters is still found.
    const existing = await client.unsafe(
      `SELECT id, name, role, is_active FROM "${schemaName}".admin_users WHERE lower(email) = $1`,
      [email]
    );

    if (existing.length > 1) {
      throw new Error(`More than one account matches "${email}". Fix the duplicates first.`);
    }

    if (existing.length === 1) {
      const account = existing[0];
      console.log('\nAn account with this email already exists:');
      console.log(`  Name: ${account.name}`);
      console.log(`  Role: ${account.role}`);
      console.log(`  Active: ${account.is_active}`);

      const newRole = await promptRole(rl);
      if (newRole === account.role) {
        console.log(`\nThe account already has the role '${newRole}'. Nothing changed.`);
        return;
      }

      const answer = await question(
        rl,
        `\nChange role from '${account.role}' to '${newRole}' in schema '${schemaName}' (${projectEnvironment})? (y/N): `
      );
      if (answer.trim().toLowerCase() !== 'y') {
        console.log('Cancelled. Nothing changed.');
        return;
      }

      const updated = await client.unsafe(
        `UPDATE "${schemaName}".admin_users SET role = $1, updated_at = now()
         WHERE id = $2
         RETURNING role`,
        [newRole, account.id]
      );

      if (updated.length === 0) {
        throw new Error('Failed to update the role');
      }

      console.log(`\nRole updated to '${updated[0].role}'. Password and name are unchanged.\n`);
      return;
    }

    console.log('\nNo account found. Creating a new user.\n');
    const password = await promptPassword(rl);
    const name = await promptName(rl);
    const role = await promptRole(rl, DEFAULT_ROLE);

    console.log(`\nCreating user with role: ${role}...`);
    console.log('Hashing password...');
    const passwordHash = await bcrypt.hash(password, 10);

    const newAdmin = await client.unsafe(
      `INSERT INTO "${schemaName}".admin_users (username, name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, $5, true)
       RETURNING id, name, email, role, is_active, created_at`,
      // The username column is unused but still required.
      [randomUUID(), name, email, passwordHash, role]
    );

    if (newAdmin.length === 0) {
      throw new Error('Failed to create user');
    }

    const admin = newAdmin[0];
    console.log('User created successfully.\n');
    console.log('User Details:');
    console.log(`  ID: ${admin.id}`);
    console.log(`  Name: ${admin.name}`);
    console.log(`  Email: ${admin.email}`);
    console.log(`  Role: ${admin.role}`);
    console.log(`  Active: ${admin.is_active}`);
    console.log(`  Created: ${admin.created_at}\n`);
  } finally {
    rl.close();
    if (client) {
      await client.end();
    }
  }
}

createAdmin().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`\nError creating or updating user: ${message}`);
  if (error instanceof Error && error.stack) {
    console.error(`\nStack trace:\n${error.stack}`);
  }
  process.exit(1);
});
