import type { Config } from 'drizzle-kit';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config({ path: '.env.local' });
dotenv.config();

// Direct DB Connection (Priority 1)
const dbHost = process.env.DB_HOST;

let dbCredentials;

if (dbHost) {
  dbCredentials = {
    host: dbHost,
    port: parseInt(process.env.DB_PORT || '5432'),
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || process.env.SUPABASE_DB_PASSWORD || '',
    database: process.env.DB_NAME || 'postgres',
    ssl: process.env.DB_SSL === 'true',
  };
} else {
  // Get Supabase connection details (Priority 2)
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const dbPassword = process.env.SUPABASE_DB_PASSWORD || '';

  // Check if self-hosted (not *.supabase.co domain)
  const isCloudSupabase = supabaseUrl.includes('.supabase.co');

  if (!isCloudSupabase && supabaseUrl) {
    // Self-hosted Supabase (Docker)
    // Extract host/IP from URL (e.g., http://10.10.20.20:8000 -> 10.10.20.20)
    const urlObj = new URL(supabaseUrl);
    const host = process.env.SUPABASE_DB_HOST_POSTGRES_URL || urlObj.hostname; // Allow override, otherwise use URL hostname

    // Supavisor requires tenant configuration - use direct PostgreSQL connection instead
    // Make sure port 5433 is exposed in docker-compose.yml (db service)
    const useDirect = process.env.SUPABASE_DB_USE_DIRECT !== 'false'; // Default to true (use direct)
    const directPort = parseInt(process.env.SUPABASE_DB_PORT_POSTGRES_DIRECT || '5433'); // Direct PostgreSQL port
    const poolerPort = parseInt(process.env.SUPABASE_DB_PORT_POSTGRES_POOLER || '6543'); // Pooler transaction port
    const port = useDirect ? directPort : poolerPort;

    dbCredentials = {
      host: host,
      port: port,
      user: process.env.SUPABASE_DB_USER_POSTGRES || 'postgres',
      password: dbPassword,
      database: process.env.SUPABASE_DB_NAME_POSTGRES || 'postgres',
      ssl: process.env.SUPABASE_DB_SSL_POSTGRES === 'true', // SSL optional for self-hosted
    };
  } else if (supabaseUrl) {
    // Cloud Supabase
    // Extract project ref from Supabase URL
    const projectRef = supabaseUrl
      .replace('https://', '')
      .replace('.supabase.co', '')
      .split('.')[0];

    const region = process.env.SUPABASE_REGION || 'us-east-1';

    dbCredentials = {
      host: `aws-0-${region}.pooler.supabase.com`,
      port: 6543,
      user: `postgres.${projectRef}`,
      password: dbPassword,
      database: 'postgres',
      ssl: true,
    };
  }
}

export default {
  schema: './src/lib/drizzle/schema/index.ts',
  out: './drizzle/migrations',
  dialect: 'postgresql',
  dbCredentials,
} satisfies Config;

