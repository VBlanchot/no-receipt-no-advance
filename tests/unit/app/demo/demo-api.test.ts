import { describe, expect, it } from "vitest";

import { type CaseJson, stepRequest, submitRequest } from "@/app/demo/demo-api";

/** Only what the requests read of a case. */
const VIEW = { id: "case-0101010101010101", invoice: { amount: "1000000000" } } as CaseJson;

describe("submitRequest", () => {
  it("opens a case from the key of a demo invoice", () => {
    expect(submitRequest("trapped")).toEqual({
      path: "/api/cases",
      body: { demoCase: "trapped" },
    });
  });
});

describe("stepRequest", () => {
  it.each(["advance", "expire"] as const)("asks to %s the case, with nothing to add", (step) => {
    expect(stepRequest(step, VIEW)).toEqual({
      path: `/api/cases/case-0101010101010101/${step}`,
      body: {},
    });
  });

  it.each(["approve", "reject"] as const)("signs a human decision to %s", (step) => {
    const { path, body } = stepRequest(step, VIEW);

    expect(path).toBe(`/api/cases/case-0101010101010101/${step}`);
    expect(body).toEqual({ approver: "demo-operator" });
  });

  it("repays the invoice amount, as the decimal string the case gave", () => {
    expect(stepRequest("repay", VIEW).body).toEqual({ paidSompi: "1000000000" });
  });
});
