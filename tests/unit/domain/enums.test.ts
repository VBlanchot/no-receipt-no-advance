import { describe, expect, it } from "vitest";

import { CaseStatus, Decision, DecisionSource, EscrowMode } from "@/domain/enums";

describe("domain enums", () => {
  it("accepts the values the workflow emits", () => {
    expect(CaseStatus.parse("PENDING_APPROVAL")).toBe("PENDING_APPROVAL");
    expect(EscrowMode.parse("payload")).toBe("payload");
    expect(DecisionSource.parse("seed-fallback")).toBe("seed-fallback");
    expect(Decision.parse("refuse")).toBe("refuse");
  });

  it.each([
    ["a case status outside the lifecycle", CaseStatus, "PAID"],
    ["a lower-case case status", CaseStatus, "scored"],
    ["an escrow mode that could pass a fallback off as a covenant", EscrowMode, "signature"],
    ["an untraced decision source", DecisionSource, "cache"],
    ["a decision that is neither grant nor refuse", Decision, "approve"],
  ])("refuses %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});
