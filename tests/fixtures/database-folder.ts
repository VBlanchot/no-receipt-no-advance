// Vitest global setup: one folder for every database file of the run, removed once the run is
// over. Not test by test: on Windows libSQL releases a closed file seconds later, and by the end
// of the run the workers that held them have exited.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    databaseFolder: string;
  }
}

export default async function setup(project: TestProject) {
  const folder = await mkdtemp(join(tmpdir(), "proofpay-tests-"));
  project.provide("databaseFolder", folder);
  return () => rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}
