/**
 * Drizzle ORM Database Connection
 * Connects to the configured PostgreSQL database
 */

import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { isServer } from '../server-env';
import { getDatabaseUrl } from './connection-config';
import * as schema from './schema';
import { getSchemaName } from './schema-helper';

// Create postgres client
let client: postgres.Sql | null = null;
let db: ReturnType<typeof drizzle> | null = null;

/**
 * Reset database connection (useful when connection errors occur)
 * This will close existing connections and allow them to be recreated
 * Export this so route handlers can reset connections when needed
 */
export async function resetConnection(): Promise<void> {
  if (client) {
    try {
      await client.end({ timeout: 5 });
    } catch (err) {
      console.error('⚠️ Error closing stale database connection:', err);
    } finally {
      client = null;
      db = null;
    }
  }
}

/**
 * Check if error is a connection error that requires reset
 * Export this so route handlers can detect connection errors
 * @param error The error to check
 * @param depth Internal parameter to prevent infinite recursion (max 3 levels)
 */
export function isConnectionError(error: unknown, depth: number = 0): boolean {
  // Prevent infinite recursion (max 3 levels deep)
  if (depth > 3) return false;

  if (!error) return false;

  // Check error message string for connection-related keywords
  const errorMessage = error instanceof Error ? error.message : String(error);
  if (typeof errorMessage === 'string') {
    const message = errorMessage.toUpperCase();
    if (
      message.includes('CONNECT_TIMEOUT') ||
      message.includes('CONNECTION_TIMEOUT') ||
      message.includes('ETIMEDOUT') ||
      message.includes('ECONNREFUSED') ||
      message.includes('ENOTFOUND') ||
      message.includes('WRITE CONNECT_TIMEOUT') ||
      message.includes('CONNECTION REFUSED')
    ) {
      return true;
    }
  }

  if (typeof error !== 'object') return false;

  const err = error as { code?: string; errno?: string; cause?: unknown; message?: string };

  // Check for connection timeout errors
  if (err.code === 'CONNECT_TIMEOUT' || err.errno === 'CONNECT_TIMEOUT') {
    return true;
  }

  // Check for network errors
  if (err.code === 'ETIMEDOUT' || err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND') {
    return true;
  }

  // Check nested causes recursively (with depth limit)
  if (err.cause && depth < 3) {
    if (isConnectionError(err.cause, depth + 1)) {
      return true;
    }
  }

  // Check if error message contains connection-related keywords
  if (err.message && typeof err.message === 'string') {
    const message = err.message.toUpperCase();
    if (
      message.includes('CONNECT_TIMEOUT') ||
      message.includes('CONNECTION_TIMEOUT') ||
      message.includes('ETIMEDOUT') ||
      message.includes('ECONNREFUSED')
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Get Drizzle database instance (sync version - backwards compatible)
 * Server-only function
 * Note: Use withDBRetry() wrapper for automatic retry on connection errors
 */
export function getDrizzleDB() {
  if (!isServer()) {
    throw new Error('getDrizzleDB() can only be called on the server side');
  }

  if (db && client) {
    return db;
  }

  // If no connection exists, this will create one synchronously
  const connectionString = getDatabaseUrl();
  const connectionStringForLog = connectionString.replace(/:[^:@]+@/, ':****@');
  console.log('🔌 Connecting to:', connectionStringForLog);

  // Increase connection timeout for slow networks or Docker environments
  const connectTimeout = parseInt(process.env.DATABASE_CONNECT_TIMEOUT || '30', 10);

  client = postgres(connectionString, {
    max: 10, // Maximum number of connections
    idle_timeout: 20, // Close idle connections after 20 seconds
    connect_timeout: connectTimeout, // Connection timeout (default: 30 seconds)
    max_lifetime: 60 * 30, // Close connections after 30 minutes to prevent stale connections
  });

  db = drizzle(client, { schema });

  // Log schema info
  const schemaName = getSchemaName();
  const projectEnvironment = (process.env.PROJECT_ENVIRONMENT || 'DEVELOPMENT').toUpperCase();
  console.log(`✅ Drizzle ORM connected to database [Environment: ${projectEnvironment}, Schema: ${schemaName}]`);

  return db;
}

/**
 * Get Drizzle database instance with automatic reconnection on errors (async version)
 * Server-only function
 * Use this when you want to ensure a fresh connection
 */
export async function getDrizzleDBAsync(): Promise<ReturnType<typeof drizzle>> {
  if (!isServer()) {
    throw new Error('getDrizzleDB() can only be called on the server side');
  }

  // Return existing connection if available
  if (db && client) {
    return db;
  }

  // Reset any stale connections before creating new ones
  await resetConnection();

  try {
    const connectionString = getDatabaseUrl();

    // Log connection details (without password) for debugging
    const connectionStringForLog = connectionString.replace(/:[^:@]+@/, ':****@');
    console.log('🔌 Connecting to:', connectionStringForLog);

    // Create postgres client with connection pooling
    // Increase connection timeout for slow networks or Docker environments
    const connectTimeout = parseInt(process.env.DATABASE_CONNECT_TIMEOUT || '30', 10);

    client = postgres(connectionString, {
      max: 10, // Maximum number of connections
      idle_timeout: 20, // Close idle connections after 20 seconds
      connect_timeout: connectTimeout, // Connection timeout (default: 30 seconds)
      max_lifetime: 60 * 30, // Close connections after 30 minutes to prevent stale connections
    });

    // Create Drizzle instance with schema
    db = drizzle(client, { schema });

    // Log schema info
    const schemaName = getSchemaName();
    const projectEnvironment = (process.env.PROJECT_ENVIRONMENT || 'DEVELOPMENT').toUpperCase();
    console.log(`✅ Drizzle ORM connected to database [Environment: ${projectEnvironment}, Schema: ${schemaName}]`);

    return db;
  } catch (err) {
    // Reset connection on error to allow retry
    await resetConnection();

    console.error('❌ Failed to connect to database with Drizzle:', err);
    const connectionString = getDatabaseUrl();
    const connectionStringForLog = connectionString.replace(/:[^:@]+@/, ':****@');
    console.error('Connection string used:', connectionStringForLog);
    throw new Error('Drizzle database connection failed');
  }
}

/**
 * Execute database query with automatic reconnection on connection errors
 * This wrapper handles connection errors gracefully by resetting and retrying
 */
export async function withDBRetry<T>(
  queryFn: (db: ReturnType<typeof drizzle>) => Promise<T>,
  maxRetries: number = 1
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const db = await getDrizzleDB();
      return await queryFn(db);
    } catch (error) {
      lastError = error;

      // If it's a connection error, reset and retry
      if (isConnectionError(error) && attempt < maxRetries) {
        console.warn(`⚠️ Connection error detected (attempt ${attempt + 1}/${maxRetries + 1}), resetting connection...`);
        await resetConnection();

        // Wait a bit before retrying
        await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
        continue;
      }

      // If not a connection error or out of retries, throw
      throw error;
    }
  }

  // Should never reach here, but TypeScript needs it
  throw lastError;
}

/**
 * Close database connection
 * Call this when shutting down the application
 */
export async function closeDrizzleDB(): Promise<void> {
  if (client) {
    try {
      await client.end();
      console.log('✅ Drizzle database connection closed');
    } catch (err) {
      console.error('❌ Error closing Drizzle database connection:', err);
    } finally {
      client = null;
      db = null;
    }
  }
}

// Export schema for use in queries
export { schema };

