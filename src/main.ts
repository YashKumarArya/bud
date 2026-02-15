// ─────────────────────────────────────────────
// Dub — Main Entry Point
// ─────────────────────────────────────────────

import { migrate, closeDb } from "./db/client";
import { startCli } from "./cli";
import { startServer } from "./server";

const args = process.argv.slice(2);
const mode = args.includes("--server")
  ? "server"
  : args.includes("--all")
    ? "all"
    : "cli";

async function main() {
  console.log("\n⚡ Initializing Dub...\n");

  // Run database migrations
  try {
    await migrate();
  } catch (err: any) {
    console.error(`✗ Database connection failed: ${err.message}`);
    console.error("  Make sure Postgres is running:");
    console.error("  brew services start postgresql@14");
    console.error("  Then create the database: psql postgres -c 'CREATE DATABASE dub;'");
    process.exit(1);
  }

  // Start based on mode
  if (mode === "server") {
    await startServer();
  } else if (mode === "all") {
    await startServer();
    console.log(); // spacing
    await startCli();
  } else {
    await startCli();
  }
}

// Graceful shutdown
process.on("SIGTERM", async () => {
  console.log("\nShutting down...");
  await closeDb();
  process.exit(0);
});

main().catch((err) => {
  console.error("Fatal error:", err);
  closeDb().finally(() => process.exit(1));
});
