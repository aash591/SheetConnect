// Runs the real route handlers and migrations against an isolated PostgreSQL engine.
// No application database or credentials are used: node --test scripts/tests/user-deletion.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
const { drizzle } = require('drizzle-orm/pglite');
const { eq } = require('drizzle-orm');

process.env.PROJECT_ENVIRONMENT = 'DEVELOPMENT';
process.env.DB_SCHEMA_NAME_DEV = 'MARKETING_2';
const root = path.resolve(__dirname, '../..');
let db;
let actor;
const cache = new Map();
const mocks = {
  '@/lib/drizzle/db': { getDrizzleDB: () => db },
  '@/lib/shared/admin-auth': { requireAdminRoles: async () => ({ ok: true, user: actor }) },
  '@/lib/shared/security/security-headers': { applyAPISecurityHeaders: response => response },
  '@/lib/shared/auth/auth-utils': { hashPassword: async password => `hash:${password}` },
  '@/lib/shared/project-access': {
    getProjectIdFromTeamId: async teamId => {
      const { teams } = load(path.join(root, 'src/lib/drizzle/schema/index.ts'));
      const [team] = await db.select().from(teams).where(eq(teams.id, teamId));
      return team?.projectId;
    },
    requireProjectPermission: async () => ({ ok: true, user: actor }),
  },
  '@/lib/services/sheet-row-storage': { getHydratedTableRowById: async () => ({ data: {} }) },
};

// Compile local TypeScript without booting Next.js; database operations remain real.
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const compiledModule = { exports: {} };
  cache.set(file, compiledModule);
  const nativeRequire = createRequire(file);
  const localRequire = name => {
    if (mocks[name]) return mocks[name];
    if (!name.startsWith('@/') && !name.startsWith('.')) return nativeRequire(name);
    const base = name.startsWith('@/') ? path.join(root, 'src', name.slice(2)) : path.resolve(path.dirname(file), name);
    const resolved = [base, `${base}.ts`, path.join(base, 'index.ts')]
      .find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
    if (!resolved) return nativeRequire(name);
    return load(resolved);
  };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: file })(localRequire, compiledModule, compiledModule.exports);
  return compiledModule.exports;
}

