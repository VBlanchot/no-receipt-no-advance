import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { type Database, openDatabase, resetDatabase } from "@/infrastructure/database/database";

import { databaseFile, IN_MEMORY } from "../../../fixtures/database";

const versionsOf = async (database: Database) =>
  (await database.execute("SELECT version FROM schema_migrations ORDER BY version")).rows.map(
    ({ version }) => version,
  );

describe("openDatabase", () => {
  it("creates the folder of a local file, then the file", async () => {
    const { url } = await databaseFile();
    const nested = join(dirname(url.slice("file:".length)), "data", "proofpay.db");

    const database = await openDatabase({ DATABASE_URL: `file:${nested}` });
    database.close();

    expect(await readdir(dirname(nested))).toContain("proofpay.db");
  });

  it("applies each migration once, however often the database is opened", async () => {
    const file = await databaseFile();
    const first = await file.open();
    const applied = await versionsOf(first);
    first.close();

    const reopened = await file.open();
    const versions = await versionsOf(reopened);
    reopened.close();

    expect(applied.length).toBeGreaterThan(0);
    expect(versions).toEqual(applied);
  });

  it("passes a Turso token on when there is one", async () => {
    const database = await openDatabase({ DATABASE_URL: IN_MEMORY, DATABASE_AUTH_TOKEN: "token" });

    expect(await versionsOf(database)).not.toEqual([]);
  });
});

describe("resetDatabase", () => {
  it("empties every table and keeps the schema, so the demo starts again", async () => {
    const database = await openDatabase({ DATABASE_URL: IN_MEMORY });
    const migrated = await versionsOf(database);
    await database.batch([
      "INSERT INTO invoices (id) VALUES ('an-invoice')",
      "INSERT INTO cases (id, status, body) VALUES ('a-case', 'APPROVED', '{}')",
      // A receipt refers to its case: it must go first, or the reset would break the reference.
      "INSERT INTO receipts (case_id, seq, body) VALUES ('a-case', 1, '{}')",
    ]);

    await resetDatabase(database);

    const left = await database.batch([
      "SELECT id FROM invoices",
      "SELECT id FROM cases",
      "SELECT seq FROM receipts",
    ]);
    expect(left.map(({ rows }) => rows)).toEqual([[], [], []]);
    expect(await versionsOf(database)).toEqual(migrated);
  });
});
