/**
 * A case as the API answers it and as the pages show it: one shape for every step, so no screen
 * can leave out the ledger, the escrow mode or the source of the decision (rule 7).
 *
 * It computes nothing: every value is read from the case, the ledger or the policy. Amounts stay
 * bigint here; apiHandler writes them as decimal strings.
 */
import type { DecisionReceipt } from "@/domain/entities";
import { receiptHash } from "@/financing-ledger/receipt";
import type { FinancingLedger } from "@/financing-ledger/types";
import type { GovernancePolicy } from "@/governance/policy";
import type { DecidedCase } from "@/workflows/decision";

/** What a case is shown with: where its funds go, and the rules it was decided under. */
export interface CaseContext {
  readonly ledger: Pick<FinancingLedger, "mode" | "escrowMode">;
  readonly policy: GovernancePolicy;
}

/**
 * The model answered once, for the first receipt: a human decision chains a new receipt that
 * bills nothing, so the first one says which model spoke, from which source, and what it cost.
 */
function aiOf({ source, model, usage }: DecisionReceipt) {
  return { source, model: { provider: model.provider, name: model.name }, usage };
}

/**
 * Of the whitelist only the entry of this supplier leaves: the list names every supplier, and a
 * case concerns one. Null when the supplier is not on it. Next to the address the invoice asks
 * to be paid at, it shows the fake-supplier fraud without a word.
 */
function rulesOf(policy: GovernancePolicy, supplierSiren: string) {
  const {
    version,
    advanceRateCapBps,
    scoreBands,
    invoiceCapSompi,
    approvalThresholdSompi,
    financierFeeBps,
  } = policy;
  return {
    version,
    advanceRateCapBps,
    scoreBands,
    invoiceCapSompi,
    approvalThresholdSompi,
    financierFeeBps,
    usualSupplierAddress: policy.supplierWhitelist[supplierSiren] ?? null,
  };
}

/**
 * `proposal` is what the model asked for and `decision` what governance granted: shown side by
 * side, a capped advance needs no explanation. Of the hashed inputs only the research trace
 * leaves: the salt is what keeps an inputHash over public data from being guessed.
 */
export function caseView(decided: DecidedCase, { ledger, policy }: CaseContext) {
  const chain = [...decided.previousReceipts, decided.receipt];
  return {
    id: decided.id,
    status: decided.status,
    invoice: decided.invoice,
    ledger: { mode: ledger.mode, escrowMode: ledger.escrowMode },
    ai: aiOf(decided.previousReceipts[0] ?? decided.receipt),
    research: decided.inputs.research,
    proposal: decided.proposal,
    governance: rulesOf(policy, decided.invoice.supplierSiren),
    decision: decided.receipt.output,
    /** Oldest first: the last one is the decision in force. */
    receipts: chain.map((receipt) => ({ hash: receiptHash(receipt), receipt })),
    escrow: decided.escrow ?? null,
    repayment: decided.repayment ?? null,
    txids: decided.txids,
  };
}
