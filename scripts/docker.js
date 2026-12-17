// Builds or pushes the Docker image, tagged with VER from .env.local.
// Usage: node scripts/docker.js <build|push>
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

const IMAGE = 'aash591/sheetconnect';
const ENV_FILE = '.env.local';
const root = path.resolve(__dirname, '..');

function fail(message) {
  console.error(message);
  process.exit(1);
}

const command = process.argv[2];
if (command !== 'build' && command !== 'push') fail('Usage: node scripts/docker.js <build|push>');

const envPath = path.join(root, ENV_FILE);
if (!fs.existsSync(envPath)) fail(`${ENV_FILE} not found in ${root}`);

const version = dotenv.parse(fs.readFileSync(envPath)).VER?.trim().replace(/^v/i, '');
if (!version) fail(`VER is not set in ${ENV_FILE}`);

const tag = `${IMAGE}:v${version}`;
const args =
  command === 'build'
    ? ['build', '--secret', `id=build_env,src=${ENV_FILE}`, '-t', tag, '.']
    : ['push', tag];

console.log(`docker ${args.join(' ')}`);

const result = spawnSync('docker', args, {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, DOCKER_BUILDKIT: '1' },
});

if (result.error) fail(`Could not run docker: ${result.error.message}`);
process.exit(result.status ?? 1);
