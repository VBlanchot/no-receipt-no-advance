import type { Escrow } from "@/domain/entities";

export interface Payment {
  readonly to: string;
  readonly sompi: bigint;
}

/**
 * What a transaction is, as far as an escrow cares: why it spends, whom it pays and when. The
 * network fee is not a payment: it is the ledger's business.
 */
export interface Spend {
  readonly kind: "advance" | "repay" | "expire";
  readonly payments: readonly Payment[];
  readonly now: Date;
}

type SpendRefusal = "before-deadline" | "wrong-destination" | "wrong-amount";

export type SpendVerdict =
  { readonly accepted: true } | { readonly accepted: false; readonly reason: SpendRefusal };

/** The escrow names the supplier, the amount and the deadline; the financier is who funded it. */
interface Terms {
  readonly escrow: Escrow;
  readonly financierAddress: string;
}

interface Rule {
  readonly timeLocked: boolean;
  readonly payees: (terms: Terms) => readonly string[];
  readonly amountsAllowed: (terms: Terms, spend: Spend) => boolean;
}

function paidTo(spend: Spend, address: string): bigint {
  return spend.payments
    .filter((payment) => payment.to === address)
    .reduce((total, payment) => total + payment.sompi, 0n);
}

const RULES: Record<Spend["kind"], Rule> = {
  advance: {
    timeLocked: false,
    payees: ({ escrow }) => [escrow.supplierAddress],
    amountsAllowed: ({ escrow }, spend) => paidTo(spend, escrow.supplierAddress) === escrow.amount,
  },
  // The debtor pays more than the escrow held, so no total is imposed: the application computes
  // the split. The escrow still imposes who is paid, and that the financier gets its advance back
  // before the supplier gets a balance.
  repay: {
    timeLocked: false,
    payees: ({ escrow, financierAddress }) => [financierAddress, escrow.supplierAddress],
    amountsAllowed: ({ escrow, financierAddress }, spend) =>
      paidTo(spend, financierAddress) >= escrow.amount,
  },
  expire: {
    timeLocked: true,
    payees: ({ financierAddress }) => [financierAddress],
    amountsAllowed: ({ escrow, financierAddress }, spend) =>
      paidTo(spend, financierAddress) === escrow.amount,
  },
};

/**
 * Exported so the workflow can refuse an early expiry with a clear answer before asking the
 * ledger, and does it with the very test the ledger applies, not a copy that could drift.
 */
export function isBeforeDeadline(escrow: Escrow, now: Date): boolean {
  return now.getTime() < Date.parse(escrow.deadline);
}

function refusalOf(terms: Terms, spend: Spend): SpendRefusal | null {
  const rule = RULES[spend.kind];
  if (rule.timeLocked && isBeforeDeadline(terms.escrow, spend.now)) {
    return "before-deadline";
  }
  const payees = rule.payees(terms);
  if (!spend.payments.every((payment) => payees.includes(payment.to))) {
    return "wrong-destination";
  }
  // A negative part would let two payments add up to an allowed total.
  const negative = spend.payments.some((payment) => payment.sompi < 0n);
  return negative || !rule.amountsAllowed(terms, spend) ? "wrong-amount" : null;
}

/**
 * The one statement of what may leave an escrow. It lives outside the mock ledger so that the
 * application can judge a Kaspa transaction with the same function: the simulated chain and the
 * checks on the real one then cannot drift apart. Pure: the clock and the financier are arguments.
 */
export function checkSpend(escrow: Escrow, financierAddress: string, spend: Spend): SpendVerdict {
  const reason = refusalOf({ escrow, financierAddress }, spend);
  return reason === null ? { accepted: true } : { accepted: false, reason };
}
