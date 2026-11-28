import { describe, expect, it } from "vitest";

import { costMicroUsd, PRICE_SURVEY_DATE, PRICE_TABLE, UnpricedModelError } from "@/agents/pricing";

const HAIKU = { provider: "anthropic", model: "claude-haiku-5-5" };
const MISTRAL_SMALL = { provider: "mistral", model: "mistral-small-2603" };
const TERRA = { provider: "openai", model: "gpt-6.1-terra" };

/** Brief section 6, load hypothesis for one case: four requests, each under 100 000 tokens. */
const CASE_REQUESTS = [
  { inputTokens: 3_000, outputTokens: 500 }, // invoice reading
  { inputTokens: 40_000, outputTokens: 2_000 }, // research on the supplier
  { inputTokens: 40_000, outputTokens: 2_000 }, // research on the debtor
  { inputTokens: 10_000, outputTokens: 800 }, // risk synthesis
];

function requestCosts(model: { provider: string; model: string }): number[] {
  return CASE_REQUESTS.map((request) => costMicroUsd({ ...model, ...request }));
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

describe("costMicroUsd, the brief's reference case", () => {
  it("replays the brief's load: 93 000 tokens in and 5 300 out", () => {
    expect(sum(CASE_REQUESTS.map((request) => request.inputTokens))).toBe(93_000);
    expect(sum(CASE_REQUESTS.map((request) => request.outputTokens))).toBe(5_300);
  });

  it("costs 11 950 micro-USD on Haiku 5.5, summed request by request", () => {
    expect(requestCosts(HAIKU)).toEqual([550, 5_000, 5_000, 1_400]);
    expect(sum(requestCosts(HAIKU))).toBe(11_950);
  });

  it("costs 17 130 micro-USD on Mistral Small 4", () => {
    expect(sum(requestCosts(MISTRAL_SMALL))).toBe(17_130);
  });
});

describe("costMicroUsd, the Haiku 5.5 prompt-length rule", () => {
  it("bills the base rate at exactly 100 000 prompt tokens", () => {
    expect(costMicroUsd({ ...HAIKU, inputTokens: 100_000, outputTokens: 1_000 })).toBe(10_500);
  });

  it("bills input and output five times more from 100 001 prompt tokens", () => {
    // 100 001 x 0.50 + 1 000 x 2.50 = 52 500.5 micro-USD, rounded up.
    expect(costMicroUsd({ ...HAIKU, inputTokens: 100_001, outputTokens: 1_000 })).toBe(52_501);
    expect(costMicroUsd({ ...HAIKU, inputTokens: 100_001, outputTokens: 0 })).toBe(50_001);
  });

  it("does not count output tokens towards the threshold", () => {
    expect(costMicroUsd({ ...HAIKU, inputTokens: 99_999, outputTokens: 50_000 })).toBe(35_000);
  });

  it("prices each request on its own: two requests of 60 000 stay at the base rate", () => {
    const split = costMicroUsd({ ...HAIKU, inputTokens: 60_000, outputTokens: 0 }) * 2;
    const merged = costMicroUsd({ ...HAIKU, inputTokens: 120_000, outputTokens: 0 });

    expect(split).toBe(12_000);
    expect(merged).toBe(60_000);
  });
});

describe("costMicroUsd, other rules", () => {
  it("applies GPT-6.1 Terra's own surcharge above 272 000 prompt tokens", () => {
    expect(costMicroUsd({ ...TERRA, inputTokens: 272_000, outputTokens: 1_000 })).toBe(277_000);
    // Twice the input rate and 1.5 times the output rate for the whole request.
    expect(costMicroUsd({ ...TERRA, inputTokens: 272_001, outputTokens: 1_000 })).toBe(551_502);
  });

  it("costs nothing on a local Ollama model, whatever its name", () => {
    const call = { provider: "ollama", model: "any-local:latest" };

    expect(costMicroUsd({ ...call, inputTokens: 50_000, outputTokens: 2_000 })).toBe(0);
  });

  it("rounds up to the next micro-USD, so a cost is never under-reported", () => {
    expect(costMicroUsd({ ...HAIKU, inputTokens: 0, outputTokens: 0 })).toBe(0);
    expect(costMicroUsd({ ...HAIKU, inputTokens: 1, outputTokens: 0 })).toBe(1);
    expect(costMicroUsd({ ...HAIKU, inputTokens: 10, outputTokens: 0 })).toBe(1);
    expect(costMicroUsd({ ...HAIKU, inputTokens: 11, outputTokens: 0 })).toBe(2);
  });
});

describe("costMicroUsd, refusals", () => {
  it.each([
    ["a model that is not in the table", "anthropic", "claude-haiku-9"],
    ["a real model that was not surveyed", "openai", "gpt-6-luna"],
    ["a known model under the wrong provider", "openai", "claude-haiku-5-5"],
    ["an unknown provider", "acme", "claude-haiku-5-5"],
  ])("refuses %s instead of returning 0", (_case, provider, model) => {
    const call = { provider, model, inputTokens: 1_000, outputTokens: 100 };

    expect(() => costMicroUsd(call)).toThrow(UnpricedModelError);
    expect(() => costMicroUsd(call)).toThrow(`${provider}/${model}`);
  });

  it("names the provider and the model on the refusal", () => {
    const refusal = new UnpricedModelError("acme", "small");

    expect(refusal).toMatchObject({ name: "UnpricedModelError", provider: "acme", model: "small" });
  });

  it.each([1.5, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "refuses %d as a token count, even on a free local model",
    (tokens) => {
      const local = { provider: "ollama", model: "any-local:latest" };

      expect(() => costMicroUsd({ ...HAIKU, inputTokens: tokens, outputTokens: 0 })).toThrow(
        RangeError,
      );
      expect(() => costMicroUsd({ ...HAIKU, inputTokens: 0, outputTokens: tokens })).toThrow(
        RangeError,
      );
      expect(() => costMicroUsd({ ...local, inputTokens: tokens, outputTokens: 0 })).toThrow(
        RangeError,
      );
    },
  );

  it("refuses a cost too large to stay an exact integer", () => {
    const call = { provider: "anthropic", model: "claude-opus-5-5", outputTokens: 0 };

    expect(() => costMicroUsd({ ...call, inputTokens: Number.MAX_SAFE_INTEGER })).toThrow(
      RangeError,
    );
  });
});

describe("PRICE_TABLE", () => {
  const keys = PRICE_TABLE.map((row) => `${row.provider}/${row.model}`);

  it("is dated by the day the public prices were read", () => {
    expect(PRICE_SURVEY_DATE).toBe("2026-11-28");
  });

  it("covers the models of the brief's comparison, once each", () => {
    expect([...keys].sort()).toEqual([
      "anthropic/claude-haiku-5-5",
      "anthropic/claude-opus-5-5",
      "anthropic/claude-sonnet-5-5",
      "google/gemini-3.8-flash",
      "google/gemini-4-argon",
      "mistral/mistral-large-2512",
      "mistral/mistral-small-2603",
      "openai/gpt-6.1-sol",
      "openai/gpt-6.1-terra",
    ]);
  });

  it("holds whole micro-USD only: no float anywhere", () => {
    const prices = PRICE_TABLE.flatMap((row) => [
      row.inputMicroUsdPerMTok,
      row.outputMicroUsdPerMTok,
      ...(row.longPrompt === undefined
        ? []
        : [row.longPrompt.inputMicroUsdPerMTok, row.longPrompt.outputMicroUsdPerMTok]),
    ]);

    expect(prices.filter((price) => !Number.isSafeInteger(price) || price <= 0)).toEqual([]);
    expect(Number.isInteger(costMicroUsd({ ...HAIKU, inputTokens: 7, outputTokens: 3 }))).toBe(
      true,
    );
  });

  it("names a source for every row", () => {
    expect(PRICE_TABLE.filter((row) => row.source.trim() === "")).toEqual([]);
  });

  it("flags the only price the provider's own page no longer confirms", () => {
    const unconfirmed = PRICE_TABLE.filter((row) => !row.confirmed);

    expect(unconfirmed.map((row) => row.model)).toEqual(["mistral-large-2512"]);
  });

  it("flags the introductory prices with their last day", () => {
    const limited = PRICE_TABLE.filter((row) => row.validThrough !== undefined);

    expect(limited.map((row) => [row.model, row.validThrough])).toEqual([
      ["gemini-3.8-flash", "2026-12-31"],
      ["gemini-4-argon", "2026-11-30"],
    ]);
  });
});
