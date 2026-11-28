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
import { InvoiceRegistry } from "@/governance/double-financing";
import { CURRENT_POLICY } from "@/governance/policy";
import { assessFromEnv, type AssessWiring } from "@/infrastructure/composition/assess";
import { loadEnv } from "@/infrastructure/config/env";
import { createLogger } from "@/infrastructure/logger";
import { FinancingWorkflow } from "@/workflows/financing";

const HMAC_SECRET_BYTES = 32;

export interface FinancingService {
  readonly workflow: FinancingWorkflow;
  /** The ledger the workflow writes to: its mode is shown (rule 7), its anchors are read back. */
  readonly ledger: FinancingLedger;
}

/**
 * One ledger, one invoice registry, one case store and one workflow over them, from what the
 * environment says. Without HMAC_SECRET a key is drawn here: it lasts as long as the cases it
 * names, which are kept in memory, and no default secret has to exist in the repository.
 */
export async function buildFinancingService(wiring: AssessWiring): Promise<FinancingService> {
  const { env, fetchImpl, now } = wiring;
  const ledger = await selectLedger({
    env,
    now,
    web: { fetch: fetchImpl, sleep },
    loadSdk: loadKaspaSdk,
  });
  const workflow = new FinancingWorkflow({
    ledger,
    policy: CURRENT_POLICY,
    assess: assessFromEnv(wiring),
    registry: new InvoiceRegistry(),
    cases: new Map(),
    hmacSecret: env.HMAC_SECRET ?? randomBytes(HMAC_SECRET_BYTES).toString("hex"),
    now,
    random: randomBytes,
  });
  return { workflow, ledger };
}

declare global {
  /** Set and read by `financingService` only. */
  var nrnaFinancingService: Promise<FinancingService> | undefined;
}

/**
 * The service of this server process, built at the first call.
 *
 * This is the one deliberate process-wide holder of the application. The cases, the invoice
 * registry and the mock ledger live in memory, so two services would be two worlds: a case
 * opened by one route and unknown to the next, an invoice financed twice. A constant of this
 * module would not do: `next dev` evaluates the module again for each route it compiles, and a
 * production build may copy it into several bundles. `globalThis` is what all the copies share.
 *
 * A start that failed is not kept, so a node that was unreachable is tried again at the next
 * request instead of answering the same failure until the process is restarted.
 */
export function financingService(): Promise<FinancingService> {
  globalThis.nrnaFinancingService ??= Promise.resolve()
    .then(() =>
      buildFinancingService({
        env: loadEnv(),
        fetchImpl: fetch,
        now: () => new Date(),
        cache: fileCache(),
        log: createLogger("financing"),
      }),
    )
    .catch((failure: unknown) => {
      globalThis.nrnaFinancingService = undefined;
      throw failure;
    });
  return globalThis.nrnaFinancingService;
}
