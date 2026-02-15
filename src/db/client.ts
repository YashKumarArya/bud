// ─────────────────────────────────────────────
// Dub — Database Client
// ─────────────────────────────────────────────

import postgres from "postgres";
import { readFileSync } from "fs";
import { join } from "path";
import { config } from "../config";

let sql: ReturnType<typeof postgres>;

/**
 * Get or create the Postgres connection.
 * Uses a single shared connection pool.
 */
export function getDb(): ReturnType<typeof postgres> {
  if (!sql) {
    sql = postgres(config.databaseUrl, {
      max: 10,
      idle_timeout: 20,
      connect_timeout: 10,
      onnotice: () => {}, // suppress IF NOT EXISTS notices
    });
  }
  return sql;
}

/**
 * Run database migrations (idempotent — safe to call on every startup).
 */
export async function migrate(): Promise<void> {
  const db = getDb();
  const schemaPath = join(import.meta.dir, "schema.sql");
  const schema = readFileSync(schemaPath, "utf-8");

  // Run the entire schema as one batch — the SQL uses IF NOT EXISTS so it's idempotent
  await db.unsafe(schema);

  console.log("✓ Database migrations applied");
}

/**
 * Close the database connection pool.
 */
export async function closeDb(): Promise<void> {
  if (sql) {
    await sql.end();
  }
}
