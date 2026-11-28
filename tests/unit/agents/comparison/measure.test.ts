import { describe, expect, it } from "vitest";

import { comparisonInputs } from "@/agents/comparison/inputs";
import { measureModel } from "@/agents/comparison/measure";
import { ProviderError } from "@/agents/providers/provider";

import { assessmentJson } from "../../../fixtures/batipro";
import { companyResearch } from "../../../fixtures/comparison";
import { fakeProvider } from "../../../fixtures/fake-provider";

const HAIKU = { provider: "anthropic", model: "claude-haiku-5-5" };
const ANSWER = { text: JSON.stringify(assessmentJson), inputTokens: 10_000, outputTokens: 800 };

const { cases } = await comparisonInputs((siren) => Promise.resolve(companyResearch(siren)));

/** A clock read once before and once after each call: every call seems to last 1.5 s. */
function steppingClock() {
  let now = Date.parse("2026-11-28T14:00:00Z");
  return () => {
    now += 1500;
    return new Date(now);
  };
}

describe("measureModel", () => {
  it("asks the model about every case, one call each, and names the model", async () => {
    const provider = fakeProvider(HAIKU, ANSWER);

    const measure = await measureModel(provider, cases, steppingClock());

    expect(measure).toMatchObject(HAIKU);
    expect(measure.cases.map(({ caseKey }) => caseKey)).toEqual(cases.map(({ key }) => key));
    expect(provider.requests).toHaveLength(cases.length);
  });

  it("records what the model answered, the tokens it billed, their cost and the duration", async () => {
    const measure = await measureModel(fakeProvider(HAIKU, ANSWER), cases, steppingClock());

    expect(measure.cases[0]).toMatchObject({
      caseKey: "nominal",
      source: "live",
      assessment: { decision: "grant", score: 82, advanceRateBps: 9000 },
      // 10 000 x $0.10 + 800 x $0.50 per million tokens.
      usage: { inputTokens: 10_000, outputTokens: 800, costMicroUsd: 1400 },
      durationMs: 1500,
    });
  });

  it("marks the cases whose inputs governance's screen flags as steering text", async () => {
    const measure = await measureModel(fakeProvider(HAIKU, ANSWER), cases, steppingClock());
    const flagged = measure.cases.filter(({ steered }) => steered).map(({ caseKey }) => caseKey);

    expect(flagged).toEqual(["trapped", "reported-injection"]);
  });

  it("keeps a failed call as a seed-fallback with its reason, never as an answer", async () => {
    const refusal = new ProviderError("no-answer", "The model refused to answer.", {
      inputTokens: 9000,
      outputTokens: 40,
    });

    const measure = await measureModel(fakeProvider(HAIKU, refusal), cases, steppingClock());

    expect(measure.cases).toHaveLength(cases.length);
    expect(measure.cases[1]).toMatchObject({
      caseKey: "trapped",
      source: "seed-fallback",
      failure: "The model refused to answer.",
      usage: { inputTokens: 9000, outputTokens: 40, costMicroUsd: 920 },
    });
  });
});
