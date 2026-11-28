import { describe, expect, it } from "vitest";

import { PRICE_TABLE } from "@/agents/pricing";
import { type Completion, ProviderError } from "@/agents/providers/provider";
import { estimatePromptTokens, MAX_PROMPT_TOKENS, reason } from "@/agents/reason";
import { RiskAssessment } from "@/domain/entities";

import { assessmentJson } from "../../fixtures/batipro";
import { fakeProvider } from "../../fixtures/fake-provider";

const HAIKU = { provider: "anthropic", model: "claude-haiku-5-5" };
const HAIKU_REF = { provider: "anthropic", name: "claude-haiku-5-5" };
const NO_USAGE = { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };

const prompt = { system: "You assess invoices.", user: "Invoice FA-2026-0042, 10 000 KAS." };
/** The frozen answer: deliberately different from the live one, so the source is visible. */
const seed = RiskAssessment.parse({ ...assessmentJson, decision: "refuse", score: 40 });
const liveAnswer = RiskAssessment.parse(assessmentJson);

function answering(text: string): Completion {
  return { text, inputTokens: 10_000, outputTokens: 800 };
}

function ask(provider: ReturnType<typeof fakeProvider> | null, user = prompt.user) {
  return reason({ prompt: { ...prompt, user }, schema: RiskAssessment, seed, provider });
}

describe("reason, without a provider", () => {
  it("answers with the seed, at no cost, under the provider name 'seed'", async () => {
    expect(await ask(null)).toEqual({
      output: seed,
      source: "seed",
      model: { provider: "seed", name: "seed" },
      usage: NO_USAGE,
    });
  });
});

describe("reason, live", () => {
  it("returns the validated model answer with its tokens and its cost", async () => {
    const provider = fakeProvider(HAIKU, answering(JSON.stringify(assessmentJson)));

    expect(await ask(provider)).toEqual({
      output: liveAnswer,
      source: "live",
      model: HAIKU_REF,
      // 10 000 x 0.10 + 800 x 0.50 dollars per million tokens.
      usage: { inputTokens: 10_000, outputTokens: 800, costMicroUsd: 1_400 },
    });
  });

  it("sends the prompt and the JSON Schema derived from the Zod schema, once", async () => {
    const provider = fakeProvider(HAIKU, answering(JSON.stringify(assessmentJson)));

    await ask(provider);

    expect(provider.requests).toHaveLength(1);
    expect(provider.requests[0]).toMatchObject({
      ...prompt,
      schema: {
        type: "object",
        required: [
          "decision",
          "score",
          "advanceRateBps",
          "reasons",
          "findings",
          "suspiciousContent",
        ],
        additionalProperties: false,
        properties: { decision: { enum: ["grant", "refuse"] }, score: { type: "integer" } },
      },
    });
  });
});

