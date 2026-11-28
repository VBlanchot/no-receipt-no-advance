import { describe, expect, it, vi } from "vitest";

import { comparisonCandidates } from "@/agents/comparison/candidates";
import { PRICE_TABLE } from "@/agents/pricing";

const API_KEY = "sk-test-0123456789";
const NO_LOCAL_MODEL = { ok: true as const, value: [] };

/** A fetch that must never be reached: choosing the models to compare sends nothing. */
function unreachable() {
  return vi.fn<typeof fetch>(() => Promise.reject(new Error("The network was reached.")));
}

function namesOf(providers: readonly { provider: string; model: string }[]) {
  return providers.map(({ provider, model }) => `${provider}/${model}`);
}

describe("comparisonCandidates", () => {
  it("finds no model to compare when no key is configured and Ollama has no chat model", () => {
    const fetchFn = unreachable();

    const { providers, skipped } = comparisonCandidates({}, fetchFn, NO_LOCAL_MODEL);

    expect(providers).toEqual([]);
    expect(skipped).toHaveLength(PRICE_TABLE.length + 1);
    expect(skipped).toContainEqual({
      name: "anthropic/claude-haiku-5-5",
      reason: "no API key for anthropic in the environment",
    });
    expect(skipped).toContainEqual({
      name: "ollama",
      reason: "no chat model is installed in the local Ollama",
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("compares every priced model of a provider whose key is configured, and only those", () => {
    const source = { ANTHROPIC_API_KEY: API_KEY };

    const { providers, skipped } = comparisonCandidates(source, unreachable(), NO_LOCAL_MODEL);

    expect(namesOf(providers)).toEqual([
      "anthropic/claude-haiku-5-5",
      "anthropic/claude-sonnet-5-5",
      "anthropic/claude-opus-5-5",
    ]);
    expect(skipped.map(({ name }) => name)).toEqual([
      "mistral/mistral-small-2603",
      "mistral/mistral-large-2512",
      "google/gemini-3.8-flash",
      "google/gemini-4-argon",
      "openai/gpt-6.1-terra",
      "openai/gpt-6.1-sol",
      "ollama",
    ]);
  });

  it("ignores the provider and the model the app itself is configured with", () => {
    const source = {
      AI_PROVIDER: "anthropic",
      AI_MODEL: "claude-opus-5-5",
      MISTRAL_API_KEY: API_KEY,
    };

    const { providers } = comparisonCandidates(source, unreachable(), NO_LOCAL_MODEL);

    expect(namesOf(providers)).toEqual([
      "mistral/mistral-small-2603",
      "mistral/mistral-large-2512",
    ]);
  });

  it("treats a blank key as no key", () => {
    const source = { OPENAI_API_KEY: "  " };

    expect(comparisonCandidates(source, unreachable(), NO_LOCAL_MODEL).providers).toEqual([]);
  });

  it("adds every chat model installed in Ollama, which needs no key", () => {
    const local = { ok: true as const, value: ["llama3.2:latest", "qwen3:8b"] };

    const { providers, skipped } = comparisonCandidates({}, unreachable(), local);

    expect(namesOf(providers)).toEqual(["ollama/llama3.2:latest", "ollama/qwen3:8b"]);
    expect(skipped.map(({ name }) => name)).not.toContain("ollama");
  });

  it("says why Ollama is left out when its server does not answer", () => {
    const down = { ok: false as const, failure: { reason: "network" as const } };

    const { providers, skipped } = comparisonCandidates({}, unreachable(), down);

    expect(providers).toEqual([]);
    expect(skipped).toContainEqual({
      name: "ollama",
      reason: "the local Ollama did not answer (network)",
    });
  });
});
