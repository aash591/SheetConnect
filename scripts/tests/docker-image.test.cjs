const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dotenv = require('dotenv');

function run(command, status = 0) {
  const root = path.resolve(__dirname, '../..');
  const composePath = path.join(root, '.env');
  const yamlPath = path.join(root, 'docker-compose.yml');
  const originalYaml = 'services:\r\n  postgres:\r\n    image: postgres:16-alpine\r\n  sheetconnect:\r\n    image: ${SHEETCONNECT_IMAGE:-sheetconnect:local}\r\n    ports:\r\n      - "3000:3000"\r\n';
  const original = '# Keep configuration\r\nDB_NAME=customer_database\r\nDB_PASSWORD="keep # this"\r\nVER=v1.1.3\r\nSHEETCONNECT_IMAGE=sheetconnect:local\r\n';
  const files = new Map([[composePath, original]]);
  files.set(yamlPath, originalYaml);
  const externalPath = path.join(root, 'docker-compose.external.yml');
  const originalExternal = 'services:\n  sheetconnect:\n    image: ${SHEETCONNECT_IMAGE:-sheetconnect:local}\n';
  files.set(externalPath, originalExternal);
  let dockerArgs, exitCode;
  const exit = {};
  try {
    vm.runInNewContext(fs.readFileSync(path.join(root, 'scripts/docker.js'), 'utf8'), {
      __dirname: path.join(root, 'scripts'),
      console: { log() {}, error() {} },
      process: { argv: ['node', 'docker.js', command], env: {}, exit(code) { exitCode = code; throw exit; } },
      require(name) {
        if (name === 'node:child_process') return { spawnSync(_command, args) { dockerArgs = args; return { status }; } };
        if (name === 'node:fs') return { existsSync: p => files.has(p), readFileSync: p => files.get(p), writeFileSync: (p, value) => files.set(p, value) };
        return require(name);
      },
    });
  } catch (error) { if (error !== exit) throw error; }
  return { env: files.get(composePath), original, yaml: files.get(yamlPath), originalYaml, external: files.get(externalPath), originalExternal, dockerArgs, exitCode };
}

test('successful release build selects that exact image for Compose and preserves database settings', () => {
  const result = run('build');
  assert.equal(result.exitCode, 0);
  assert.ok(result.dockerArgs.includes('aash591/sheetconnect:v1.1.3'));
  const env = dotenv.parse(result.env);
  assert.equal(env.SHEETCONNECT_IMAGE, 'aash591/sheetconnect:v1.1.3');
  assert.equal(env.VER, '1.1.3');
  assert.equal(env.DB_NAME, 'customer_database');
  assert.equal(env.DB_PASSWORD, 'keep # this');
  assert.ok(result.env.startsWith('# Keep configuration\r\n'));
  assert.ok(result.yaml.includes('image: ${SHEETCONNECT_IMAGE:-aash591/sheetconnect:v1.1.3}'));
  assert.ok(result.external.includes('image: ${SHEETCONNECT_IMAGE:-aash591/sheetconnect:v1.1.3}'));
  assert.ok(result.yaml.includes('image: postgres:16-alpine\r\n'));
  assert.ok(result.yaml.endsWith('      - "3000:3000"\r\n'));
});

test('failed build leaves the deployed image selection untouched', () => {
  const result = run('build', 1);
  assert.equal(result.exitCode, 1);
  assert.equal(result.env, result.original);
  assert.equal(result.yaml, result.originalYaml);
  assert.equal(result.external, result.originalExternal);
});

test('push uploads the release tag without changing Compose configuration', () => {
  const result = run('push');
  assert.deepEqual(Array.from(result.dockerArgs), ['push', 'aash591/sheetconnect:v1.1.3']);
  assert.equal(result.env, result.original);
  assert.equal(result.yaml, result.originalYaml);
  assert.equal(result.external, result.originalExternal);
});
