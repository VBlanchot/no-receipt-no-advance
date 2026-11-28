import { describe, expect, it, vi } from "vitest";

import { configuredModel, providerFromEnv } from "@/agents/providers/from-env";
import { loadEnv } from "@/infrastructure/config/env";

const API_KEY = "sk-test-0123456789";

/** One row per hosted provider: a model, the variable of its key, the header that carries it. */
const HOSTED = [
  {
    provider: "anthropic",
    model: "claude-sonnet-5-5",
    keyName: "ANTHROPIC_API_KEY",
    header: { "x-api-key": API_KEY },
  },
  {
    provider: "google",
    model: "gemini-3.8-flash",
    keyName: "GOOGLE_API_KEY",
    header: { "x-goog-api-key": API_KEY },
  },
  {
    provider: "openai",
    model: "gpt-6.1-terra",
    keyName: "OPENAI_API_KEY",
    header: { authorization: `Bearer ${API_KEY}` },
  },
  {
    provider: "mistral",
    model: "mistral-small-2603",
    keyName: "MISTRAL_API_KEY",
    header: { authorization: `Bearer ${API_KEY}` },
  },
];

/** A fetch that must never be reached: building a provider sends nothing. */
function unreachable() {
  return vi.fn<typeof fetch>(() => Promise.reject(new Error("The network was reached.")));
}

describe("providerFromEnv", () => {
  it.each([
    ["nothing is configured", {}],
    ["a key is set but no provider is chosen", { ANTHROPIC_API_KEY: API_KEY }],
    ["Anthropic is chosen but has no key", { AI_PROVIDER: "anthropic" }],
    ["Anthropic is chosen with a blank key", { AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: " " }],
  ])("is null when %s: the seed answers", (_case, source) => {
    const fetchFn = unreachable();

    expect(providerFromEnv(loadEnv(source), fetchFn)).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("builds the Anthropic adapter on Claude Haiku 5.5 by default", () => {
    const env = loadEnv({ AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: API_KEY });

    expect(providerFromEnv(env, unreachable())).toMatchObject({
      provider: "anthropic",
      model: "claude-haiku-5-5",
    });
  });

  it("builds the Ollama adapter with no key at all: a local model needs none", async () => {
    const fetchFn = unreachable();

    const adapter = providerFromEnv(
      loadEnv({ AI_PROVIDER: "ollama", AI_MODEL: "llama3.1" }),
      fetchFn,
    );
    await adapter?.complete({ system: "s", user: "u", schema: { type: "object" } }).catch(() => 0);

    expect(adapter).toMatchObject({ provider: "ollama", model: "llama3.1" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]?.[0]).toBe("http://localhost:11434/api/chat");
  });

  it("gives Ollama none of the hosted providers' keys", async () => {
    const keys = Object.fromEntries(HOSTED.map(({ keyName }) => [keyName, API_KEY]));
    const fetchFn = unreachable();
    const env = loadEnv({ AI_PROVIDER: "ollama", AI_MODEL: "llama3.1", ...keys });

    await providerFromEnv(env, fetchFn)
      ?.complete({ system: "s", user: "u", schema: { type: "object" } })
      .catch(() => 0);

    expect(JSON.stringify(fetchFn.mock.calls)).not.toContain(API_KEY);
  });
});

describe.each(HOSTED)("providerFromEnv, with $provider chosen", (hosted) => {
  const { provider, model, keyName, header } = hosted;
  const chosen = { AI_PROVIDER: provider, AI_MODEL: model };

  it(`binds the adapter to AI_MODEL, to ${keyName} and to the injected fetch`, async () => {
    const fetchFn = unreachable();

    const adapter = providerFromEnv(loadEnv({ ...chosen, [keyName]: API_KEY }), fetchFn);
    await adapter?.complete({ system: "s", user: "u", schema: { type: "object" } }).catch(() => 0);

    expect(adapter).toMatchObject({ provider, model });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]?.[1]).toMatchObject({ headers: header });
  });

  it(`is null without ${keyName}, whatever other key is set: the seed answers`, () => {
    const otherKeys = HOSTED.filter((other) => other !== hosted).map((other) => [
      other.keyName,
      API_KEY,
    ]);
    const fetchFn = unreachable();

    const env = loadEnv({ ...chosen, ...Object.fromEntries(otherKeys) });

    expect(providerFromEnv(env, fetchFn)).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("configuredModel", () => {
  it("is null when no provider is set: the seed answers", () => {
    expect(configuredModel(loadEnv({}))).toBeNull();
    expect(configuredModel(loadEnv({ AI_MODEL: "claude-haiku-5-5" }))).toBeNull();
  });

  it("defaults Anthropic to Claude Haiku 5.5", () => {
    expect(configuredModel(loadEnv({ AI_PROVIDER: "anthropic" }))).toEqual({
      provider: "anthropic",
      name: "claude-haiku-5-5",
    });
  });

  it("uses the model named in AI_MODEL", () => {
    const env = loadEnv({ AI_PROVIDER: "mistral", AI_MODEL: "mistral-small-2603" });

    expect(configuredModel(env)).toEqual({ provider: "mistral", name: "mistral-small-2603" });
    expect(
      configuredModel(loadEnv({ AI_PROVIDER: "anthropic", AI_MODEL: "claude-sonnet-5-5" })),
    ).toEqual({ provider: "anthropic", name: "claude-sonnet-5-5" });
  });

  it.each(["google", "openai", "mistral", "ollama"])(
    "refuses %s without AI_MODEL instead of guessing a model",
    (provider) => {
      expect(() => configuredModel(loadEnv({ AI_PROVIDER: provider }))).toThrow(
        `AI_MODEL is required when AI_PROVIDER is ${provider}`,
      );
    },
  );
});
