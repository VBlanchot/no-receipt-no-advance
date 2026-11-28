import { describe, expect, it } from "vitest";

import { kas, percent, shareOf, sompi, usd } from "@/app/demo/format";

describe("kas", () => {
  it.each([
    ["1000000000", "10 KAS"],
    ["920000000", "9.2 KAS"],
    ["1", "0.00000001 KAS"],
    ["0", "0 KAS"],
    ["500000000000", "5,000 KAS"],
    ["123456789012345678", "1,234,567,890.12345678 KAS"],
  ])("writes %s sompi as %s", (amount, written) => {
    expect(kas(amount)).toBe(written);
  });

  it("keeps every sompi of an amount no JS number can hold", () => {
    // 2^53 + 1 sompi: a float would round the last digit away.
    expect(kas("9007199254740993")).toBe("90,071,992.54740993 KAS");
  });

  it("refuses what is not a whole number of sompi", () => {
    expect(() => kas("1.5")).toThrow(SyntaxError);
  });
});

describe("sompi", () => {
  it("groups the digits so an amount can be read to the sompi", () => {
    expect(sompi("920000000")).toBe("920,000,000 sompi");
    expect(sompi("0")).toBe("0 sompi");
  });
});

describe("percent", () => {
  it.each([
    [9000, "90 %"],
    [10_000, "100 %"],
    [200, "2 %"],
    [9050, "90.5 %"],
    [1, "0.01 %"],
    [0, "0 %"],
  ])("writes %i basis points as %s", (bps, written) => {
    expect(percent(bps)).toBe(written);
  });
});

describe("shareOf", () => {
  it("says what share of the invoice was advanced", () => {
    expect(shareOf("900000000", "1000000000")).toBe("90 %");
    expect(shareOf("1080000000", "1200000000")).toBe("90 %");
  });

  it("drops what is below a basis point, and never rounds a share up", () => {
    expect(shareOf("1", "3")).toBe("33.33 %");
    expect(shareOf("2", "3")).toBe("66.66 %");
  });
});

describe("usd", () => {
  it.each([
    [11_950, "$0.01195"],
    [1_400, "$0.0014"],
    [1, "$0.000001"],
    [0, "$0"],
    [2_500_000, "$2.5"],
  ])("writes %i micro-dollars as %s, with every decimal that counts", (cost, written) => {
    expect(usd(cost)).toBe(written);
  });
});
