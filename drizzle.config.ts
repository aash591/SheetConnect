import type { Config } from 'drizzle-kit';
import * as dotenv from 'dotenv';
import { getDatabaseUrl } from './src/lib/drizzle/connection-config';

dotenv.config();

export default {
  schema: './src/lib/drizzle/schema/index.ts',
  out: process.env.DRIZZLE_MIGRATIONS_FOLDER || './drizzle/migrations',
  dialect: 'postgresql',
  dbCredentials: process.env.DATABASE_URL || process.env.DB_HOST
    ? { url: getDatabaseUrl() }
    : undefined,
} satisfies Config;
