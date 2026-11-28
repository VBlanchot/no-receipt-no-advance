// Empties the database DATABASE_URL names (the local file by default, or Turso), so the demo
// starts again from a clean state: no case, no registered invoice, no mock escrow. The schema and
// its migrations stay.
import "./src-alias.mjs";

const { loadEnv } = await import("../src/infrastructure/config/env.ts");
const { openDatabase, resetDatabase } = await import("../src/infrastructure/database/database.ts");

const env = loadEnv();
const database = await openDatabase(env);
await resetDatabase(database);
database.close();
process.stdout.write(`Emptied ${env.DATABASE_URL}\n`);
