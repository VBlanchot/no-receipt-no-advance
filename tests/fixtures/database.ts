// The databases of the tests: libSQL in memory, gone with the test, or a file of its own, for what
// two instances, or one before and after a restart, must share.
import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";

import { inject } from "vitest";

import { openDatabase } from "@/infrastructure/database/database";

export const IN_MEMORY = ":memory:";

export function memoryDatabase() {
  return openDatabase({ DATABASE_URL: IN_MEMORY });
}

/** A new file in the folder of the run (see database-folder.ts), which removes it at the end. */
export async function databaseFile() {
  const folder = await mkdtemp(join(inject("databaseFolder"), "db-"));
  const url = `file:${join(folder, "proofpay.db")}`;
  return { url, open: () => openDatabase({ DATABASE_URL: url }) };
}
