import { describe, expect, it, vi } from "vitest";

import { providerFromEnv } from "@/agents/providers/from-env";
import { reason } from "@/agents/reason";
import { RiskAssessment } from "@/domain/entities";
import { loadEnv } from "@/infrastructure/config/env";

import { assessmentJson } from "../../fixtures/batipro";

const API_KEY = "sk-ant-test-0123456789";
const prompt = { system: "You assess invoices.", user: "Invoice FA-2026-0042, 10 000 KAS." };
const seed = RiskAssessment.parse({ ...assessmentJson, decision: "refuse", score: 40 });
const HAIKU_REF = { provider: "anthropic", name: "claude-haiku-5-5" };

/** The whole chain, from `.env` to a traced answer, with the Anthropic API replaced by a fake. */
function ask(source: Record<string, string>, fetchFn: typeof fetch) {
  const provider = providerFromEnv(loadEnv(source), fetchFn);
  return reason({ prompt, schema: RiskAssessment, seed, provider });
}

function anthropicAnswering(status: number, body: unknown) {
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

function message(answer: unknown) {
  return {
    content: [
      { type: "thinking", thinking: "", signature: "EqQBCgIYAhIM" },
      { type: "text", text: JSON.stringify(answer) },
    ],
    stop_reason: "end_turn",
    usage: { input_tokens: 10_000, output_tokens: 800 },
  };
}

const configured = { AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: API_KEY };

describe("reasoning with Claude Haiku 5.5, from the environment to the traced answer", () => {
  it("answers from the seed, without any request, when `.env` is empty", async () => {
    const fetchFn = anthropicAnswering(200, message(assessmentJson));

    const result = await ask({}, fetchFn);

    expect(result).toMatchObject({ output: seed, source: "seed", model: { provider: "seed" } });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("returns the live assessment, priced in micro-USD", async () => {
    const result = await ask(configured, anthropicAnswering(200, message(assessmentJson)));

    expect(result).toEqual({
      output: RiskAssessment.parse(assessmentJson),
      source: "live",
      model: HAIKU_REF,
      usage: { inputTokens: 10_000, outputTokens: 800, costMicroUsd: 1_400 },
    });
  });

  it("falls back to the seed when the API is overloaded, and says why", async () => {
    const overloaded = {
      type: "error",
      error: { type: "overloaded_error", message: "Overloaded" },
    };

    const result = await ask(configured, anthropicAnswering(529, overloaded));

    expect(result).toMatchObject({
      output: seed,
      source: "seed-fallback",
      model: HAIKU_REF,
      usage: { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 },
    });
    expect(result).toHaveProperty(
      "failure",
      expect.stringMatching(/^HTTP 529: .*overloaded_error/),
    );
  });

  it("does not let an out-of-range answer through, even on a successful call", async () => {
    const trapped = { ...assessmentJson, decision: "approve", advanceRateBps: 1_000_000 };

    const result = await ask(configured, anthropicAnswering(200, message(trapped)));

    expect(result).toMatchObject({
      output: seed,
      source: "seed-fallback",
      usage: { inputTokens: 10_000, outputTokens: 800, costMicroUsd: 1_400 },
    });
  });

  it("charges a refused request to the case, and never shows the key", async () => {
    const refusal = { ...message(assessmentJson), stop_reason: "refusal" };

    const result = await ask(configured, anthropicAnswering(200, refusal));

    expect(result).toMatchObject({ source: "seed-fallback", usage: { costMicroUsd: 1_400 } });
    expect(JSON.stringify(result)).not.toContain(API_KEY);
  });
});
