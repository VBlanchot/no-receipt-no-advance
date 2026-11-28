import { describe, expect, it } from "vitest";

import { sumUsage } from "@/agents/case-cost";
import { costMicroUsd } from "@/agents/pricing";

const HAIKU = { provider: "anthropic", model: "claude-haiku-5-5" };
const NO_USAGE = { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };

/** The usage of one call to Haiku 5.5, priced like reason() prices it. */
function haikuUsage(inputTokens: number, outputTokens: number) {
  return {
    inputTokens,
    outputTokens,
    costMicroUsd: costMicroUsd({ ...HAIKU, inputTokens, outputTokens }),
  };
}

describe("sumUsage", () => {
  it("sums the tokens and the costs of the calls", () => {
    const usages = [haikuUsage(3_000, 500), haikuUsage(40_000, 2_000), haikuUsage(10_000, 800)];

    expect(sumUsage(usages)).toEqual({
      inputTokens: 53_000,
      outputTokens: 3_300,
      costMicroUsd: 6_950,
    });
  });

  it("costs nothing when no call was made", () => {
    expect(sumUsage([])).toEqual(NO_USAGE);
  });

  it("adds the costs of the calls: it never prices the summed tokens as one long prompt", () => {
    // Each prompt is under the 100 000 tokens above which Haiku 5.5 bills five times more.
    const usages = [haikuUsage(60_000, 0), haikuUsage(60_000, 0)];

    expect(sumUsage(usages).costMicroUsd).toBe(12_000);
    expect(costMicroUsd({ ...HAIKU, inputTokens: 120_000, outputTokens: 0 })).toBe(60_000);
  });

  it.each(["inputTokens", "outputTokens", "costMicroUsd"] as const)(
    "refuses a total of %s too large to stay an exact integer, instead of rounding it",
    (counter) => {
      const huge = { ...NO_USAGE, [counter]: Number.MAX_SAFE_INTEGER };

      expect(sumUsage([huge])[counter]).toBe(Number.MAX_SAFE_INTEGER);
      expect(() => sumUsage([huge, haikuUsage(1, 1)])).toThrow(RangeError);
      expect(() => sumUsage([huge, huge])).toThrow(counter);
    },
  );

  it.each([
    ["a fractional count", 0.5],
    ["a negative count", -1],
    ["a count that is not a number", Number.NaN],
  ])("refuses %s: a cost is counted in whole units", (_case, value) => {
    const usage = (counter: string) => ({ ...NO_USAGE, [counter]: value });

    expect(() => sumUsage([usage("inputTokens")])).toThrow(RangeError);
    expect(() => sumUsage([usage("outputTokens")])).toThrow(RangeError);
    expect(() => sumUsage([usage("costMicroUsd")])).toThrow(RangeError);
  });
});
