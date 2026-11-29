/**
 * The composition root: the one place where the environment becomes the objects the API routes
 * call. It lives in infrastructure/ because it is configuration, and because every other layer
 * may be imported from here while none imports this one.
 *
 * Server only: it reads the environment and files, and with LEDGER=kaspa a private key. Only
 * route handlers and server components may import it.
 */
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { fileCache } from "@/agents/research/research-cache";
import { loadKaspaSdk, selectLedger } from "@/financing-ledger/index";
import type { FinancingLedger } from "@/financing-ledger/types";
import { CURRENT_POLICY, type GovernancePolicy } from "@/governance/policy";
import { caseView } from "@/infrastructure/case-view";
import { assessFromEnv, type AssessWiring } from "@/infrastructure/composition/assess";
import { loadEnv } from "@/infrastructure/config/env";
import { SqlCaseStore } from "@/infrastructure/database/case-store";
import { type Database, openDatabase, resetDatabase } from "@/infrastructure/database/database";
import { DomainError } from "@/infrastructure/errors";
import { SqlInvoiceRegistry } from "@/infrastructure/database/invoice-registry";
import { SqlMockBook } from "@/infrastructure/database/mock-book";
import { createLogger } from "@/infrastructure/logger";
import type { DecidedCase } from "@/workflows/decision";
import { FinancingWorkflow } from "@/workflows/financing";

const HMAC_SECRET_BYTES = 32;

export interface FinancingService {
  readonly workflow: FinancingWorkflow;
  /** The ledger the workflow writes to: its mode is shown (rule 7), its anchors are read back. */
  readonly ledger: FinancingLedger;
  /** The rules every case of this process is decided under: shown next to what they capped. */
  readonly policy: GovernancePolicy;
  /** Where the cases, the invoice registry and the mock ledger are kept. */
  readonly database: Database;
}

/**
 * One ledger, one invoice registry, one case store and one workflow over them, from what the
 * environment says, on the given database. Without HMAC_SECRET a key is drawn here, so no default
 * secret has to exist in the repository: it lasts as long as the process.
 *
 * The database is opened by the caller, which owns it: the service of the process opens the one
 * the environment names, and a test can close its own, or open the same file again to restart.
 */
export async function buildFinancingService(
  wiring: AssessWiring,
  database: Database,
): Promise<FinancingService> {
  const { env, fetchImpl, now } = wiring;
  const ledger = await selectLedger({
    env,
    now,
    web: { fetch: fetchImpl, sleep },
    loadSdk: loadKaspaSdk,
    mockBook: new SqlMockBook(database),
  });
  const policy = CURRENT_POLICY;
  const workflow = new FinancingWorkflow({
    ledger,
    policy,
    assess: assessFromEnv(wiring),
    registry: new SqlInvoiceRegistry(database),
    cases: new SqlCaseStore(database),
    hmacSecret: env.HMAC_SECRET ?? randomBytes(HMAC_SECRET_BYTES).toString("hex"),
    now,
    random: randomBytes,
  });
  return { workflow, ledger, policy, database };
}

/**
 * Empties the demo data so every demo invoice can be submitted again. Only on the mock ledger: on
 * Kaspa, forgetting a case would leave its locked funds with no case to release or refund them.
 */
export async function resetDemoData(): Promise<{ readonly reset: true }> {
  const { ledger, database } = await financingService();
  if (ledger.mode !== "mock") {
    throw new DomainError(
      "RESET_REFUSED",
      "Demo data can only be reset on the mock ledger: on Kaspa, a forgotten case would strand its locked funds.",
    );
  }
  await resetDatabase(database);
  return { reset: true };
}

declare global {
  /** Set and read by `financingService` only. */
  var nrnaFinancingService: Promise<FinancingService> | undefined;
}

/**
 * The service of this server process, built at the first call, on the database the environment
 * names.
 *
 * This is the one deliberate process-wide holder of the application. The cases, the invoice
 * registry and the mock ledger are in the database, but the per-case lock of the workflow is in
 * the process: two services would let two steps of one case run at once. A constant of this
 * module would not do: `next dev` evaluates the module again for each route it compiles, and a
 * production build may copy it into several bundles. `globalThis` is what all the copies share.
 *
 * A start that failed is not kept, so a node that was unreachable is tried again at the next
 * request instead of answering the same failure until the process is restarted.
 */
export function financingService(): Promise<FinancingService> {
  globalThis.nrnaFinancingService ??= Promise.resolve()
    .then(async () => {
      const env = loadEnv();
      const wiring = {
        env,
        fetchImpl: fetch,
        now: () => new Date(),
        cache: fileCache(),
        log: createLogger("financing"),
      };
      return buildFinancingService(wiring, await openDatabase(env));
    })
    .catch((failure: unknown) => {
      globalThis.nrnaFinancingService = undefined;
      throw failure;
    });
  return globalThis.nrnaFinancingService;
}

/**
 * Runs one step on the service of the process and answers with the case as every route and page
 * shows it. The single way out for a case, so the ledger, the escrow mode and the rules in force
 * travel with each answer and no caller can leave them out (rule 7).
 */
export async function answerCase(
  step: (workflow: FinancingWorkflow) => DecidedCase | Promise<DecidedCase>,
): Promise<ReturnType<typeof caseView>> {
  const { workflow, ...context } = await financingService();
  return caseView(await step(workflow), context);
}
