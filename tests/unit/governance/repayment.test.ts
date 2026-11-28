import { describe, expect, it } from "vitest";

import { GovernancePolicy } from "@/governance/policy";
import { splitRepayment } from "@/governance/repayment";

import { policyJson } from "../../fixtures/batipro";

const policy = GovernancePolicy.parse(policyJson);
const batipro = {
  invoiceSompi: 1_000_000_000_000n,
  advanceSompi: 900_000_000_000n,
  paidSompi: 1_000_000_000_000n,
};

describe("splitRepayment", () => {
  it("gives the financier its advance plus 2 % of the invoice, and BatiPro the balance", () => {
    expect(splitRepayment(batipro, policy)).toEqual({
      financierSompi: 920_000_000_000n,
      supplierSompi: 80_000_000_000n,
    });
  });

  it("drops the fraction of a sompi from the fee, in favour of the supplier", () => {
    const split = splitRepayment(
      { invoiceSompi: 12_345n, advanceSompi: 11_110n, paidSompi: 12_345n },
      policy,
    );

    expect(split).toEqual({ financierSompi: 11_356n, supplierSompi: 989n });
  });

  it.each([
    [12_345n, 11_110n],
    [9_007_199_254_740_993n, 8_106_479_329_266_893n],
    [2_870_000_000_000_000_011n, 2_583_000_000_000_000_009n],
  ])("splits %s sompi paid into two parts that sum to it exactly", (paidSompi, advanceSompi) => {
    const split = splitRepayment({ invoiceSompi: paidSompi, advanceSompi, paidSompi }, policy);

    expect(split.financierSompi + split.supplierSompi).toBe(paidSompi);
  });

  it("stays exact above 2^53, where a float would lose sompi of the fee", () => {
    const paidSompi = 2_870_000_000_000_000_011n;
    const split = splitRepayment({ invoiceSompi: paidSompi, advanceSompi: 1n, paidSompi }, policy);

    expect(split.financierSompi).toBe(57_400_000_000_000_001n);
  });

  it("refuses a payment one sompi above the invoice, which the financier would pay out", () => {
    expect(() => splitRepayment({ ...batipro, paidSompi: 1_000_000_000_001n }, policy)).toThrow(
      expect.objectContaining({
        code: "GOVERNANCE_REFUSED",
        message: "Repayment refused: 1000000000001 sompi paid, 1000000000000 sompi invoiced.",
      }),
    );
  });

  it("leaves the supplier nothing when the debtor pays exactly what the financier is owed", () => {
    const split = splitRepayment({ ...batipro, paidSompi: 920_000_000_000n }, policy);

    expect(split).toEqual({ financierSompi: 920_000_000_000n, supplierSompi: 0n });
  });

  it("refuses a payment below what the financier is owed", () => {
    expect(() => splitRepayment({ ...batipro, paidSompi: 919_999_999_999n }, policy)).toThrow(
      expect.objectContaining({
        code: "GOVERNANCE_REFUSED",
        message:
          "Repayment refused: 919999999999 sompi paid, 920000000000 sompi owed to the financier.",
      }),
    );
  });
});
