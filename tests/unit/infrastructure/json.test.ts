import { describe, expect, it } from "vitest";

import { toJson } from "@/infrastructure/json";

describe("toJson", () => {
  it("writes sompi as exact decimal strings, beyond what a JS number holds", () => {
    expect(toJson({ amount: 9_007_199_254_740_993n, text: "ok" })).toBe(
      '{"amount":"9007199254740993","text":"ok"}',
    );
  });
});
