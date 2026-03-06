import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

// Connection URL from environment
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL environment variable is not set');
}

// Create postgres.js connection
// max: 10 connections for app, 1 for migrations
const client = postgres(connectionString, {
  max: process.env.NODE_ENV === 'production' ? 20 : 10,
  idle_timeout: 20,
  connect_timeout: 10,
  prepare: false, // Required for connection poolers like PgBouncer/Neon
});

// Create Drizzle instance with schema
export const db = drizzle(client, { schema });

// Export for raw queries when needed
export { client as pgClient };

// Export type for dependency injection
export type Database = typeof db;

// Test connection helper
export async function testConnection(): Promise<boolean> {
  try {
    await client`SELECT 1`;
    return true;
  } catch (error) {
    console.error('[Database] Connection test failed:', error);
    return false;
  }
}

// Create a test database client (uses TEST_DATABASE_URL)
export function createTestDb() {
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl) {
    throw new Error('TEST_DATABASE_URL environment variable is not set');
  }
  const testClient = postgres(testUrl, { max: 5 });
  return {
    db: drizzle(testClient, { schema }),
    client: testClient,
    close: async () => { await testClient.end(); },
  };
}
