import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { parseServerEnv } from "@/lib/env";
import * as schema from "./schema";

let dbInstance: PostgresJsDatabase<typeof schema> | null = null;

/**
 * Lazily initializes and returns the server-side Drizzle database client.
 */
export function getDb(): PostgresJsDatabase<typeof schema> {
  if (dbInstance) {
    return dbInstance;
  }

  const env = parseServerEnv();
  const client = postgres(env.DATABASE_URL, {
    prepare: false,
  });

  dbInstance = drizzle(client, { schema });
  return dbInstance;
}

export * from "./schema";
