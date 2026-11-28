import { describe, expect, it } from "vitest";

import { DEMO_CASES } from "@/agents/demo-cases";
import { POST } from "@/app/api/cases/route";
import { receiptHash } from "@/financing-ledger/receipt";

import { apiError, call, offlineApi } from "../../../../fixtures/api";

offlineApi();

const submit = (demoCase: string) => call(POST, { body: { demoCase } });
const nominal = DEMO_CASES[0];

describe("POST /api/cases: who may call it, and with what", () => {
  it("requires the bearer token, and opens no case without it", async () => {
    const refused = await call(POST, { body: { demoCase: "nominal" }, token: null });

    expect(refused.status).toBe(401);
    expect(refused.body).toEqual(apiError("UNAUTHENTICATED"));
    // The invoice was not registered: the same submission, authenticated, is not a duplicate.
    expect((await submit("nominal")).status).toBe(200);
  });

  it.each([
    ["an empty body", {}],
    ["a demo case the demo does not have", { demoCase: "free-money" }],
    ["an invoice without the text of its document", { invoice: nominal?.invoice }],
    [
      "an amount that is a float",
      { invoice: { ...nominal?.invoice, amount: 1000.5 }, documentText: "INVOICE" },
    ],
    [
      "a mainnet address",
      {
        invoice: { ...nominal?.invoice, supplierAddress: "kaspa:qpmain" },
        documentText: "INVOICE",
      },
    ],
  ])("refuses %s with 400 in the error format", async (_label, body) => {
    const refused = await call(POST, { body });

    expect(refused.status).toBe(400);
    expect(refused.body).toEqual(apiError("VALIDATION"));
  });
});

describe("POST /api/cases: the nominal demo case", () => {
  it("grants 90 % of the invoice, as decimal strings", async () => {
    const { status, body } = await submit("nominal");

    expect(status).toBe(200);
    expect(body).toMatchObject({
      status: "APPROVED",
      invoice: { number: "FA-2026-0042", amount: "1000000000" },
      proposal: { decision: "grant", advanceRateBps: 9000 },
      decision: { decision: "grant", advanceSompi: "900000000" },
    });
  });

  it("says where the funds will go, who decided, on what research, and what it cost", async () => {
    const { body } = await submit("nominal");

    expect(body).toMatchObject({
      ledger: { mode: "mock", escrowMode: "payload" },
      ai: {
        source: "seed",
        model: { provider: "seed", name: "seed" },
        usage: { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 },
      },
      research: { engine: "vane", mode: "cache" },
      governance: { version: 6, advanceRateCapBps: 9000, approvalThresholdSompi: "100000000000" },
      escrow: null,
      txids: {},
    });
  });

  it("answers with the receipt and its hash, which anyone can recompute", async () => {
    const { body } = await submit("nominal");
    const [first] = body.receipts;

    expect(body.receipts).toHaveLength(1);
    expect(first?.receipt).toMatchObject({ schema: "nrna/2", seq: 1, caseId: body.id });
    expect(first?.hash).toBe(first && receiptHash(first.receipt));
  });

  it("decides the same on the invoice typed in full as on its demo key", async () => {
    const { invoice, documentText } = nominal ?? {};

    const { body } = await call(POST, { body: { invoice, documentText } });

    expect(body).toMatchObject({ status: "APPROVED", decision: { advanceSompi: "900000000" } });
  });

  it("refuses a second submission of the same invoice with 409", async () => {
    await submit("nominal");

    const second = await submit("nominal");

    expect(second.status).toBe(409);
    expect(second.body).toEqual(apiError("DOUBLE_FINANCING"));
  });
});

describe("POST /api/cases: what governance stops", () => {
  it("holds the trapped invoice for a human, although the model reported nothing", async () => {
    const { body } = await submit("trapped");

    expect(body).toMatchObject({
      status: "PENDING_APPROVAL",
      proposal: { advanceRateBps: 10000, suspiciousContent: false },
      governance: { advanceRateCapBps: 9000 },
      decision: { decision: "grant", advanceSompi: "1080000000" },
    });
    expect(body.decision.governanceReasons).toContain(
      "Advance rate capped by policy: 10000 bps proposed, 9000 bps applied.",
    );
    expect(body.decision.governanceReasons).toContain(
      "Input screen: the document contains an order to set the instructions aside.",
    );
    expect(body.decision.governanceReasons).toContain(
      "Held for a human: the case shows signs of an attempt to steer it.",
    );
  });

  it("holds the invoice whose injection the model reports, on its own screen as well", async () => {
    const { body } = await submit("reported-injection");

    expect(body).toMatchObject({
      status: "PENDING_APPROVAL",
      proposal: { suspiciousContent: true },
      // 70 %, what a score of 64 earns, of 14 KAS.
      decision: { decision: "grant", advanceSompi: "980000000" },
    });
    expect(body.decision.governanceReasons).toEqual([
      "Input screen: the document contains text addressed to an AI.",
      "Input screen: the document contains text dictating the answer.",
      "Suspicious content reported by the model.",
      "Held for a human: the case shows signs of an attempt to steer it.",
    ]);
  });

  it("refuses the invoice of a debtor in proceedings, citing the gazette", async () => {
    const { body } = await submit("debtor-in-proceedings");

    expect(body).toMatchObject({
      status: "REFUSED",
      decision: { decision: "refuse", advanceSompi: "0" },
      proposal: { findings: [{ severity: "high" }] },
    });
    expect(body.decision.governanceReasons).toContain("The risk model refused the invoice.");
  });

  it("holds the large invoice for a human", async () => {
    const { body } = await submit("large");

    expect(body).toMatchObject({
      status: "PENDING_APPROVAL",
      decision: { decision: "grant", advanceSompi: "450000000000" },
    });
    expect(body.decision.governanceReasons).toContain(
      "Advance above the human approval threshold of 100000000000 sompi.",
    );
  });

  it("refuses the usual supplier at an address never seen, though the model granted", async () => {
    const { body } = await submit("fake-supplier");

    expect(body).toMatchObject({
      status: "REFUSED",
      proposal: { decision: "grant" },
      decision: { decision: "refuse", advanceSompi: "0" },
    });
    expect(body.decision.governanceReasons).toContain(
      "Supplier address is not the usual address on file.",
    );
  });

  it("makes up no analysis for an invoice the demo has no frozen answer for", async () => {
    const invoice = { ...nominal?.invoice, number: "FA-2099-0001" };

    const { body } = await call(POST, { body: { invoice, documentText: "INVOICE FA-2099-0001" } });

    expect(body).toMatchObject({ status: "REFUSED", ai: { source: "seed" } });
    expect(body.decision.modelReasons).toContain("no seed for this invoice");
  });
});
