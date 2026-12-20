// Shared by the server, Drizzle config and maintenance commands.
export function getDatabaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;

  const host = process.env.DB_HOST;
  const password = process.env.DB_PASSWORD;
  if (!host || !password) {
    throw new Error('Set DATABASE_URL or both DB_HOST and DB_PASSWORD.');
  }

  const user = encodeURIComponent(process.env.DB_USER || 'postgres');
  const database = encodeURIComponent(process.env.DB_NAME || 'postgres');
  const port = process.env.DB_PORT || '5432';
  const ssl = process.env.DB_SSL === 'true' ? 'require' : 'disable';
  return `postgresql://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}?sslmode=${ssl}`;
}
