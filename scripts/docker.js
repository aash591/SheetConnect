// Builds or pushes the Docker image, tagged with VER from .env.
// Usage: node scripts/docker.js <build|push>
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

const IMAGE = 'aash591/sheetconnect';
const ENV_FILE = '.env';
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
const composePaths = ['docker-compose.yml', 'docker-compose.external.yml'].map(file => path.join(root, file));
const composeImage = /(^  sheetconnect:[^\r\n]*\r?\n(?:(?!^  \S)[\s\S])*?^    image:)[^\r\n]*/m;
let composeFiles = [];
if (command === 'build') {
  composeFiles = composePaths.map(file => {
    const contents = fs.readFileSync(file, 'utf8');
    if (!composeImage.test(contents)) fail(`Could not find the sheetconnect image in ${path.basename(file)}`);
    return { file, contents };
  });
}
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
if (command === 'build' && result.status === 0) {
  // Release builds and Compose share the same .env settings.
  // Switch Compose only after the new image was built successfully.
  const composeEnvPath = path.join(root, '.env');
  let composeEnv = fs.existsSync(composeEnvPath) ? fs.readFileSync(composeEnvPath, 'utf8') : '';
  const newline = composeEnv.includes('\r\n') ? '\r\n' : '\n';
  for (const [key, value] of Object.entries({ VER: version, SHEETCONNECT_IMAGE: tag })) {
    const setting = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${key}[ \\t]*=[^\\r\\n]*`, 'gm');
    if (setting.test(composeEnv)) {
      composeEnv = composeEnv.replace(setting, `${key}=${value}`);
    } else {
      if (composeEnv && !composeEnv.endsWith('\n')) composeEnv += newline;
      composeEnv += `${key}=${value}${newline}`;
    }
  }
  // Keep the built release visible in YAML, while retaining the .env override.
  for (const { file, contents } of composeFiles) {
    fs.writeFileSync(file, contents.replace(composeImage, (_line, prefix) => `${prefix} \${SHEETCONNECT_IMAGE:-${tag}}`));
  }
  fs.writeFileSync(composeEnvPath, composeEnv);
  console.log(`Updated both Compose files and .env to ${tag}`);
}
process.exit(result.status ?? 1);
