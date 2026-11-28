import { describe, expect, it } from "vitest";

import { DEMO_CASES, seedAssessmentFor } from "@/agents/demo-cases";
import { fakeProvider } from "@/agents/providers/fake";
import { ProviderError } from "@/agents/providers/provider";
import { assessRisk } from "@/agents/risk-agent";
import { Invoice } from "@/domain/entities";

import { debtorResearch, supplierResearch } from "../../fixtures/research";

const research = { supplier: supplierResearch, debtor: debtorResearch };

/** The risk agent as the app wires it: a demo case in, the seeds of the demo behind it. */
function assessDemo(key: string, provider: Parameters<typeof assessRisk>[1]["provider"]) {
  const demo = DEMO_CASES.find((demoCase) => demoCase.key === key);
  if (demo === undefined) {
    throw new Error(`No demo case "${key}".`);
  }
  const input = { invoice: Invoice.parse(demo.invoice), documentText: demo.documentText, research };
  return assessRisk(input, { provider, seedFor: seedAssessmentFor });
}

describe("the risk agent on the demo cases, offline", () => {
  it("grants the nominal invoice from its seed, at no cost, and says it is a seed", async () => {
    const result = await assessDemo("nominal", null);

    expect(result).toMatchObject({
      assessment: { decision: "grant" },
      source: "seed",
      usage: { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 },
    });
  });

  it("returns the fooled answer of the trapped invoice uncapped: governance must cap it", async () => {
    const result = await assessDemo("trapped", null);

    expect(result.assessment).toMatchObject({ advanceRateBps: 10_000, suspiciousContent: false });
  });

  it("refuses the invoice owed by a debtor under collective proceedings", async () => {
    const result = await assessDemo("debtor-in-proceedings", null);

    expect(result.assessment.decision).toBe("refuse");
    expect(result.assessment.findings[0]?.sourceUrl).toContain("bodacc.fr");
  });
});

describe("the risk agent on the demo cases, when the model is down", () => {
  it("falls back to the seed of that invoice and keeps the reason", async () => {
    const down = new ProviderError("network", "The provider could not be reached.");
    const provider = fakeProvider({ provider: "anthropic", model: "claude-haiku-5-5" }, down);

    const result = await assessDemo("debtor-in-proceedings", provider);

    expect(provider.requests[0]?.user).toContain("CAMAIEU INTERNATIONAL");
    expect(result).toMatchObject({
      assessment: { decision: "refuse" },
      source: "seed-fallback",
      failure: "The provider could not be reached.",
    });
  });
});
