const { randomBytes } = require('node:crypto');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { parse } = require('dotenv');

const envFile = path.resolve('.env');
const contents = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
const configured = process.env.JWT_SECRET || parse(contents).JWT_SECRET;

if (!configured) {
  const secret = randomBytes(64).toString('base64');
  const declaration = /^[ \t]*(?:export[ \t]+)?JWT_SECRET[ \t]*=[^\r\n]*$/gm;
  const updated = declaration.test(contents)
    ? contents.replace(declaration, `JWT_SECRET=${secret}`)
    : `${contents}${contents && !contents.endsWith('\n') ? '\n' : ''}JWT_SECRET=${secret}\n`;
  writeFileSync(envFile, updated, { mode: 0o600 });
  console.log('Generated a persistent local signing secret in .env.');
}