test('user deletion preserves attribution and removes access atomically', async t => {
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec('CREATE SCHEMA "MARKETING_2"');
  // Generate from current models, just like Docker, without depending on a
  // developer's generated SQL files or connecting to their database.
  const migrationFixture = fs.mkdtempSync(path.join(tmpdir(), 'sheetconnect-user-deletion-'));
  t.after(() => {
    if (path.dirname(migrationFixture) !== path.resolve(tmpdir()) || !path.basename(migrationFixture).startsWith('sheetconnect-user-deletion-')) throw Error('Unexpected fixture directory');
    fs.rmSync(migrationFixture, { recursive: true, force: true });
  });
  const migrations = path.join(migrationFixture, 'migrations');
  const config = path.join(migrationFixture, 'drizzle.config.ts');
  fs.writeFileSync(config, `export default { dialect: 'postgresql', schema: './src/lib/drizzle/schema/index.ts', out: ${JSON.stringify(migrations.split(path.sep).join('/'))} };`);
  try {
    execFileSync(process.execPath, [path.join(root, 'node_modules/drizzle-kit/bin.cjs'), 'generate', `--config=${config}`], { cwd: root, stdio: 'pipe' });
  } catch (error) {
    throw new Error(`Test schema generation failed: ${error.stdout?.toString() || ''}${error.stderr?.toString() || ''}`);
  }
  for (const file of fs.readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
    await pg.exec(fs.readFileSync(path.join(migrations, file), 'utf8').replace(/CREATE SCHEMA /g, 'CREATE SCHEMA IF NOT EXISTS '));
  }
  db = drizzle(pg);
  const schema = load(path.join(root, 'src/lib/drizzle/schema/index.ts'));
  const { adminUsers, adminSessions, projects, tables, tableRows, teamMembers, teams, tasks, workflows, charts } = schema;
  const route = load(path.join(root, 'src/app/api/admin/admin-users/[id]/route.ts'));
  const list = load(path.join(root, 'src/app/api/admin/admin-users/route.ts'));
  const callDelete = id => route.DELETE({}, { params: Promise.resolve({ id }) });
  const one = async (table, id) => (await db.select().from(table).where(eq(table.id, id)))[0];

  async function fixture(role = 'member') {
    const [user, other] = await db.insert(adminUsers).values(['Deleted Submitter', 'Remaining User'].map((name, index) => ({
      name, email: `${randomUUID()}@example.com`, passwordHash: 'hash', role: index ? 'admin' : role,
    }))).returning();
    actor = other;
    const [project] = await db.insert(projects).values({ name: 'Project', ownerId: user.id }).returning();
    const [table] = await db.insert(tables).values({ projectId: project.id, tableName: randomUUID(), displayName: 'Sheet' }).returning();
    const [row] = await db.insert(tableRows).values({
      tableId: table.id, createdBy: user.id, submittedByLatest: user.id,
      assignedTo: user.id, submittedAtLatest: new Date('2026-01-01T00:00:00Z'),
    }).returning();
    const [team] = await db.insert(teams).values({ projectId: project.id, name: 'Team' }).returning();
    await db.insert(teamMembers).values({ teamId: team.id, userId: user.id });
    await db.insert(adminSessions).values({ adminUserId: user.id, sessionToken: randomUUID(), expiresAt: new Date('2030-01-01') });
    const config = { assignments: { memberIds: [user.id, other.id], teamIds: [team.id] }, fields: [{ columnId: 'kept' }] };
    const [workflow] = await db.insert(workflows).values({ name: 'Action', projectId: project.id, tableId: table.id, formConfig: config }).returning();
    const [chart] = await db.insert(charts).values({ name: 'Chart', chartType: 'bar', projectId: project.id, config }).returning();
    const taskRows = await db.insert(tasks).values(['pending', 'in_progress', 'overdue', 'completed', 'skipped', 'cancelled'].map((status, index) => ({
      rowId: row.id, projectId: project.id, tableId: table.id,
      assignedTo: user.id, createdBy: user.id, status, taskNotes: `Note ${index}`,
      completionData: { submittedBy: user.id, answer: index },
      completedAt: status === 'completed' ? new Date('2026-01-01T00:00:00Z') : null,
    }))).returning();
    return { user, other, project, table, row, team, workflow, chart, taskRows, config };
  }

  await t.test('retains submitter, submissions and completed tasks; cleans only access and assignments', async () => {
    const f = await fixture();
    assert.equal((await callDelete(f.user.id)).status, 200);
    const deleted = await one(adminUsers, f.user.id);
    assert.equal(deleted.isActive, false);
    assert.ok(deleted.deletedAt);
    assert.equal(deleted.name, f.user.name);
    assert.deepEqual(await one(tableRows, f.row.id), f.row);
    assert.deepEqual(await one(projects, f.project.id), f.project);
    assert.equal((await db.select().from(adminSessions).where(eq(adminSessions.adminUserId, f.user.id))).length, 0);
    assert.equal((await db.select().from(teamMembers).where(eq(teamMembers.userId, f.user.id))).length, 0);
    for (const before of f.taskRows) {
      const after = await one(tasks, before.id);
      if (['pending', 'in_progress', 'overdue'].includes(before.status)) {
        assert.equal(after.status, 'cancelled');
        assert.deepEqual({ ...after, status: before.status, updatedAt: before.updatedAt }, before);
      } else assert.deepEqual(after, before);
    }
    const expectedConfig = { ...f.config, assignments: { ...f.config.assignments, memberIds: [f.other.id] } };
    assert.deepEqual((await one(workflows, f.workflow.id)).formConfig, expectedConfig);
    assert.deepEqual((await one(charts, f.chart.id)).config, expectedConfig);
    const response = await list.GET(new Request('http://localhost/api/admin/admin-users?limit=100'));
    const body = await response.json();
    assert.equal(body.data.some(user => user.id === f.user.id), false);
    assert.equal(body.pagination.totalCount, body.data.length);
    assert.equal((await callDelete(f.user.id)).status, 404);
    const edit = await route.PUT({ json: async () => ({ name: 'Changed', email: 'changed@example.com' }) }, { params: Promise.resolve({ id: f.user.id }) });
    assert.equal(edit.status, 404);
  });

  await t.test('self deletion and deleting a super admin remain blocked', async () => {
    const f = await fixture('super_admin');
    assert.equal((await callDelete(f.other.id)).status, 400);
    assert.equal((await callDelete(f.user.id)).status, 403);
    assert.equal((await one(adminUsers, f.user.id)).isActive, true);
  });

  await t.test('a removed email restores the same identity and reconnects project history', async () => {
    const f = await fixture();
    const create = () => list.POST({ json: async () => ({
      name: 'New Account', email: ` ${f.user.email.toUpperCase()} `, password: 'new-password',
    }) });
    assert.equal((await callDelete(f.user.id)).status, 200);
    const response = await create();
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.data.id, f.user.id);
    assert.equal(body.data.email, f.user.email);
    assert.equal(body.data.is_active, true);
    assert.equal((await one(adminUsers, body.data.id)).deletedAt, null);
    const restored = await one(adminUsers, f.user.id);
    assert.equal(restored.name, 'New Account');
    assert.equal(restored.role, 'member');
    assert.equal(restored.passwordHash, 'hash:new-password');
    assert.equal(restored.lastLogin, null);
    assert.equal(restored.createdAt.getTime(), f.user.createdAt.getTime());
    assert.equal((await db.select().from(adminSessions).where(eq(adminSessions.adminUserId, f.user.id))).length, 0);
    assert.equal((await db.select().from(teamMembers).where(eq(teamMembers.userId, f.user.id))).length, 0);
    // Explicitly add the restored user back to the project's team.
    await db.insert(teamMembers).values({ teamId: f.team.id, userId: body.data.id });
    const [history] = await db.select({
      userId: adminUsers.id, rowId: tableRows.id, name: adminUsers.name,
    }).from(teamMembers)
      .innerJoin(adminUsers, eq(teamMembers.userId, adminUsers.id))
      .innerJoin(tableRows, eq(tableRows.submittedByLatest, adminUsers.id))
      .where(eq(teamMembers.teamId, f.team.id));
    assert.deepEqual(history, { userId: body.data.id, rowId: f.row.id, name: 'New Account' });
    assert.deepEqual(await one(tableRows, f.row.id), f.row);
    assert.deepEqual(await one(tasks, f.taskRows[3].id), f.taskRows[3]);
    assert.equal((await create()).status, 400);
    // Deactivation alone must continue to reserve an account's email.
    await db.update(adminUsers).set({ isActive: false }).where(eq(adminUsers.id, body.data.id));
    assert.equal((await create()).status, 400);
    // The restored account can itself be deleted and restored again.
    assert.equal((await callDelete(body.data.id)).status, 200);
    assert.equal((await create()).status, 200);
  });

  await t.test('only a super admin can restore a removed super admin identity', async () => {
    const f = await fixture('super_admin');
    actor = { ...f.other, role: 'super_admin' };
    assert.equal((await callDelete(f.user.id)).status, 200);
    actor = f.other;
    const create = () => list.POST({ json: async () => ({
      name: 'Restored', email: f.user.email, password: 'new-password', role: 'member',
    }) });
    assert.equal((await create()).status, 403);
    assert.ok((await one(adminUsers, f.user.id)).deletedAt);
    actor = { ...f.other, role: 'super_admin' };
    const response = await create();
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.id, f.user.id);
  });

  await t.test('stale workflow assignments still create tasks for remaining active users', async () => {
    const f = await fixture();
    assert.equal((await callDelete(f.user.id)).status, 200);
    // Reproduce a stale client saving the old configuration, including an ID
    // from a user that was hard-deleted by an older version of the application.
    await db.update(workflows).set({ formConfig: {
      ...f.config, trigger: { type: 'row_created' },
      assignments: { memberIds: [f.user.id, f.other.id, randomUUID()], teamIds: [] },
    } }).where(eq(workflows.id, f.workflow.id));
    const trigger = load(path.join(root, 'src/lib/services/workflow-trigger-service.ts'));
    await trigger.runWorkflowTriggersForRowCreated({ tableId: f.table.id, rowId: f.row.id });
    const newTasks = await db.select().from(tasks).where(eq(tasks.workflowId, f.workflow.id));
    assert.equal(newTasks.length, 1);
    assert.equal(newTasks[0].assignedTo, f.other.id);
    assert.equal(newTasks[0].status, 'pending');
    assert.deepEqual(await one(tasks, f.taskRows[3].id), f.taskRows[3]);
  });

  await t.test('joining a second assigned team inherits open tasks once and preserves teammate progress', async () => {
    const f = await fixture();
    const [secondTeam] = await db.insert(teams).values({ projectId: f.project.id, name: 'Second team' }).returning();
    await db.update(workflows).set({ formConfig: {
      ...f.config, assignments: { memberIds: [], teamIds: [f.team.id, secondTeam.id] },
    } }).where(eq(workflows.id, f.workflow.id));
    // Existing trigger tasks reference only the first team, even for multi-team workflows.
    const source = [];
    for (const status of ['pending', 'in_progress', 'overdue', 'completed', 'skipped', 'cancelled']) {
      const [row] = await db.insert(tableRows).values({ tableId: f.table.id }).returning();
      const [task] = await db.insert(tasks).values({
        rowId: row.id, workflowId: f.workflow.id, projectId: f.project.id, tableId: f.table.id,
        assignedTo: f.user.id, assignedTeamId: f.team.id, status,
        dueDate: new Date('2026-01-01'), priority: 'high', title: status,
        taskNotes: 'Private progress', completionData: { answer: 'Private answer' },
      }).returning();
      source.push(task);
    }
    const members = load(path.join(root, 'src/app/api/admin/teams/[teamId]/members/route.ts'));
    const response = await members.POST({ json: async () => ({ userId: f.other.id }) }, {
      params: Promise.resolve({ teamId: secondTeam.id }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).syncedTasks, 3);
    const inherited = await db.select().from(tasks).where(eq(tasks.assignedTo, f.other.id));
    assert.equal(inherited.length, 3);
    assert.deepEqual(inherited.map(task => task.title).sort(), ['in_progress', 'overdue', 'pending']);
    for (const task of inherited) {
      assert.equal(task.assignedTeamId, secondTeam.id);
      assert.equal(task.status, 'pending');
      assert.equal(task.priority, 'high');
      assert.equal(task.dueDate.toISOString(), '2026-01-01T00:00:00.000Z');
      assert.equal(task.taskNotes, null);
      assert.equal(task.completionData, null);
    }
    for (const task of source) assert.deepEqual(await one(tasks, task.id), task);
    // Repeated synchronization preserves a member's completed work and adds no duplicates.
    await db.update(tasks).set({ status: 'completed', completionData: { answer: 'Done' } })
      .where(eq(tasks.id, inherited[0].id));
    const completed = await one(tasks, inherited[0].id);
    const trigger = load(path.join(root, 'src/lib/services/workflow-trigger-service.ts'));
    assert.equal(await trigger.syncOpenTeamTasksForMember({
      projectId: f.project.id, teamId: secondTeam.id, userId: f.other.id,
    }), 0);
    assert.deepEqual(await one(tasks, completed.id), completed);
  });

  await t.test('task inheritance failure rolls back team membership and can be retried', async () => {
    const f = await fixture();
    await db.insert(tasks).values({
      rowId: f.row.id, workflowId: f.workflow.id, projectId: f.project.id, tableId: f.table.id,
      assignedTo: f.user.id, assignedTeamId: f.team.id, status: 'pending',
    });
    const members = load(path.join(root, 'src/app/api/admin/teams/[teamId]/members/route.ts'));
    const join = () => members.POST({ json: async () => ({ userId: f.other.id }) }, {
      params: Promise.resolve({ teamId: f.team.id }),
    });
    await pg.exec(`CREATE FUNCTION "MARKETING_2".reject_task_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'simulated task sync failure'; END $$;
      CREATE TRIGGER reject_task_insert BEFORE INSERT ON "MARKETING_2".tasks
      FOR EACH ROW EXECUTE FUNCTION "MARKETING_2".reject_task_insert();`);
    const originalError = console.error;
    console.error = () => {};
    try { assert.equal((await join()).status, 500); }
    finally {
      console.error = originalError;
      await pg.exec('DROP TRIGGER reject_task_insert ON "MARKETING_2".tasks');
    }
    assert.equal((await db.select().from(teamMembers).where(eq(teamMembers.userId, f.other.id))).length, 0);
    assert.equal((await db.select().from(tasks).where(eq(tasks.assignedTo, f.other.id))).length, 0);
    const response = await join();
    assert.equal(response.status, 200);
    assert.equal((await response.json()).syncedTasks, 1);
  });

  await t.test('saving an already re-added member restores cancelled work and fills missing tasks', async () => {
    const f = await fixture();
    const memberRoute = load(path.join(root, 'src/app/api/admin/teams/[teamId]/members/[memberId]/route.ts'));
    const rows = await db.insert(tableRows).values(Array.from({ length: 5 }, () => ({
      tableId: f.table.id,
    }))).returning();
    const inputs = rows.map(row => ({
      rowId: row.id, workflowId: f.workflow.id, projectId: f.project.id, tableId: f.table.id,
      assignedTeamId: f.team.id,
    }));
    const [cancelled, stillClosed, completed, skipped] = await db.insert(tasks).values([
      { ...inputs[0], assignedTo: f.user.id, status: 'in_progress' },
      { ...inputs[1], assignedTo: f.user.id, status: 'pending' },
      { ...inputs[2], assignedTo: f.user.id, status: 'completed' },
      { ...inputs[3], assignedTo: f.user.id, status: 'skipped', completionData: { resolvedVia: 'sheet' } },
    ]).returning();
    const dueDate = new Date('2026-02-01');
    await db.insert(tasks).values([inputs[0], ...inputs.slice(2)].map(input => ({
      ...input, assignedTo: f.other.id, status: 'pending', dueDate,
    })));
    assert.equal((await callDelete(f.user.id)).status, 200);
    assert.equal((await one(tasks, cancelled.id)).status, 'cancelled');
    assert.equal((await list.POST({ json: async () => ({
      name: f.user.name, email: f.user.email, password: 'new-password',
    }) })).status, 200);
    // Mimic a member who joined before the task sync handled cancellations.
    const [membership] = await db.insert(teamMembers).values({ teamId: f.team.id, userId: f.user.id }).returning();
    const save = () => memberRoute.PUT({ json: async () => ({ role: 'member' }) }, {
      params: Promise.resolve({ teamId: f.team.id, memberId: membership.id }),
    });
    const result = await save();
    assert.equal(result.status, 200);
    assert.equal((await result.json()).syncedTasks, 2);
    const reopened = await one(tasks, cancelled.id);
    assert.equal(reopened.status, 'pending');
    assert.deepEqual(reopened.dueDate, dueDate);
    assert.equal((await one(tasks, stillClosed.id)).status, 'cancelled');
    assert.deepEqual(await one(tasks, completed.id), completed);
    assert.deepEqual(await one(tasks, skipped.id), skipped);
    assert.equal((await (await save()).json()).syncedTasks, 0);

    // Rebuild must recover these same assignments even when the current sheet
    // row would not trigger a new task. The teammate's open task is the evidence.
    await db.update(tasks).set({ status: 'cancelled' }).where(eq(tasks.id, reopened.id));
    const [newAssignment] = await db.select().from(tasks).where(eq(tasks.rowId, rows[4].id))
      .then(results => results.filter(task => task.assignedTo === f.user.id));
    await db.delete(tasks).where(eq(tasks.id, newAssignment.id));
    const trigger = load(path.join(root, 'src/lib/services/workflow-trigger-service.ts'));
    const rebuild = () => trigger.rebuildProjectTasksFromActions({ projectId: f.project.id, fallbackUserId: f.other.id });
    assert.equal((await rebuild()).createdTasks, 2);
    assert.equal((await one(tasks, reopened.id)).status, 'pending');
    assert.equal((await one(tasks, stillClosed.id)).status, 'cancelled');
    assert.deepEqual(await one(tasks, completed.id), completed);
    assert.deepEqual(await one(tasks, skipped.id), skipped);
    assert.equal((await rebuild()).createdTasks, 0);
  });

  await t.test('a cleanup failure rolls back the entire deletion', async () => {
    const f = await fixture();
    await pg.exec(`CREATE FUNCTION "MARKETING_2".reject_chart_update() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'simulated cleanup failure'; END $$;
      CREATE TRIGGER reject_update BEFORE UPDATE ON "MARKETING_2".charts
      FOR EACH ROW EXECUTE FUNCTION "MARKETING_2".reject_chart_update();`);
    const originalError = console.error;
    console.error = () => {};
    try { assert.equal((await callDelete(f.user.id)).status, 500); }
    finally {
      console.error = originalError;
      await pg.exec('DROP TRIGGER reject_update ON "MARKETING_2".charts');
    }
    assert.deepEqual(await one(adminUsers, f.user.id), f.user);
    assert.equal((await db.select().from(adminSessions).where(eq(adminSessions.adminUserId, f.user.id))).length, 1);
    assert.equal((await db.select().from(teamMembers).where(eq(teamMembers.userId, f.user.id))).length, 1);
    assert.deepEqual((await one(workflows, f.workflow.id)).formConfig, f.config);
    assert.deepEqual(await one(tasks, f.taskRows[0].id), f.taskRows[0]);
  });
});
