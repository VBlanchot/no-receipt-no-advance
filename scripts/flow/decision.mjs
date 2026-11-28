// The decision side of the receipt-bound flow. A demo invoice goes through the application's own
// workflow, so the receipt the chain is asked to honour is the one governance and buildReceipt
// produce, not a stand-in. No model is called and no research is attached: the risk agent answers
// from the frozen seed of the demo case, and the receipt says so (source "seed", no usage).
import { randomBytes } from "node:crypto";

import { DEMO_CASES, seedAssessmentFor } from "../../src/agents/demo-cases.ts";
import { sourcesHash } from "../../src/agents/research/sources-hash.ts";
import { assessRisk } from "../../src/agents/risk-agent.ts";
import { DecisionReceipt, Invoice } from "../../src/domain/entities.ts";
import { InvoiceRegistry } from "../../src/governance/double-financing.ts";
import { CURRENT_POLICY } from "../../src/governance/policy.ts";
import { FinancingWorkflow } from "../../src/workflows/financing.ts";

const HMAC_SECRET_BYTES = 32;

/**
 * A company nobody researched: no fact, and a trace that says so with what a trace can hold.
 * "cache" because nothing was asked live, and the hash of an empty list of sources, which anyone
 * can recompute: the absence of research is in the inputs the receipt commits to.
 *
 * @param {string} readAt ISO instant
 */
function unresearched(readAt) {
  const trace = { engine: "vane", mode: "cache", sourcesHash: sourcesHash([]), queriedAt: readAt };
  return { trace, facts: [] };
}

/**
 * The application's workflow with the rules in force, on the given ledger. The HMAC secret is
 * drawn for the run and forgotten with it: the client reference of a published receipt can then
 * be linked back to nothing.
 *
 * @param {import("../../src/financing-ledger/types.ts").FinancingLedger} ledger
 * @param {() => Date} now
 */
export function demoWorkflow(ledger, now) {
  /** @type {import("../../src/workflows/decision.ts").AssessRisk} */
  const assess = ({ invoice, documentText }) => {
    const company = unresearched(now().toISOString());
    return assessRisk(
      { invoice, documentText, research: { supplier: company, debtor: company } },
      { provider: null, seedFor: seedAssessmentFor },
    );
  };
  return new FinancingWorkflow({
    ledger,
    policy: CURRENT_POLICY,
    assess,
    registry: new InvoiceRegistry(),
    cases: new Map(),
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
  const demo = DEMO_CASES.find((known) => known.key === key);
  if (demo === undefined) {
    throw new Error(`No demo case is called "${key}".`);
  }
  const decided = await workflow.submit(Invoice.parse(demo.invoice), demo.documentText);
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
