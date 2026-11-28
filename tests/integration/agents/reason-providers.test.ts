import { describe, expect, it, vi } from "vitest";

import { providerFromEnv } from "@/agents/providers/from-env";
import { reason } from "@/agents/reason";
import { RiskAssessment } from "@/domain/entities";
import { loadEnv } from "@/infrastructure/config/env";

import { assessmentJson } from "../../fixtures/batipro";
import { chatCompletion } from "../../fixtures/chat-completion";
import { answering } from "../../fixtures/provider-call";

const API_KEY = "sk-test-0123456789";
const prompt = { system: "You assess invoices.", user: "Invoice FA-2026-0042, 10 000 KAS." };
const seed = RiskAssessment.parse({ ...assessmentJson, decision: "refuse", score: 40 });

/** OpenAI and Mistral carry an answer the same way. */
function completion(answer: unknown) {
  return {
    ...chatCompletion(JSON.stringify(answer)),
    usage: { prompt_tokens: 10_000, completion_tokens: 800 },
  };
}

/**
 * One row per provider behind AI_PROVIDER: its `.env`, its API's way of carrying an answer for
 * 10 000 prompt tokens and 800 billed output tokens, and what that costs at its list price.
 */
const PROVIDERS = [
  {
    env: { AI_PROVIDER: "google", AI_MODEL: "gemini-3.8-flash", GOOGLE_API_KEY: API_KEY },
    keyName: "GOOGLE_API_KEY",
    // 700 answer tokens and 100 thinking tokens: both are output.
    carry: (answer: unknown) => ({
      candidates: [
        { content: { parts: [{ text: JSON.stringify(answer) }] }, finishReason: "STOP" },
      ],
      usageMetadata: {
        promptTokenCount: 10_000,
        candidatesTokenCount: 700,
        thoughtsTokenCount: 100,
      },
    }),
    costMicroUsd: 10_500,
  },
  {
    env: { AI_PROVIDER: "openai", AI_MODEL: "gpt-6.1-terra", OPENAI_API_KEY: API_KEY },
    keyName: "OPENAI_API_KEY",
    carry: completion,
    costMicroUsd: 14_000,
  },
  {
    env: { AI_PROVIDER: "mistral", AI_MODEL: "mistral-small-2603", MISTRAL_API_KEY: API_KEY },
    keyName: "MISTRAL_API_KEY",
    carry: completion,
    costMicroUsd: 1_980,
  },
];

describe.each(PROVIDERS)(
  "reasoning with $env.AI_PROVIDER, from `.env` to the traced answer",
  (row) => {
    const { env, keyName, carry, costMicroUsd } = row;
    const model = { provider: env.AI_PROVIDER, name: env.AI_MODEL };
    const usage = { inputTokens: 10_000, outputTokens: 800, costMicroUsd };

    function ask(source: Record<string, string>, fetchFn: typeof fetch) {
      const provider = providerFromEnv(loadEnv(source), fetchFn);
      return reason({ prompt, schema: RiskAssessment, seed, provider });
    }

    it("returns the live assessment, priced in micro-USD", async () => {
      const result = await ask(env, answering(200, carry(assessmentJson)));

      expect(result).toEqual({
        output: RiskAssessment.parse(assessmentJson),
        source: "live",
        model,
        usage,
      });
    });

    it(`answers from the seed, without any request, when ${keyName} is missing`, async () => {
      const fetchFn = answering(200, carry(assessmentJson));

      const result = await ask({ ...env, [keyName]: "" }, fetchFn);

      expect(result).toMatchObject({ output: seed, source: "seed", model: { provider: "seed" } });
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it("does not let an out-of-range answer through, and still charges the call", async () => {
      const trapped = { ...assessmentJson, decision: "approve", advanceRateBps: 1_000_000 };

      const result = await ask(env, answering(200, carry(trapped)));

      expect(result).toMatchObject({ output: seed, source: "seed-fallback", model, usage });
      expect(JSON.stringify(result)).not.toContain(API_KEY);
    });

    it("falls back to the seed when the API refuses the request, and says why", async () => {
      const result = await ask(env, answering(503, { error: "unavailable" }));

      expect(result).toMatchObject({ output: seed, source: "seed-fallback", model });
      expect(result).toHaveProperty("failure", 'HTTP 503: {"error":"unavailable"}');
      expect(result.usage.costMicroUsd).toBe(0);
    });
  },
);

describe("reasoning with a local Ollama model, from `.env` to the traced answer", () => {
  const env = loadEnv({ AI_PROVIDER: "ollama", AI_MODEL: "llama3.1" });
  const model = { provider: "ollama", name: "llama3.1" };

  function ask(fetchFn: typeof fetch) {
    return reason({
      prompt,
      schema: RiskAssessment,
      seed,
      provider: providerFromEnv(env, fetchFn),
    });
  }

  it("returns the live assessment with no key, and counts its tokens at no cost", async () => {
    const answer = {
      message: { role: "assistant", content: JSON.stringify(assessmentJson) },
      done_reason: "stop",
      prompt_eval_count: 10_000,
      eval_count: 800,
    };

    expect(await ask(answering(200, answer))).toEqual({
      output: RiskAssessment.parse(assessmentJson),
      source: "live",
      model,
      usage: { inputTokens: 10_000, outputTokens: 800, costMicroUsd: 0 },
    });
  });

  it("falls back to the seed when Ollama is not running, and says why", async () => {
    const down = vi.fn<typeof fetch>(() => Promise.reject(new TypeError("fetch failed")));

    const result = await ask(down);

    expect(result).toMatchObject({ output: seed, source: "seed-fallback", model });
    expect(result).toHaveProperty("failure", expect.stringContaining("fetch failed"));
  });
});
