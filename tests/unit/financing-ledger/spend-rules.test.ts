import { describe, expect, it } from "vitest";

import { Escrow } from "@/domain/entities";
import {
  checkSpend,
  isBeforeDeadline,
  type Payment,
  type Spend,
} from "@/financing-ledger/spend-rules";

import { escrowJson, SUPPLIER_ADDRESS } from "../../fixtures/batipro";

const FINANCIER_ADDRESS = "kaspatest:qzfinancier7ulu4c25dh7fzec9zjyrmlhnkzrg4wmf89q7gzr3gfrs";
const STRANGER_ADDRESS = "kaspatest:qqstranger7ulu4c25dh7fzec9zjyrmlhnkzrg4wmf89q7gzr3gfrsj";

/** 900 000 000 000 sompi for BatiPro, to be released before 2027-01-27T00:00:00Z. */
const escrow = Escrow.parse(escrowJson);
const AT_DEADLINE = new Date(escrow.deadline);
const BEFORE_DEADLINE = new Date(AT_DEADLINE.getTime() - 1);

const ACCEPTED = { accepted: true };

function refused(reason: string) {
  return { accepted: false, reason };
}

function check(kind: Spend["kind"], payments: Payment[], now = BEFORE_DEADLINE) {
  return checkSpend(escrow, FINANCIER_ADDRESS, { kind, payments, now });
}

describe("isBeforeDeadline", () => {
  it("holds until the last millisecond before the deadline", () => {
    expect(isBeforeDeadline(escrow, BEFORE_DEADLINE)).toBe(true);
  });

  it("stops at the deadline itself", () => {
    expect(isBeforeDeadline(escrow, AT_DEADLINE)).toBe(false);
  });
});

describe("checkSpend, advance", () => {
  it("accepts the escrow amount paid to the supplier of the escrow", () => {
    expect(check("advance", [{ to: SUPPLIER_ADDRESS, sompi: escrow.amount }])).toEqual(ACCEPTED);
  });

  it.each([STRANGER_ADDRESS, FINANCIER_ADDRESS])("refuses an advance paid to %s", (to) => {
    expect(check("advance", [{ to, sompi: escrow.amount }])).toEqual(refused("wrong-destination"));
  });

  it.each([escrow.amount + 1n, escrow.amount - 1n, 0n])(
    "refuses an advance of %s sompi, which is not the escrow amount",
    (sompi) => {
      expect(check("advance", [{ to: SUPPLIER_ADDRESS, sompi }])).toEqual(refused("wrong-amount"));
    },
  );

  it("refuses an advance that pays nobody", () => {
    expect(check("advance", [])).toEqual(refused("wrong-amount"));
  });

  it("refuses an advance that also pays a stranger, even when the supplier gets its amount", () => {
    const payments = [
      { to: SUPPLIER_ADDRESS, sompi: escrow.amount },
      { to: STRANGER_ADDRESS, sompi: 1n },
    ];

    expect(check("advance", payments)).toEqual(refused("wrong-destination"));
  });

  it("refuses a negative payment that would hide an overpayment in the total", () => {
    const payments = [
      { to: SUPPLIER_ADDRESS, sompi: escrow.amount + 5n },
      { to: SUPPLIER_ADDRESS, sompi: -5n },
    ];

    expect(check("advance", payments)).toEqual(refused("wrong-amount"));
  });
});

describe("checkSpend, expire", () => {
  const refund = [{ to: FINANCIER_ADDRESS, sompi: escrow.amount }];

  it("refuses to expire one millisecond before the deadline", () => {
    expect(check("expire", refund, BEFORE_DEADLINE)).toEqual(refused("before-deadline"));
  });

  it.each([AT_DEADLINE, new Date("2027-06-01T00:00:00Z")])(
    "returns the whole escrow to the financier at %s",
    (now) => {
      expect(check("expire", refund, now)).toEqual(ACCEPTED);
    },
  );

  it.each([SUPPLIER_ADDRESS, STRANGER_ADDRESS])("refuses an expiry paid to %s", (to) => {
    expect(check("expire", [{ to, sompi: escrow.amount }], AT_DEADLINE)).toEqual(
      refused("wrong-destination"),
    );
  });

  it("refuses an expiry that returns only a part of the escrow", () => {
    const payments = [{ to: FINANCIER_ADDRESS, sompi: escrow.amount - 1n }];

    expect(check("expire", payments, AT_DEADLINE)).toEqual(refused("wrong-amount"));
  });
});

describe("checkSpend, repay", () => {
  function split(financierSompi: bigint, supplierSompi: bigint): Payment[] {
    return [
      { to: FINANCIER_ADDRESS, sompi: financierSompi },
      { to: SUPPLIER_ADDRESS, sompi: supplierSompi },
    ];
  }

  it("accepts stake and fee for the financier and the balance for the supplier", () => {
    expect(check("repay", split(920_000_000_000n, 80_000_000_000n))).toEqual(ACCEPTED);
  });

  it("accepts a repayment that leaves the supplier nothing", () => {
    expect(check("repay", split(escrow.amount, 0n))).toEqual(ACCEPTED);
  });

  it("accepts a repayment after the deadline: a late debtor still pays", () => {
    expect(check("repay", split(920_000_000_000n, 80_000_000_000n), AT_DEADLINE)).toEqual(ACCEPTED);
  });

  it("refuses a repayment that gives the financier less than it advanced", () => {
    expect(check("repay", split(escrow.amount - 1n, 80_000_000_000n))).toEqual(
      refused("wrong-amount"),
    );
  });

  it("refuses a repayment with a negative part", () => {
    expect(check("repay", split(920_000_000_000n, -1n))).toEqual(refused("wrong-amount"));
  });

  it("refuses a repayment that pays a third party", () => {
    const payments = [
      { to: FINANCIER_ADDRESS, sompi: 920_000_000_000n },
      { to: STRANGER_ADDRESS, sompi: 80_000_000_000n },
    ];

    expect(check("repay", payments)).toEqual(refused("wrong-destination"));
  });
});
