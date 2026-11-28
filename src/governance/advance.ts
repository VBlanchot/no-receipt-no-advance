import type { Invoice, RiskAssessment } from "@/domain/entities";
import type { CaseStatus, Decision } from "@/domain/enums";
import { bpsOf } from "@/governance/bps";
import type { GovernancePolicy } from "@/governance/policy";

/** What governance decided: the only amount a receipt may carry, never the model's proposal. */
export interface GovernedOutcome {
  readonly decision: Decision;
  readonly advanceSompi: bigint;
  readonly status: Extract<CaseStatus, "APPROVED" | "PENDING_APPROVAL" | "REFUSED">;
  /** The model's reasons, then the ones governance added, in the order the receipt keeps. */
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

function capReasons(
  advanceSompi: bigint,
  assessment: RiskAssessment,
  policy: GovernancePolicy,
): string[] {
  const reasons: string[] = [];
  if (assessment.advanceRateBps > policy.advanceRateCapBps) {
    reasons.push(
      `Advance rate capped by policy: ${assessment.advanceRateBps} bps proposed, ${policy.advanceRateCapBps} bps applied.`,
    );
  }
  if (advanceSompi === policy.invoiceCapSompi) {
    reasons.push(`Advance is at the cap per invoice of ${policy.invoiceCapSompi} sompi.`);
  }
  return reasons;
}

/**
 * suspiciousContent comes from the model, which may itself be the victim of the injection it
 * reports: the flag can only add a control, never lift one. It sends the case to a human instead
 * of refusing it, so a false alarm does not cost an honest supplier its advance.
 */
function approvalReasons(
  advanceSompi: bigint,
  assessment: RiskAssessment,
  policy: GovernancePolicy,
): string[] {
  const reasons: string[] = [];
  if (advanceSompi > policy.approvalThresholdSompi) {
    reasons.push(
      `Advance above the human approval threshold of ${policy.approvalThresholdSompi} sompi.`,
    );
  }
  if (assessment.suspiciousContent) {
    reasons.push("Suspicious content reported by the model: a human must approve.");
  }
  return reasons;
}

function refusal(assessment: RiskAssessment, reasons: string[]): GovernedOutcome {
  return {
    decision: "refuse",
    advanceSompi: 0n,
    status: "REFUSED",
    reasons: [...assessment.reasons, ...reasons],
  };
}

/**
 * The model proposes, this decides. A refusal always advances zero; a grant always advances more
 * than zero, at most the capped amount, and is paid without a human only under the threshold.
 */
export function decideAdvance(
  invoice: Invoice,
  assessment: RiskAssessment,
  policy: GovernancePolicy,
): GovernedOutcome {
  const refused = refusalReasons(invoice, assessment, policy);
  if (refused.length > 0) {
    return refusal(assessment, refused);
  }
  const advanceSompi = cappedAdvance(invoice.amount, assessment.advanceRateBps, policy);
  if (advanceSompi === 0n) {
    return refusal(assessment, ["The capped advance is zero."]);
  }
  const approval = approvalReasons(advanceSompi, assessment, policy);
  return {
    decision: "grant",
    advanceSompi,
    status: approval.length > 0 ? "PENDING_APPROVAL" : "APPROVED",
    reasons: [...assessment.reasons, ...capReasons(advanceSompi, assessment, policy), ...approval],
  };
}
