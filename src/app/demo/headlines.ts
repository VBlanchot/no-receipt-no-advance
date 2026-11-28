/**
 * One plain sentence per step, read from the case itself, so a visitor who knows nothing of
 * receipts or covenants still follows the story. The details under it stay what they were: these
 * sentences only restate them, they never add a fact.
 */
import type { CaseJson } from "@/app/demo/demo-api";
import { kas, percent } from "@/app/demo/format";

const HELD = "PENDING_APPROVAL";
const REFUSED = "REFUSED";

/** A cap lowers an amount; it never explains why a case is held or refused. */
const CAP_REASON = /^Advance (rate capped|is at the cap)/;

/**
 * The reason a visitor needs: the first one that is not a cap. A receipt written before
 * governance kept its own reasons has none to quote.
 */
function decisiveReason({ decision }: CaseJson): string {
  if (!("governanceReasons" in decision)) {
    return "";
  }
  const reasons = decision.governanceReasons;
  return reasons.find((reason) => !CAP_REASON.test(reason)) ?? reasons[0] ?? "";
}

export function aiHeadline({ proposal }: CaseJson): string {
  const opinion =
    proposal.decision === "grant" ? "financing this invoice" : "refusing this invoice";
  return `The AI suggests ${opinion}: score ${proposal.score}/100, advance of ${percent(proposal.advanceRateBps)}. It only suggests.`;
}

export function rulesHeadline(view: CaseJson): string {
  if (view.status === REFUSED) {
    return `The rules refuse the advance. ${decisiveReason(view)}`;
  }
  if (view.status === HELD) {
    return `The rules hold the case for a human. ${decisiveReason(view)}`;
  }
  return `The rules grant ${kas(view.decision.advanceSompi)}, whatever the AI asked for.`;
}

export function receiptHeadline({ receipts }: CaseJson): string {
  const hash = receipts.at(-1)?.hash ?? "";
  return `The decision is sealed in a receipt with fingerprint ${hash.slice(0, 8)}…: change one character and it no longer matches.`;
}

/** Rule 7: the mock ledger is never described as Kaspa enforcing anything. */
function lockSentence({ ledger, decision }: CaseJson): string {
  const amount = kas(decision.advanceSompi);
  if (ledger.escrowMode === "covenant") {
    return `Kaspa locks ${amount} at an address built from that fingerprint. The network itself only lets it go to the supplier's usual address, for that exact amount.`;
  }
  return `${amount} are locked on a simulated ledger. On Kaspa testnet the network itself enforces the amount and the recipient.`;
}

/** Nothing is locked before the financier confirms, so the sentence must not say otherwise. */
export function advanceHeadline(view: CaseJson): string {
  if (view.status === REFUSED) {
    return "Nothing is locked: no advance was granted.";
  }
  if (view.escrow === null) {
    return `Nothing is locked yet. Once confirmed: ${lockSentence(view)}`;
  }
  return lockSentence(view);
}

export function settlementHeadline({ status, invoice, repayment }: CaseJson): string {
  if (status === "EXPIRED") {
    return "The deadline passed without the advance: the locked funds went back to the financier.";
  }
  if (repayment === null) {
    return "The supplier has its advance. The debtor pays at the due date, or the deadline passes.";
  }
  return `The debtor paid ${kas(invoice.amount)}: ${kas(repayment.financierSompi)} to the financier, ${kas(repayment.supplierSompi)} to the supplier.`;
}
