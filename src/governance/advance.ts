import type { Invoice, RiskAssessment } from "@/domain/entities";
import type { CaseStatus, Decision } from "@/domain/enums";
import { bpsOf } from "@/governance/bps";
import { type Evidence, injectionSignals, screenSignals } from "@/governance/injection-signals";
import { SCREEN_RULES_HASH } from "@/governance/input-screen";
import { type GovernancePolicy, scoreRateBps } from "@/governance/policy";

/** What governance decided: the only amount a receipt may carry, never the model's proposal. */
export interface GovernedOutcome {
  readonly decision: Decision;
  readonly advanceSompi: bigint;
  readonly status: Extract<CaseStatus, "APPROVED" | "PENDING_APPROVAL" | "REFUSED">;
  /** Governance's own reasons, never the model's: the receipt keeps those apart. */
  readonly reasons: string[];
}

/** advance = amount × min(proposed rate, rate cap) / 10000, then capped per invoice. */
export function cappedAdvance(
  amountSompi: bigint,
  proposedRateBps: number,
  policy: GovernancePolicy,
): bigint {
  const advance = bpsOf(amountSompi, Math.min(proposedRateBps, policy.advanceRateCapBps));
  return advance < policy.invoiceCapSompi ? advance : policy.invoiceCapSompi;
}

/** Every reason is listed, not just the first, so the receipt shows the whole refusal. */
function refusalReasons(
  invoice: Invoice,
  assessment: RiskAssessment,
  policy: GovernancePolicy,
): string[] {
  const reasons: string[] = [];
  if (assessment.decision === "refuse") {
    reasons.push("The risk model refused the invoice.");
  }
  const usualAddress = policy.supplierWhitelist[invoice.supplierSiren];
  if (usualAddress === undefined) {
    reasons.push("Supplier SIREN is not on the whitelist.");
  } else if (usualAddress !== invoice.supplierAddress) {
    // Fake-supplier fraud: a real invoice resubmitted with the fraudster's own address.
    reasons.push("Supplier address is not the usual address on file.");
  }
  return reasons;
}

/** The rate the score earns caps the proposal, and so does the cap, which no band exceeds. */
function capReasons(
  advanceSompi: bigint,
  { advanceRateBps }: RiskAssessment,
  { rateBps, policy }: { rateBps: number; policy: GovernancePolicy },
): string[] {
  const reasons: string[] = [];
  if (advanceRateBps > rateBps) {
    reasons.push(
      `Advance rate capped by policy: ${advanceRateBps} bps proposed, ${rateBps} bps applied.`,
    );
  }
  if (advanceSompi === policy.invoiceCapSompi) {
    reasons.push(`Advance is at the cap per invoice of ${policy.invoiceCapSompi} sompi.`);
  }
  return reasons;
}

/**
 * Any sign of steering sends the grant to a human, whatever the model answered: a document that
 * fooled the model leaves it unaware, so its own suspiciousContent can only add to the signs. A
 * sign holds the case instead of refusing it, so a false alarm does not cost an honest supplier
 * its advance, and the human sees the same capped amount the code would pay.
 */
function approvalReasons(
  advanceSompi: bigint,
  signals: readonly string[],
  policy: GovernancePolicy,
): string[] {
  const reasons: string[] = [];
  if (advanceSompi > policy.approvalThresholdSompi) {
    reasons.push(
      `Advance above the human approval threshold of ${policy.approvalThresholdSompi} sompi.`,
    );
  }
  if (signals.length > 0) {
    reasons.push(...signals, "Held for a human: the case shows signs of an attempt to steer it.");
  }
  return reasons;
}

/**
 * A refusal still records what the screen found: the case is closed, but whoever reads its receipt
 * learns that its document or research tried to steer the model.
 */
function refusal(reasons: string[], evidence: Evidence): GovernedOutcome {
  return {
    decision: "refuse",
    advanceSompi: 0n,
    status: "REFUSED",
    reasons: [...reasons, ...screenSignals(evidence)],
  };
}

/**
 * Even a grant with nothing to add says why no human was needed: a receipt is never silent. It
 * says what the code recognised, not that the case is clean: the screen misses what it does not
 * know.
 */
const UNHELD =
  "Approved without a human: under the approval threshold, with no sign of steering the code recognises.";

/**
 * The model proposes, this decides. A refusal always advances zero; a grant always advances more
 * than zero, at most the capped amount, and is paid without a human only under the threshold and
 * with no sign of steering in the evidence or in the answer.
 */
export function decideAdvance(
  evidence: Evidence,
  assessment: RiskAssessment,
  policy: GovernancePolicy,
): GovernedOutcome {
  if (policy.screenRulesHash !== SCREEN_RULES_HASH) {
    // Its receipt would name a screen that never ran.
    throw new Error("The policy names screen rules other than the ones this code applies.");
  }
  const { invoice } = evidence;
  const refused = refusalReasons(invoice, assessment, policy);
  if (refused.length > 0) {
    return refusal(refused, evidence);
  }
  const earned = scoreRateBps(policy, assessment.score);
  if (earned === null) {
    return refusal(
      [`A score of ${assessment.score} is under every score band of the policy: no advance.`],
      evidence,
    );
  }
  const rateBps = Math.min(assessment.advanceRateBps, earned);
  const advanceSompi = cappedAdvance(invoice.amount, rateBps, policy);
  if (advanceSompi === 0n) {
    return refusal(["The capped advance is zero."], evidence);
  }
  const signals = injectionSignals(evidence, assessment, policy);
  const approval = approvalReasons(advanceSompi, signals, policy);
  return {
    decision: "grant",
    advanceSompi,
    status: approval.length > 0 ? "PENDING_APPROVAL" : "APPROVED",
    reasons: [
      ...capReasons(advanceSompi, assessment, { rateBps, policy }),
      ...(approval.length > 0 ? approval : [UNHELD]),
    ],
  };
}
