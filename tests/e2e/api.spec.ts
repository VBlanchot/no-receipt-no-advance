// The API as Next.js really serves it: routing, dynamic segments, authentication and JSON, on the
// offline mock ledger. Each demo invoice can be financed once per server: of the spec files on
// the shared server (playwright.config.ts), this is the only one that submits any.
import { expect, test } from "@playwright/test";

import { E2E_API_TOKEN } from "./api-token";

const authorization = `Bearer ${E2E_API_TOKEN}`;

/** Well formed, and held by no case: what a route answers for it shows how far the request got. */
const NO_SUCH_CASE = "/api/cases/case-0000000000000000";
const CASE_ACTIONS = ["approve", "reject", "advance", "repay", "expire"];
const ROUTES = [
  ["GET", "/api/demo-cases"],
  ["GET", NO_SUCH_CASE],
  ["POST", "/api/cases"],
  ...CASE_ACTIONS.map((action) => ["POST", `${NO_SUCH_CASE}/${action}`] as const),
  ["POST", "/api/verify"],
] as const;

test.describe("without a token", () => {
  for (const [method, path] of ROUTES) {
    test(`${method} ${path} answers 401 in the single error format`, async ({ request }) => {
      const refused = await request.fetch(path, { method });

      expect(refused.status()).toBe(401);
      expect(await refused.json()).toMatchObject({
        error: { code: "UNAUTHENTICATED", correlationId: refused.headers()["x-correlation-id"] },
      });
    });
  }
});

test.describe("with the token", () => {
  test.use({ extraHTTPHeaders: { authorization } });

  test("lists the demo invoices without their frozen answers", async ({ request }) => {
    const listed = await request.get("/api/demo-cases");
    const { disclaimer, cases } = await listed.json();

    expect(listed.status()).toBe(200);
    expect(disclaimer).toContain("fictitious");
    expect(cases).toHaveLength(7);
    expect(JSON.stringify(cases)).not.toContain("seedAssessment");
  });

  test("lends no frozen answer to a demo invoice owed by another debtor", async ({ request }) => {
    const { cases } = await (await request.get("/api/demo-cases")).json();
    const invoiceOf = (wanted: string) =>
      cases.find(({ key }: { key: string }) => key === wanted).invoice;
    // The nominal invoice, granted by its seed, here owed by the debtor in proceedings.
    const invoice = {
      ...invoiceOf("nominal"),
      debtorSiren: invoiceOf("debtor-in-proceedings").debtorSiren,
    };

    const submitted = await request.post("/api/cases", {
      data: { invoice, documentText: "INVOICE FA-2026-0042" },
    });
    const decided = await submitted.json();

    expect(submitted.status()).toBe(200);
    expect(decided).toMatchObject({
      status: "REFUSED",
      ai: { source: "seed" },
      decision: { decision: "refuse", advanceSompi: "0" },
    });
    expect(decided.decision.modelReasons).toContain("no seed for this invoice");
    expect(JSON.stringify(decided)).not.toContain("active large company");
  });

  test("refuses an invoice paid to an unusual address, and reads the case back", async ({
    request,
  }) => {
    const submitted = await request.post("/api/cases", {
      data: { demoCase: "fake-supplier" },
    });
    const decided = await submitted.json();

    expect(submitted.status()).toBe(200);
    expect(decided).toMatchObject({
      status: "REFUSED",
      ledger: { mode: "mock", escrowMode: "payload" },
      ai: { source: "seed" },
      research: { mode: "cache" },
      decision: {
        decision: "refuse",
        advanceSompi: "0",
        governanceReasons: expect.arrayContaining([
          "Supplier address is not the usual address on file.",
        ]),
      },
    });

    const found = await request.get(`/api/cases/${decided.id}`);
    expect(await found.json()).toEqual(decided);

    const again = await request.post("/api/cases", {
      data: { demoCase: "fake-supplier" },
    });
    expect(again.status()).toBe(409);
  });

  test("runs the large invoice from the human approval to a verified receipt", async ({
    request,
  }) => {
    const submitted = await request.post("/api/cases", { data: { demoCase: "large" } });
    const { id, status } = await submitted.json();
    const step = async (action: string, data?: object) => {
      const answer = await request.post(`/api/cases/${id}/${action}`, data ? { data } : {});
      return { status: answer.status(), body: await answer.json() };
    };

    expect(status).toBe("PENDING_APPROVAL");
    expect((await step("advance")).status).toBe(409);
    expect((await step("approve", { approver: "  " })).status).toBe(400);

    const approved = await step("approve", { approver: "the e2e approver" });
    expect(approved.body.status).toBe("APPROVED");
    expect(approved.body.receipts).toHaveLength(2);

    const paid = await step("advance");
    expect(paid.body).toMatchObject({
      status: "ADVANCED",
      ledger: { mode: "mock", escrowMode: "payload" },
      escrow: { mode: "payload", amount: "450000000000" },
    });
    expect((await step("expire")).status).toBe(409);

    const repaid = await step("repay", { paidSompi: "500000000000" });
    expect(repaid.body.status).toBe("REPAID");
    expect(Object.keys(repaid.body.txids)).toEqual(["advance", "repayment"]);

    // The receipt in force is the one the human chained: the funds were locked on that one.
    const { receipt, hash } = repaid.body.receipts[1];
    const verify = async (data: object) => (await request.post("/api/verify", { data })).json();

    const sound = await verify({ receipt, expectedHash: hash, txid: repaid.body.txids.advance });
    expect(sound).toMatchObject({
      verified: true,
      ledger: { mode: "mock", escrowMode: "payload" },
    });
    expect(sound.checks).toHaveLength(8);

    const forged = { ...receipt, output: { ...receipt.output, score: receipt.output.score - 1 } };
    const refused = await verify({ receipt: forged, expectedHash: hash });
    const broken = refused.checks.filter(({ ok }: { ok: boolean }) => !ok);
    expect(refused.verified).toBe(false);
    expect(broken.map(({ name }: { name: string }) => name)).toEqual(
      expect.arrayContaining(["receipt-hash", "escrow-address"]),
    );
  });

  test("answers 404 for a case that does not exist", async ({ request }) => {
    const missing = await request.get(NO_SUCH_CASE);

    expect(missing.status()).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: "CASE_NOT_FOUND" } });
  });
});
