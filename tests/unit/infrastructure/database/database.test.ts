import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { openDatabase } from "@/infrastructure/database/database";

import { databaseFile, IN_MEMORY } from "../../../fixtures/database";

let file: Awaited<ReturnType<typeof databaseFile>> | undefined;

afterEach(async () => {
  await file?.remove();
  file = undefined;
});

const versionsOf = async (database: Awaited<ReturnType<typeof openDatabase>>) =>
  (await database.execute("SELECT version FROM schema_migrations ORDER BY version")).rows.map(
    ({ version }) => version,
  );

describe("openDatabase", () => {
  it("creates the folder of a local file, then the file", async () => {
    const created = await databaseFile();
    file = created;
    const nested = join(dirname(created.url.slice("file:".length)), "data", "proofpay.db");

    const database = await openDatabase({ DATABASE_URL: `file:${nested}` });
    database.close();

    expect(await readdir(dirname(nested))).toContain("proofpay.db");
  });

  it("applies each migration once, however often the database is opened", async () => {
    const created = await databaseFile();
    file = created;
    const first = await created.open();
    const applied = await versionsOf(first);
    first.close();

    const reopened = await created.open();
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