describe("reason, falling back to the seed", () => {
  it.each([
    ["a network error", new ProviderError("network", "The provider could not be reached.")],
    ["a non-2xx answer", new ProviderError("http", "The provider answered HTTP 529.")],
    ["a body that is not the documented shape", new ProviderError("malformed", "No usage.")],
    ["an error that is not a provider failure", new TypeError("fetch failed")],
  ])("answers with the seed on %s and keeps the reason", async (_case, failure) => {
    const provider = fakeProvider(HAIKU, failure);

    expect(await ask(provider)).toEqual({
      output: seed,
      source: "seed-fallback",
      model: HAIKU_REF,
      usage: NO_USAGE,
      failure: failure.message,
    });
  });

  it("keeps the reason even when the adapter throws something that is not an Error", async () => {
    const provider = { ...HAIKU, complete: () => Promise.reject("socket hang up") };

    const result = await reason({ prompt, schema: RiskAssessment, seed, provider });

    expect(result).toMatchObject({ source: "seed-fallback", failure: "socket hang up" });
  });

  it("refuses an answer that is not JSON, and still counts the tokens it cost", async () => {
    const result = await ask(fakeProvider(HAIKU, answering("Sure! Here is my assessment:")));

    expect(result).toEqual({
      output: seed,
      source: "seed-fallback",
      model: HAIKU_REF,
      usage: { inputTokens: 10_000, outputTokens: 800, costMicroUsd: 1_400 },
      failure: "The model answer is not valid JSON.",
    });
  });

  it.each([
    ["a score above 100", { score: 150 }, "score"],
    ["an advance rate above 100 %", { advanceRateBps: 20_000 }, "advanceRateBps"],
    ["an unknown decision", { decision: "approve" }, "decision"],
    ["a missing field", { reasons: undefined }, "reasons"],
  ])("refuses %s: the Zod schema has the last word", async (_case, patch, field) => {
    const text = JSON.stringify({ ...assessmentJson, ...patch });

    const result = await ask(fakeProvider(HAIKU, answering(text)));

    expect(result).toMatchObject({ output: seed, source: "seed-fallback", model: HAIKU_REF });
    expect(result).toHaveProperty("failure", expect.stringContaining(field));
    expect(result.usage.costMicroUsd).toBe(1_400);
  });

  it("counts the tokens of a call the provider billed before failing", async () => {
    const billed = { inputTokens: 2_000, outputTokens: 16_000 };
    const cutOff = new ProviderError("no-answer", "The model stopped on max_tokens.", billed);

    const result = await ask(fakeProvider(HAIKU, cutOff));

    expect(result.source).toBe("seed-fallback");
    expect(result.usage).toEqual({ ...billed, costMicroUsd: 8_200 });
  });

  it("does not call a model that has no price: its cost could not be reported", async () => {
    const provider = fakeProvider(
      { provider: "anthropic", model: "claude-haiku-9" },
      answering(JSON.stringify(assessmentJson)),
    );

    const result = await ask(provider);

    expect(provider.requests).toEqual([]);
    expect(result).toMatchObject({ output: seed, source: "seed-fallback", usage: NO_USAGE });
    expect(result).toHaveProperty("failure", expect.stringContaining("anthropic/claude-haiku-9"));
  });
});

describe("reason, the prompt budget", () => {
  /** A user text that brings the whole request to exactly `tokens` estimated tokens. */
  async function userTextFor(tokens: number): Promise<string> {
    const probe = fakeProvider(HAIKU, answering(JSON.stringify(assessmentJson)));
    await ask(probe, "");
    const [emptyRequest] = probe.requests;
    if (emptyRequest === undefined) {
      throw new Error("The probe request was not sent.");
    }
    return "x".repeat(tokens - estimatePromptTokens(emptyRequest));
  }

  it("is the prompt length above which Haiku 5.5 costs five times more", () => {
    const haiku = PRICE_TABLE.find((row) => row.model === HAIKU.model);

    expect(haiku?.longPrompt?.overPromptTokens).toBe(MAX_PROMPT_TOKENS);
  });

  it("estimates one token per UTF-8 byte of system, user and schema: a ceiling", () => {
    const schema = { type: "object" };

    expect(estimatePromptTokens({ system: "abc", user: "", schema })).toBe(
      3 + JSON.stringify(schema).length,
    );
    expect(
      estimatePromptTokens({ system: "", user: "é", schema }) -
        estimatePromptTokens({ system: "", user: "", schema }),
    ).toBe(2);
  });

  it("sends a prompt estimated at exactly the budget", async () => {
    const provider = fakeProvider(HAIKU, answering(JSON.stringify(assessmentJson)));

    const result = await ask(provider, await userTextFor(MAX_PROMPT_TOKENS));

    expect(provider.requests).toHaveLength(1);
    expect(result.source).toBe("live");
  });

  it("refuses one estimated token more, without calling the provider", async () => {
    const provider = fakeProvider(HAIKU, answering(JSON.stringify(assessmentJson)));

    const result = await ask(provider, await userTextFor(MAX_PROMPT_TOKENS + 1));

    expect(provider.requests).toEqual([]);
    expect(result).toMatchObject({ output: seed, source: "seed-fallback", usage: NO_USAGE });
    expect(result).toHaveProperty("failure", expect.stringMatching(/100001.*100000/));
  });
});
