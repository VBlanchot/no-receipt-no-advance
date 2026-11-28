import { describe, expect, it } from "vitest";

import { bpsOf } from "@/governance/bps";

describe("bpsOf", () => {
  it("takes 90 % of 10 000 KAS", () => {
    expect(bpsOf(1_000_000_000_000n, 9_000)).toBe(900_000_000_000n);
  });

  it("drops the fraction of a sompi instead of rounding it up", () => {
    expect(bpsOf(12_345n, 9_000)).toBe(11_110n);
    expect(bpsOf(1n, 9_999)).toBe(0n);
  });

  it("stays exact above 2^53, where a float would lose sompi", () => {
    const amount = 2_870_000_000_000_000_011n;

    expect(bpsOf(amount, 9_000)).toBe(2_583_000_000_000_000_009n);
    expect(BigInt(Math.floor(Number(amount) * 0.9))).not.toBe(2_583_000_000_000_000_009n);
  });

  it("refuses a fractional rate rather than rounding it", () => {
    expect(() => bpsOf(1_000_000_000_000n, 9_000.5)).toThrow(RangeError);
  });
});
