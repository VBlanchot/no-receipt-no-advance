import { describe, expect, it } from "vitest";

import { caseCost } from "@/agents/case-cost";
import { costMicroUsd } from "@/agents/pricing";

const HAIKU = { provider: "anthropic", name: "claude-haiku-5-5" };
const NO_USAGE = { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };

/** One call to Haiku 5.5, priced like reason() prices it. */
function haikuCall(step: string, inputTokens: number, outputTokens: number) {
  const call = { provider: HAIKU.provider, model: HAIKU.name, inputTokens, outputTokens };
  return {
    step,
    model: HAIKU,
    usage: { inputTokens, outputTokens, costMicroUsd: costMicroUsd(call) },
  };
}

describe("caseCost", () => {
  it("sums the calls of a case into the usage written in the receipt", () => {
    // The load hypothesis of the brief: about one cent per case with Haiku 5.5.
    const calls = [
      haikuCall("invoice-reading", 3_000, 500),
      haikuCall("research-supplier", 40_000, 2_000),
      haikuCall("research-debtor", 40_000, 2_000),
      haikuCall("risk", 10_000, 800),
    ];

    expect(caseCost(calls).usage).toEqual({
      inputTokens: 93_000,
      outputTokens: 5_300,
      costMicroUsd: 11_950,
    });
  });

  it("lists each call with its step, its model and what it cost, in call order", () => {
    const seedCall = { step: "risk", model: { provider: "seed", name: "seed" }, usage: NO_USAGE };

    expect(caseCost([haikuCall("invoice-reading", 3_000, 500), seedCall]).calls).toEqual([
      {
        step: "invoice-reading",
        provider: "anthropic",
        model: "claude-haiku-5-5",
        inputTokens: 3_000,
        outputTokens: 500,
        costMicroUsd: 550,
      },
      { step: "risk", provider: "seed", model: "seed", ...NO_USAGE },
    ]);
  });

  it("accepts the result of an agent as a call: its extra fields are not copied", () => {
    const agentResult = {
      ...haikuCall("risk", 10_000, 800),
      model: { ...HAIKU, promptHash: "ab".repeat(32) },
      source: "live",
    };

    expect(caseCost([agentResult]).calls).toEqual([
      {
        step: "risk",
        provider: "anthropic",
        model: "claude-haiku-5-5",
        inputTokens: 10_000,
        outputTokens: 800,
        costMicroUsd: 1_400,
      },
    ]);
  });

  it("costs nothing when no call was made", () => {
    expect(caseCost([])).toEqual({ usage: NO_USAGE, calls: [] });
  });

  it("adds the costs of the calls: it never prices the summed tokens as one long prompt", () => {
    // Each prompt is under the 100 000 tokens above which Haiku 5.5 bills five times more.
    const calls = [
      haikuCall("research-supplier", 60_000, 0),
      haikuCall("research-debtor", 60_000, 0),
    ];
    const asOnePrompt = { provider: HAIKU.provider, model: HAIKU.name, outputTokens: 0 };

    expect(caseCost(calls).usage.costMicroUsd).toBe(12_000);
    expect(costMicroUsd({ ...asOnePrompt, inputTokens: 120_000 })).toBe(60_000);
  });

  it.each(["inputTokens", "outputTokens", "costMicroUsd"] as const)(
    "refuses a total of %s too large to stay an exact integer, instead of rounding it",
    (counter) => {
      const huge = {
        step: "risk",
        model: HAIKU,
        usage: { ...NO_USAGE, [counter]: Number.MAX_SAFE_INTEGER },
      };

      expect(caseCost([huge]).usage[counter]).toBe(Number.MAX_SAFE_INTEGER);
      expect(() => caseCost([huge, haikuCall("risk", 1, 1)])).toThrow(RangeError);
      expect(() => caseCost([huge, huge])).toThrow(counter);
    },
  );

  it.each([
    ["a fractional count", 0.5],
    ["a negative count", -1],
    ["a count that is not a number", Number.NaN],
  ])("refuses %s: a cost is counted in whole units", (_case, value) => {
    const call = (counter: string) => ({
      step: "risk",
      model: HAIKU,
      usage: { ...NO_USAGE, [counter]: value },
    });

    expect(() => caseCost([call("inputTokens")])).toThrow(RangeError);
    expect(() => caseCost([call("outputTokens")])).toThrow(RangeError);
    expect(() => caseCost([call("costMicroUsd")])).toThrow(RangeError);
  });
});
