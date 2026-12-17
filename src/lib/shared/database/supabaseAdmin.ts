import { createClient } from '@supabase/supabase-js';
import { getSchemaName } from '@/lib/drizzle/schema-helper';
import { getPublicEnv, getServerEnv, isServer } from '../../server-env';

type SupabaseClientType = ReturnType<typeof createClient>;

let publicClient: SupabaseClientType | null = null;
let adminClient: SupabaseClientType | null = null;

function createLazyClient(getClient: () => SupabaseClientType): SupabaseClientType {
  return new Proxy({} as SupabaseClientType, {
    get(_target, prop, receiver) {
      const client = getClient();
      const value = Reflect.get(client as object, prop, receiver);

      return typeof value === 'function' ? value.bind(client) : value;
    }
  });
}

export function getSupabasePublicClient(): SupabaseClientType {
  if (!publicClient) {
    publicClient = createClient(
      getPublicEnv('NEXT_PUBLIC_SUPABASE_URL'),
      getPublicEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY')
    );
  }

  return publicClient;
}

// Public client for client-side operations (limited by RLS)
export const supabase = createLazyClient(getSupabasePublicClient);

/**
 * Get Supabase admin client with service role key
 * Server-only function - cannot be called from client-side
 */
export function getSupabaseAdmin(): SupabaseClientType {
  if (!isServer()) {
    throw new Error('getSupabaseAdmin() can only be called on the server side');
  }

  if (adminClient) {
    return adminClient;
  }

  try {
    const serviceRoleKey = getServerEnv('SUPABASE_SERVICE_ROLE_KEY');
    const supabaseUrl = getPublicEnv('NEXT_PUBLIC_SUPABASE_URL');
    const expectedSchema = getSchemaName();

    if (expectedSchema !== 'public' && process.env.NODE_ENV !== 'production') {
      console.warn(`Using custom schema '${expectedSchema}' with Supabase client.`);
      console.warn(`Ensure PostgREST is configured with PGRST_DB_SCHEMA=${expectedSchema}`);
      console.warn(`Or set PGRST_DB_EXTRA_SEARCH_PATH=${expectedSchema}`);
      console.warn('Consider migrating to Drizzle ORM (getDrizzleDB()) for automatic schema support.');
    }

    adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });

    return adminClient;
  } catch (err) {
    console.error('Failed to create Supabase admin client:', err);
    throw new Error('Supabase admin client initialization failed');
  }
}

// Legacy export for backward compatibility (deprecated)
// Use getSupabaseAdmin() instead for better security
export const supabaseAdmin = createLazyClient(() => {
  if (isServer()) {
    try {
      return getSupabaseAdmin();
    } catch {
      console.warn('Failed to initialize supabaseAdmin, falling back to anon key');
      return getSupabasePublicClient();
    }
  }

  return getSupabasePublicClient();
});
