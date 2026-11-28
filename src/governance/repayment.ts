import { Refusal } from "@/domain/refusal";
import type { RepaymentSplit } from "@/financing-ledger/types";
import { bpsOf } from "@/governance/bps";
import type { GovernancePolicy } from "@/governance/policy";

export interface Repayment {
  /** The fee is a share of the invoice, not of what was paid: it is known from the first day. */
  readonly invoiceSompi: bigint;
  readonly advanceSompi: bigint;
  readonly paidSompi: bigint;
}

/**
 * The financier takes its advance and its fee first, the supplier the balance, so the two parts
 * always sum to what the debtor paid. A payment that does not cover the financier is refused, not
 * shared out: the supplier already holds the advance, so the shortfall would be the financier's.
 * A payment above the invoice is refused too: the amount is only declared by the caller, and the
 * balance is paid out of the financier's wallet.
 */
export function splitRepayment(repayment: Repayment, policy: GovernancePolicy): RepaymentSplit {
  const financierSompi =
    repayment.advanceSompi + bpsOf(repayment.invoiceSompi, policy.financierFeeBps);
  if (repayment.paidSompi < financierSompi) {
    throw new Refusal(
      "GOVERNANCE_REFUSED",
      `Repayment refused: ${repayment.paidSompi} sompi paid, ${financierSompi} sompi owed to the financier.`,
    );
  }
  if (repayment.paidSompi > repayment.invoiceSompi) {
    throw new Refusal(
      "GOVERNANCE_REFUSED",
      `Repayment refused: ${repayment.paidSompi} sompi paid, ${repayment.invoiceSompi} sompi invoiced.`,
    );
  }
  return { financierSompi, supplierSompi: repayment.paidSompi - financierSompi };
}
