// The decision side of the receipt-bound flow. A demo invoice goes through the application's own
// workflow, so the receipt the chain is asked to honour is the one governance and buildReceipt
// produce, not a stand-in. No model is called and no research is attached: the risk agent answers
// from the frozen seed of the demo case, and the receipt says so (source "seed", no usage).
import { randomBytes } from "node:crypto";

import { demoSubmission, seedAssessmentFor } from "../../src/agents/demo-cases.ts";
import { recallCase } from "../../src/agents/research/recall.ts";
import { memoryCache } from "../../src/agents/research/research-cache.ts";
import { assessRisk } from "../../src/agents/risk-agent.ts";
import { DecisionReceipt } from "../../src/domain/entities.ts";
import { CURRENT_POLICY } from "../../src/governance/policy.ts";
import { SqlCaseStore } from "../../src/infrastructure/database/case-store.ts";
import { openDatabase } from "../../src/infrastructure/database/database.ts";
import { SqlInvoiceRegistry } from "../../src/infrastructure/database/invoice-registry.ts";
import { FinancingWorkflow } from "../../src/workflows/financing.ts";

const HMAC_SECRET_BYTES = 32;

/**
 * The application's workflow with the rules in force, on the given ledger. The HMAC secret is
 * drawn for the run and forgotten with it: the client reference of a published receipt can then
 * be linked back to nothing.
 *
 * The research is recalled the way the offline application recalls it, from a cache that holds
 * nothing: no fact, and a trace that says so ("cache", the hash of an empty list of sources), so
 * the absence of research is in the inputs the receipt commits to.
 *
 * The database is in memory: a run records its cases on chain and in docs/proofs, and leaves
 * nothing in the application's own database.
 *
 * @param {import("../../src/financing-ledger/types.ts").FinancingLedger} ledger
 * @param {() => Date} now
 */
export async function demoWorkflow(ledger, now) {
  const unresearched = { cache: memoryCache(), clock: now };
  /** @type {import("../../src/workflows/decision.ts").AssessRisk} */
  const assess = async ({ invoice, documentText }) => {
    const research = await recallCase(unresearched, invoice.supplierSiren, invoice.debtorSiren);
    return assessRisk(
      { invoice, documentText, research },
      { provider: null, seedFor: seedAssessmentFor },
    );
  };
  const database = await openDatabase({ DATABASE_URL: ":memory:" });
  return new FinancingWorkflow({
    ledger,
    policy: CURRENT_POLICY,
    assess,
    registry: new SqlInvoiceRegistry(database),
    cases: new SqlCaseStore(database),
    hmacSecret: randomBytes(HMAC_SECRET_BYTES).toString("hex"),
    now,
    random: randomBytes,
  });
}

/**
 * Funds can only be locked on a decision that grants an advance with no human left to ask: any
 * other outcome stops the run here, before a key is used.
 *
 * @param {FinancingWorkflow} workflow
 * @param {string} key the `key` of one of DEMO_CASES
 */
export async function decideDemoCase(workflow, key) {
  const demo = demoSubmission(key);
  if (demo === null) {
    throw new Error(`No demo case is called "${key}".`);
  }
  const decided = await workflow.submit(demo.invoice, demo.documentText);
  if (decided.status !== "APPROVED") {
    throw new Error(`The "${key}" demo case is ${decided.status}: there is no advance to lock.`);
  }
  return decided;
}

/**
 * The smallest forgery: one character of the input hash, so the receipt is still well formed and
 * claims the same amount for the same supplier. Only its hash, hence the commitment, differs.
 *
 * @param {import("../../src/domain/entities.ts").DecisionReceipt} receipt
 */
export function tamperOneByte(receipt) {
  const other = receipt.inputHash.startsWith("0") ? "1" : "0";
  return DecisionReceipt.parse({ ...receipt, inputHash: other + receipt.inputHash.slice(1) });
}
