import { describe, expect, it } from "vitest";

import { fakeProvider } from "@/agents/providers/fake";
import { ProviderError } from "@/agents/providers/provider";

const identity = { provider: "anthropic", model: "claude-haiku-5-5" };
const request = { system: "s", user: "u", schema: { type: "object" } };

describe("fakeProvider", () => {
  it("answers as the model it stands for and records what it was asked", async () => {
    const reply = { text: "{}", inputTokens: 12, outputTokens: 3 };
    const provider = fakeProvider(identity, reply);

    expect(await provider.complete(request)).toEqual(reply);
    expect(provider).toMatchObject(identity);
    expect(provider.requests).toEqual([request]);
  });

  it("fails with the scripted error, and still records the request", async () => {
    const failure = new ProviderError("network", "The provider could not be reached.");
    const provider = fakeProvider(identity, failure);

    await expect(provider.complete(request)).rejects.toBe(failure);
    expect(provider.requests).toEqual([request]);
  });
});

describe("ProviderError", () => {
  it("carries its kind and, when the call was billed, the tokens it cost", () => {
    const billed = { inputTokens: 2_000, outputTokens: 500 };

    expect(new ProviderError("http", "HTTP 529")).toMatchObject({
      name: "ProviderError",
      kind: "http",
      message: "HTTP 529",
      usage: undefined,
    });
    expect(new ProviderError("no-answer", "refusal", billed).usage).toEqual(billed);
  });
});
