import { describe, expect, it } from "vitest";

import { configuredModel } from "@/agents/providers/from-env";
import { loadEnv } from "@/infrastructure/config/env";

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
