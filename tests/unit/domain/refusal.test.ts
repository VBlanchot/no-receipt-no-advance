import { describe, expect, it } from "vitest";

import { Refusal } from "@/domain/refusal";

describe("Refusal", () => {
  const refusal = new Refusal("GOVERNANCE_REFUSED", "Repayment refused.");

  it("carries a stable code next to a message meant for the caller", () => {
    expect(refusal.code).toBe("GOVERNANCE_REFUSED");
    expect(refusal.message).toBe("Repayment refused.");
  });

  it("is an error, so it can be thrown and told apart from a crash by its name", () => {
    expect(refusal).toBeInstanceOf(Error);
    expect(refusal.name).toBe("Refusal");
    expect(new Error("disk full")).not.toBeInstanceOf(Refusal);
  });
});
