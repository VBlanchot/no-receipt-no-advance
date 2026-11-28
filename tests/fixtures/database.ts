// The databases of the tests: libSQL in memory, gone with the test, or a file in a folder of its
// own, for what two instances, or one before and after a restart, must share.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openDatabase } from "@/infrastructure/database/database";

export const IN_MEMORY = ":memory:";

export function memoryDatabase() {
  return openDatabase({ DATABASE_URL: IN_MEMORY });
}

/**
 * Close every client on it before `remove`. Windows releases a closed SQLite file a moment later,
 * so the removal retries.
 */
export async function databaseFile() {
  const folder = await mkdtemp(join(tmpdir(), "proofpay-"));
  const url = `file:${join(folder, "proofpay.db")}`;
  return {
    url,
    open: () => openDatabase({ DATABASE_URL: url }),
    remove: () => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }),
  };
}
