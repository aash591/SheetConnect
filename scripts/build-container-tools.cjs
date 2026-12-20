const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const { build } = require('esbuild');

const root = path.resolve(__dirname, '..');
const outdir = path.join(root, '.next', 'container-tools');

async function main() {
  const shared = {
    absWorkingDir: root,
    bundle: true,
    platform: 'node',
    target: 'node20',
    minify: true,
    sourcemap: false,
    logLevel: 'info',
  };

  await build({
    ...shared,
    entryPoints: {
      migrate: 'scripts/run-migrations.ts',
      'create-admin': 'scripts/create-admin.ts',
      'seed-example': 'scripts/seed-example.ts',
    },
    outdir,
    format: 'cjs',
    outExtension: { '.js': '.cjs' },
  });

  await build({
    ...shared,
    entryPoints: ['src/utils/generate-jwt-secret.ts'],
    outfile: path.join(outdir, 'generate-jwt-secret.mjs'),
    format: 'esm',
  });

  // Include Drizzle's own generator and its runtime dependencies so Docker
  // generates SQL from the same TS models/config as npm run db:generate.
  const modules = path.join(root, 'node_modules');
  const destination = path.join(root, '.next', 'migration-toolkit', 'node_modules');
  const visited = new Set();
  function copyPackage(name, from, optional = false) {
    const resolve = createRequire(path.join(from, 'package.json'));
    let manifest;
    try {
      try { manifest = resolve.resolve(`${name}/package.json`); }
      catch {
        let directory = path.dirname(resolve.resolve(name));
        while (directory !== path.dirname(directory)) {
          const candidate = path.join(directory, 'package.json');
          if (fs.existsSync(candidate) && JSON.parse(fs.readFileSync(candidate, 'utf8')).name === name) { manifest = candidate; break; }
          directory = path.dirname(directory);
        }
      }
      if (!manifest) throw new Error(`Cannot resolve ${name}`);
    } catch (error) { if (optional) return; throw error; }
    const directory = path.dirname(manifest);
    if (visited.has(directory)) return;
    visited.add(directory);
    const relative = path.relative(modules, directory);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error(`Package is outside node_modules: ${name}`);
    fs.cpSync(directory, path.join(destination, relative), { recursive: true });
    const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    for (const dependency of Object.keys(pkg.dependencies || {})) copyPackage(dependency, directory);
    for (const dependency of Object.keys(pkg.optionalDependencies || {})) copyPackage(dependency, directory, true);
  }
  for (const name of ['drizzle-kit', 'drizzle-orm', 'dotenv', 'postgres']) copyPackage(name, root);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
