const { randomBytes } = require('node:crypto');
const { linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } = require('node:fs');
const path = require('node:path');

// The named config volume keeps browser sessions valid across recreations.
const folder = '/app/config';
const file = path.join(folder, 'jwt-secret');
mkdirSync(folder, { recursive: true });
const temporary = path.join(folder, `.jwt-${process.pid}-${randomBytes(8).toString('hex')}`);
writeFileSync(temporary, randomBytes(64).toString('base64'), { flag: 'wx', mode: 0o600 });
try {
  // Publish only a complete file, without replacing another replica's secret.
  try { linkSync(temporary, file); } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
} finally {
  unlinkSync(temporary);
}
const secret = readFileSync(file, 'utf8').trim();
if (secret.length < 64) throw new Error('Stored JWT secret is invalid; restore /app/config/jwt-secret or set JWT_SECRET.');
process.stdout.write(secret);
