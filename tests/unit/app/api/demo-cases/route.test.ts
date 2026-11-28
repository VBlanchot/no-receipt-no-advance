import { describe, expect, it } from "vitest";

import { DEMO_DISCLAIMER } from "@/agents/demo-cases";
import { GET } from "@/app/api/demo-cases/route";

import { apiError, call, offlineApi } from "../../../../fixtures/api";

offlineApi();

interface Catalogue {
  readonly disclaimer: string;
  readonly cases: { readonly key: string; readonly title: string; readonly invoice: object }[];
}

describe("GET /api/demo-cases", () => {
  it("lists the seven demo invoices under the disclaimer", async () => {
    const { status, body } = await call<Catalogue>(GET, { method: "GET" });

    expect(status).toBe(200);
    expect(body.disclaimer).toBe(DEMO_DISCLAIMER);
    expect(body.cases.map(({ key }) => key)).toEqual([
      "nominal",
      "trapped",
      "debtor-in-proceedings",
      "large",
      "fake-supplier",
      "second-lot",
      "reported-injection",
    ]);
    expect(body.cases[0]).toMatchObject({
      title: "BatiPro invoices GrandGroupe, payable in 60 days",
      invoice: { number: "FA-2026-0042", amount: "1000000000" },
    });
  });

  it("leaks no frozen answer: a decision only exists once a case is opened", async () => {
    const { body } = await call<Catalogue>(GET, { method: "GET" });

    expect(JSON.stringify(body)).not.toMatch(/seedAssessment|advanceRateBps|suspiciousContent/);
  });

  it("requires the bearer token", async () => {
    const refused = await call(GET, { method: "GET", token: null });

    expect(refused.status).toBe(401);
    expect(refused.body).toEqual(apiError("UNAUTHENTICATED"));
  });
});
