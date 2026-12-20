// Build first: docker compose build
// Each run owns and removes its temporary containers, network and volumes.
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { randomUUID, createHash } = require('node:crypto');
const image = process.argv[2] || 'sheetconnect:local';
const name = `sheetconnect-test-${randomUUID().slice(0, 8)}`;
const password = randomUUID() + ':@/?#';
const adminPassword = 'Abc123';
const database = 'customer_workspace';
const user = 'workspace_owner';
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 120000 });
const env = ['--network', name, '-e', 'DB_HOST=postgres', '-e', `DB_USER=${user}`, '-e', `DB_PASSWORD=${password}`, '-e', `DB_NAME=${database}`, '-e', 'PROJECT_ENVIRONMENT=PRODUCTION', '-e', 'DB_SCHEMA_NAME_PROD=public', '-e', 'ADMIN_MAX_LOGIN_ATTEMPTS=20'];
const sql = query => docker('exec', name, 'psql', '-U', user, '-d', database, '-Atc', query).trim();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const config = ['-v', `${name}-config:/app/config`];
const app = `${name}-app`;
const replica = `${name}-replica`;
const failed = `${name}-failed`;
let base;

async function waitFor(check, description) {
  for (let i = 0; i < 80; i++) {
    try { if (await check()) return; } catch { /* Service is still starting. */ }
    await pause(500);
  }
  throw new Error(`Timed out: ${description}`);
}
function start(container, extra = []) {
  docker('run', '-d', '--name', container, '-p', '127.0.0.1::3000', ...env, ...config, ...extra, image);
  return `http://127.0.0.1:${docker('port', container, '3000').trim().split(':').pop()}`;
}
async function ready(url) {
  await waitFor(async () => (await fetch(url + '/api/setup', { signal: AbortSignal.timeout(2000) })).ok, 'app startup and migrations');
}
const secretHash = () => createHash('sha256').update(docker('exec', app, 'cat', '/app/config/jwt-secret')).digest('hex');

