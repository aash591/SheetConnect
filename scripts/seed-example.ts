import * as dotenv from 'dotenv';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';

dotenv.config({ quiet: true });

async function main() {
  // Load environment before importing schema objects, which bind their schema
  // name at module initialization (also matters when running from source).
  const { resetConnection, getDrizzleDB } = await import('../src/lib/drizzle/db');
  const { adminUsers } = await import('../src/lib/drizzle/schema');
  const { seedExampleProjectForAdmin } = await import('../src/lib/services/example-project');
  try {
    const db = getDrizzleDB();
    const [admin] = await db.select({ id: adminUsers.id }).from(adminUsers)
      .where(and(eq(adminUsers.isActive, true), inArray(adminUsers.role, ['super_admin', 'admin'])))
      .orderBy(sql`CASE WHEN ${adminUsers.role} = 'super_admin' THEN 0 ELSE 1 END`, asc(adminUsers.createdAt)).limit(1);
    if (!admin) {
      console.log('Example project will be created after the first admin completes browser setup.');
      return;
    }
    console.log(await seedExampleProjectForAdmin(admin.id, { replaceExistingDemo: process.argv.includes('--replace-demo') }) ? 'Created the Clearview Field Service example: 20 requests, service catalog, 5 actions, 4 teams, and 5 charts.' : 'Example project skipped: workspace already populated or example already initialized.');
  } finally {
    await resetConnection();
  }
}

main().catch(error => { console.error('Could not initialize example project:', error); process.exitCode = 1; });
