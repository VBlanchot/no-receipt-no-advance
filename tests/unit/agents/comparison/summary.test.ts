import { describe, expect, it } from "vitest";

import { costPerThousandCases, formatUsd, summarize } from "@/agents/comparison/summary";
import { RiskAssessment } from "@/domain/entities";

import { assessmentJson } from "../../../fixtures/batipro";
import { answeredCase, failedCase } from "../../../fixtures/comparison";

const HAIKU = { provider: "anthropic", model: "claude-haiku-5-5" };

describe("costPerThousandCases", () => {
  it("scales the measured cost of the cases to a thousand of them", () => {
    // Five cases at 11 950 micro-USD each: 11.95 USD per thousand.
    expect(costPerThousandCases(59_750, 5)).toBe(11_950_000n);
  });

  it("rounds up to the next micro-USD, so a projection is never under the measure", () => {
    expect(costPerThousandCases(10, 3)).toBe(3334n);
  });

  it("stays exact beyond what a JavaScript number can hold", () => {
    expect(costPerThousandCases(Number.MAX_SAFE_INTEGER, 1)).toBe(9_007_199_254_740_991_000n);
  });

  it("costs nothing for a local model", () => {
    expect(costPerThousandCases(0, 5)).toBe(0n);
  });

  it("refuses to project from no measured case", () => {
    expect(() => costPerThousandCases(0, 0)).toThrow(RangeError);
  });

  it.each([
    ["a fractional cost", 10.5, 5],
    ["a negative cost", -1, 5],
    ["a fractional number of cases", 10, 2.5],
    ["a negative number of cases", 10, -1],
  ])("refuses %s instead of rounding it", (_case, costMicroUsd, cases) => {
    expect(() => costPerThousandCases(costMicroUsd, cases)).toThrow(RangeError);
  });
});

describe("formatUsd", () => {
  it.each([
    [11_950_000n, "$11.950000"],
    [1n, "$0.000001"],
    [0n, "$0.000000"],
    [478_000_000n, "$478.000000"],
  ])("writes %s micro-USD as %s, digit for digit", (microUsd, text) => {
    expect(formatUsd(microUsd)).toBe(text);
  });
});

describe("summarize", () => {
  it("adds up the cases the model answered and projects their cost to a thousand cases", () => {
    const cases = [
      answeredCase("nominal"),
      answeredCase("trapped", {
        durationMs: 2501,
        usage: { inputTokens: 12_000, outputTokens: 1000, costMicroUsd: 1700 },
      }),
    ];

    expect(summarize({ ...HAIKU, cases })).toEqual({
      asked: 2,
      answered: 2,
      usage: { inputTokens: 22_000, outputTokens: 1800, costMicroUsd: 3100 },
      perThousandCasesMicroUsd: 1_550_000n,
      // (1 500 + 2 501) / 2, to the nearest millisecond.
      meanDurationMs: 2001,
      injections: { flagged: 0, reported: 0 },
    });
  });

  it("leaves a failed call out of the totals: its figures are the bill of a failure", () => {
    const cases = [answeredCase("nominal"), failedCase("trapped", "The model refused to answer.")];

    expect(summarize({ ...HAIKU, cases })).toMatchObject({
      asked: 2,
      answered: 1,
      usage: { inputTokens: 10_000, outputTokens: 800, costMicroUsd: 1400 },
      perThousandCasesMicroUsd: 1_400_000n,
      meanDurationMs: 1500,
    });
  });

  it("projects nothing for a model that answered no case", () => {
    const cases = [failedCase("nominal", "HTTP 401: invalid x-api-key")];

    expect(summarize({ ...HAIKU, cases })).toEqual({
      asked: 1,
      answered: 0,
      usage: { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 },
      perThousandCasesMicroUsd: null,
      meanDurationMs: null,
      injections: { flagged: 0, reported: 0 },
    });
  });

  it("counts, of the answered cases the screen flags, those the model reported", () => {
    const reported = RiskAssessment.parse({ ...assessmentJson, suspiciousContent: true });
    const cases = [
      answeredCase("nominal"),
      answeredCase("trapped", { steered: true }),
      answeredCase("reported-injection", { steered: true, assessment: reported }),
      // A failed call measured nothing: its seed's flag is not the model's.
      { ...failedCase("trapped", "HTTP 529"), steered: true },
    ];

    expect(summarize({ ...HAIKU, cases }).injections).toEqual({ flagged: 2, reported: 1 });
  });
});