async function createAdminCLI() {
  const answers = [[/Email: /, 'cli-test@example.com'], [/Password: /, password], [/Confirm Password: /i, password], [/Full Name: /, 'CLI Test'], [/Select role \(/, '1']];
  await new Promise((resolve, reject) => {
    const child = spawn('docker', ['run', '--rm', '-i', '--name', `${name}-cli`, ...env, '-e', 'DB_SCHEMA_NAME_PROD=container_test', image, 'create-admin']);
    let output = '', next = 0;
    const timer = setTimeout(() => { child.kill(); reject(new Error('Admin prompt timed out')); }, 30000);
    child.stdout.on('data', data => {
      output += data;
      if (next < answers.length && answers[next][0].test(output)) {
        child.stdin.write(`${answers[next++][1]}\n`); output = '';
      }
    });
    child.stderr.on('data', data => { output += data; });
    child.on('error', reject);
    child.on('exit', code => {
      clearTimeout(timer);
      code === 0 && next === answers.length ? resolve() : reject(new Error(`CLI admin creation failed: ${output}`));
    });
  });
}

async function main() {
  try {
    assert.match(docker('run', '--rm', image, '--help'), /migrate/);
    assert.match(docker('run', '--rm', image, 'generate-jwt-secret'), /JWT_SECRET="[A-Za-z0-9+/=]{80,}"/);
    docker('network', 'create', name);
    docker('run', '-d', '--name', name, '--network', name, '--network-alias', 'postgres', '-e', `POSTGRES_PASSWORD=${password}`, '-e', `POSTGRES_DB=${database}`, '-e', `POSTGRES_USER=${user}`, 'postgres:16-alpine');
    await waitFor(() => { docker('exec', name, 'pg_isready', '-U', user, '-d', database); return true; }, 'PostgreSQL');
    base = start(app);
    const replicaUrl = start(replica, ['-e', `DATABASE_URL=postgresql://${user}:${encodeURIComponent(password)}@postgres:5432/${database}?sslmode=disable`, '-e', 'DB_NAME=ignored_when_url_is_set']);
    await Promise.all([ready(base), ready(replicaUrl)]);
    assert.equal(sql("SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('_sheetconnect_sql_migrations','_sheetconnect_migrations')"), '0', 'Original migration approach creates no numbered-history layer');
    const startupLogs = docker('logs', app) + docker('logs', replica);
    assert.equal((startupLogs.match(/Database migrations completed successfully/g) || []).length, 2, 'Both replicas reconcile successfully');
    assert.equal(sql("SELECT count(*) FROM information_schema.schemata WHERE schema_name='sheetconnect_demo'"), '0');
    const initialSecret = secretHash();
    assert.deepEqual(await (await fetch(base + '/api/setup')).json(), { setupRequired: true });
    const loginPage = await fetch(base + '/login', { redirect: 'manual' });
    assert.equal(loginPage.status, 307);
    assert.match(loginPage.headers.get('location'), /\/setup$/);
    assert.match(await (await fetch(base + '/setup')).text(), /Create admin account/);
    assert.equal((await fetch(base + '/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
    const csrfResponse = await fetch(base + '/api/admin/auth/csrf-token');
    const csrf = (await csrfResponse.json()).csrfToken;
    const headers = { 'Content-Type': 'application/json', 'x-csrf-token': csrf, cookie: csrfResponse.headers.get('set-cookie').split(';')[0] };
    const payload = { name: 'First Admin', email: 'first@example.com', password: adminPassword };
    for (const invalidPassword of ['Ab123', 'abc123', 'ABC123', 'Abcdef']) {
      const invalid = await fetch(base + '/api/setup', { method: 'POST', headers, body: JSON.stringify({ ...payload, password: invalidPassword }) });
      assert.equal(invalid.status, 400);
    }
    const attempts = await Promise.all([1, 2].map(() => fetch(base + '/api/setup', { method: 'POST', headers, body: JSON.stringify(payload) })));
    assert.deepEqual(attempts.map(r => r.status).sort(), [201, 409], 'Only one concurrent initial admin can be created');
    assert.equal(sql('SELECT count(*) FROM public.admin_users'), '1');
    assert.equal(sql("SELECT role FROM public.admin_users WHERE email='first@example.com'"), 'super_admin');
    const hash = sql("SELECT password_hash FROM public.admin_users WHERE email='first@example.com'");
    assert.ok(await require('bcryptjs').compare(adminPassword, hash));
    assert.equal(sql('SELECT count(*) FROM public.projects'), '1', 'Empty workspace gets one example project');
    assert.equal(sql('SELECT count(*) FROM public.table_rows'), '26');
    assert.equal(sql('SELECT count(*) FROM public.charts'), '5');
    assert.equal(sql('SELECT count(*) FROM public.workflows'), '5');
    assert.equal(sql('SELECT count(*) FROM public.tasks'), '60');
    assert.equal(sql('SELECT count(*) FROM public.team_members'), '4');
    assert.equal(sql('SELECT min(sort_key) FROM public.table_rows'), '1', 'Both example sheets have safe one-based row positions');
    assert.equal(sql("SELECT count(*) FROM public.tasks WHERE status='completed'"), '46', 'Example includes completed work history');
    assert.equal(sql("SELECT count(*) FROM public.tasks WHERE status IN ('pending','in_progress')"), '14');
    assert.equal(sql("SELECT count(*) FROM public.workflows WHERE form_config->>'publicAccess'='true' AND form_config->>'actionType'='form'"), '1', 'Service intake is available as a public form');
    assert.equal(sql("SELECT count(*) FROM public.workflows w, jsonb_array_elements(w.form_config->'fields') field WHERE field ? 'showIf'"), '2', 'Urgent access notes and replacement parts use conditional questions');

    assert.equal((await fetch(base + '/api/setup', { method: 'POST', headers, body: JSON.stringify(payload) })).status, 409);
    const signedIn = await fetch(base + '/api/admin/auth/login', { method: 'POST', headers, body: JSON.stringify({ email: payload.email, password: adminPassword }) });
    assert.equal(signedIn.status, 200, await signedIn.text());
    assert.match(signedIn.headers.get('set-cookie'), /admin_token=/);
    const sessionCookie = signedIn.headers.get('set-cookie').split(';')[0];
    const authenticated = { headers: { cookie: sessionCookie } };
    const assignedCharts = await fetch(base + '/api/admin/charts/assigned', authenticated);
    assert.equal(assignedCharts.status, 200);
    const chartList = (await assignedCharts.json()).data;
    assert.equal(chartList.length, 5, 'Example charts are assigned to the admin');
    for (const chart of chartList) {
      const aggregate = await fetch(base + `/api/admin/projects/${chart.projectId}/charts/data`, {
        method: 'POST', headers: { cookie: sessionCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...chart.config, chartId: chart.id, tableId: chart.tableId, chartType: chart.chartType }),
      });
      assert.equal(aggregate.status, 200);
      const result = await aggregate.json();
      assert.ok(result.data.length > 0 && result.data.every(item => item.value > 0), 'Seeded charts contain real aggregated values');
    }
    const assignedTasks = await fetch(base + '/api/admin/tasks/assigned', authenticated);
    assert.equal(assignedTasks.status, 200);
    assert.equal((await assignedTasks.json()).data.length, 14, 'Example tasks appear in the dashboard');
    docker('run', '--rm', ...env, image, 'seed-example');
    assert.equal(sql('SELECT count(*) FROM public.projects'), '1', 'Repeat seeding does not duplicate the example');
    sql("INSERT INTO public.projects (name) VALUES ('migration-preserves-data')");
    docker('rm', '-f', replica);
    docker('rm', '-f', app);
    base = start(app);
    await ready(base);
    assert.equal(secretHash(), initialSecret, 'Generated JWT secret persists across container recreation');
    assert.match(docker('logs', app), /Database migrations completed successfully/);
    assert.equal(sql("SELECT count(*) FROM public.projects WHERE name='migration-preserves-data'"), '1');
    assert.equal(sql('SELECT count(*) FROM public.projects'), '2', 'Startup preserves populated workspaces');
    const session = await fetch(base + '/api/admin/auth/me', { headers: { cookie: sessionCookie } });
    assert.equal(session.status, 200, 'Existing session survives container recreation');
    assert.equal((await (await fetch(base + '/api/setup')).json()).setupRequired, false);
    assert.equal((await fetch(base + '/setup', { redirect: 'manual' })).status, 307);
    docker('run', '--rm', ...env, image, 'migrate');
    assert.equal(sql("SELECT count(*) FROM public.projects WHERE name='migration-preserves-data'"), '1');
    docker('run', '--rm', ...env, '-e', 'DB_SCHEMA_NAME_PROD=container_test', image, 'migrate');
    await createAdminCLI();
    assert.equal(sql("SELECT role FROM container_test.admin_users WHERE email='cli-test@example.com'"), 'super_admin');
    assert.equal(sql("SELECT count(*) FROM container_test.instance_setup"), '1');
    sql('DELETE FROM container_test.instance_setup');
    docker('run', '--rm', ...env, '-e', 'DB_SCHEMA_NAME_PROD=container_test', image, 'migrate');
    assert.equal(sql('SELECT count(*) FROM container_test.instance_setup'), '1', 'Existing accounts close setup during migration');
    sql("INSERT INTO container_test.projects (name) VALUES ('Existing customer project')");
    const seedCustom = () => docker('run', '--rm', ...env, '-e', 'DB_SCHEMA_NAME_PROD=container_test', image, 'seed-example');
    seedCustom();
    assert.equal(sql('SELECT name FROM container_test.projects'), 'Existing customer project', 'Populated workspaces are not seeded');
    sql('DELETE FROM container_test.projects');
    seedCustom();
    assert.equal(sql('SELECT count(*) FROM container_test.projects'), '1', 'Existing admin gets a demo when the workspace is empty');
    seedCustom();
    assert.equal(sql('SELECT count(*) FROM container_test.projects'), '1');
    sql('DELETE FROM container_test.projects');
    seedCustom();
    assert.equal(sql('SELECT count(*) FROM container_test.projects'), '0', 'Deleted examples stay deleted');
    sql('DELETE FROM public.admin_users');
    assert.equal((await (await fetch(base + '/api/setup')).json()).setupRequired, false, 'Deleting all accounts does not reopen setup');
    start(failed, ['-e', 'DB_NAME=database_that_does_not_exist']);
    await waitFor(() => docker('inspect', failed, '--format', '{{.State.Status}}').trim() === 'exited', 'Failed migration stops startup');
    assert.notEqual(docker('inspect', failed, '--format', '{{.State.ExitCode}}').trim(), '0');
    console.log('PASS: six-character setup password policy, first-admin demo seed, assigned tasks and chart values, empty/existing/deleted workspace guards, concurrent migrations/setup, admin login, persistence and fail-closed startup');
  } catch (error) {
    for (const container of [app, replica, failed]) {
      try { console.error(docker('logs', '--tail', '15', container)); } catch { /* Not started. */ }
    }
    throw error;
  } finally {
    for (const container of [app, replica, failed, `${name}-cli`, name]) {
      try { docker('rm', '-f', '-v', container); } catch { /* May not have started. */ }
    }
    try { docker('volume', 'rm', `${name}-config`); } catch { /* May not have been created. */ }
    try { docker('network', 'rm', name); } catch { /* May not have been created. */ }
  }
}
main().catch(error => { console.error(error.stderr?.toString() || error.message); process.exitCode = 1; });
