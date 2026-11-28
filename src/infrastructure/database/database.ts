/**
 * The one database of the application, through libSQL: a SQLite file on a developer machine, a
 * Turso database online, the same SQL on both. Server only.
 */
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";

import { type Client, createClient } from "@libsql/client";

import type { Env } from "@/infrastructure/config/env";

export type Database = Client;

type DatabaseEnv = Pick<Env, "DATABASE_URL" | "DATABASE_AUTH_TOKEN">;

const LOCAL_FILE = "file:";

/**
 * Each entry is applied once, in order, and never edited once it has run somewhere: a change of
 * schema is a new entry. No ORM: these few tables do not need one.
 */
const MIGRATIONS: readonly (readonly string[])[] = [
  [
    // An invoice id is entered once: the primary key is what refuses a second financing, even
    // between two instances that check at the same moment.
    "CREATE TABLE IF NOT EXISTS invoices (id TEXT PRIMARY KEY) STRICT",
  ],
  [
    // What a case holds besides its receipts, as JSON with sompi as decimal strings.
    `CREATE TABLE IF NOT EXISTS cases (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      body TEXT NOT NULL
    ) STRICT`,
    // Each receipt as the canonical JSON its hash is computed over, so it verifies after a reload.
    `CREATE TABLE IF NOT EXISTS receipts (
      case_id TEXT NOT NULL REFERENCES cases (id),
      seq INTEGER NOT NULL,
      body TEXT NOT NULL,
      PRIMARY KEY (case_id, seq)
    ) STRICT`,
  ],
  [
    // The mock ledger's chain, so the offline demo keeps its escrows across a restart.
    `CREATE TABLE IF NOT EXISTS mock_escrows (
      address TEXT PRIMARY KEY,
      state TEXT NOT NULL,
      escrow TEXT NOT NULL
    ) STRICT`,
    `CREATE TABLE IF NOT EXISTS mock_transactions (
      txid TEXT PRIMARY KEY,
      payments TEXT NOT NULL,
      payload TEXT NOT NULL,
      at TEXT NOT NULL
    ) STRICT`,
  ],
];

/**
 * Applies the migrations this database has not had yet. Each one is a batch with the record of
 * its version, so a migration is applied whole or not at all; two instances starting together on
 * an empty database both try it, and the version they record twice is recorded once.
 */
async function migrate(database: Database): Promise<void> {
  await database.execute(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY) STRICT",
  );
  const { rows } = await database.execute(
    "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
  );
  const applied = Number(rows[0]?.["version"]);
  for (const [index, statements] of MIGRATIONS.entries()) {
    const version = index + 1;
    if (version > applied) {
      const recorded = {
        sql: "INSERT INTO schema_migrations (version) VALUES (?) ON CONFLICT DO NOTHING",
        args: [version],
      };
      await database.batch([...statements, recorded], "write");
    }
  }
}

/** SQLite creates the file, not the folder it goes in. */
async function prepareLocalFile(url: string): Promise<void> {
  if (url.startsWith(LOCAL_FILE)) {
    await mkdir(dirname(url.slice(LOCAL_FILE.length)), { recursive: true });
  }
}

/** Opens the database the environment names, with its schema up to date. */
export async function openDatabase(env: DatabaseEnv): Promise<Database> {
  const url = env.DATABASE_URL;
  const authToken = env.DATABASE_AUTH_TOKEN;
  await prepareLocalFile(url);
  const database = createClient(authToken === undefined ? { url } : { url, authToken });
  await migrate(database);
  return database;
}

/**
 * Empties every table but the record of migrations, so the demo starts again from a clean state
 * on a local file as on Turso. Newest table first: a receipt goes before the case it belongs to.
 */
export async function resetDatabase(database: Database): Promise<void> {
  const { rows } = await database.execute(
    `SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations'
      ORDER BY rowid DESC`,
  );
  await database.batch(
    rows.map(({ name }) => `DELETE FROM "${String(name)}"`),
    "write",
  );
}
