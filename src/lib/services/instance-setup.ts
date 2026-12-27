import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { getDrizzleDB } from '@/lib/drizzle/db';
import { getSchemaName } from '@/lib/drizzle/schema-helper';
import { adminUsers, instanceSetup } from '@/lib/drizzle/schema';
import { hashPassword } from '@/lib/shared/auth/auth-utils';
import { seedExampleProject } from './example-project';

export async function isSetupRequired(): Promise<boolean> {
  const db = getDrizzleDB();
  const users = await db.select({ id: adminUsers.id }).from(adminUsers).limit(1);
  if (users.length) return false;

  const marker = await db.select({ id: instanceSetup.id }).from(instanceSetup).limit(1);
  return !marker.length;
}

export async function getSetupPageStatus(): Promise<'required' | 'complete' | 'unavailable'> {
  try {
    return await isSetupRequired() ? 'required' : 'complete';
  } catch (error) {
    console.warn('Could not check installation setup:', error);
    return 'unavailable';
  }
}

export async function createInitialAdmin(input: { name: string; email: string; password: string }): Promise<boolean> {
  // Hash outside the lock so other requests do not hold a transaction open
  // while waiting on bcrypt. The locked check below decides who can claim it.
  const passwordHash = await hashPassword(input.password);
  const db = getDrizzleDB();
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`sheetconnect:setup:${getSchemaName()}`}, 0))`);
    const marker = await tx.select({ id: instanceSetup.id }).from(instanceSetup).limit(1);
    const users = await tx.select({ id: adminUsers.id }).from(adminUsers).limit(1);
    if (marker.length || users.length) return false;
    const [admin] = await tx.insert(adminUsers).values({
      username: randomUUID(), name: input.name, email: input.email,
      passwordHash, role: 'super_admin', isActive: true,
    }).returning({ id: adminUsers.id });
    await tx.insert(instanceSetup).values({ id: 'initial-admin' });
    await seedExampleProject(tx, admin.id);
    return true;
  });
}
