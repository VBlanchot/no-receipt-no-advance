import { describe, expect, it } from "vitest";

import { ProviderError } from "@/agents/providers/provider";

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
