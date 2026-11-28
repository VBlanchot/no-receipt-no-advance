import { describe, expect, it } from "vitest";

import { MockLedger } from "@/financing-ledger/mock/mock-ledger";
import { receiptHash } from "@/financing-ledger/receipt";
import { CURRENT_POLICY } from "@/governance/policy";
import { caseView } from "@/infrastructure/case-view";

import { buildWorkflow, clockAt, DECIDED_AT, DOCUMENT_TEXT } from "../../fixtures/workflow";
import { demoCase } from "../../fixtures/composition";
import { memoryMockBook } from "../../fixtures/database";

const policy = CURRENT_POLICY;
const KASPA = { mode: "kaspa", escrowMode: "covenant" } as const;

/** A workflow on the mock ledger whose model proposes what the test says. */
async function world(assessment = {}) {
  const clock = clockAt(DECIDED_AT);
  const ledger = new MockLedger(clock.now, await memoryMockBook());
  const { workflow } = await buildWorkflow({ ledger, policy, now: clock.now, assessment });
  return { workflow, context: { ledger, policy } };
}

const nominal = demoCase("nominal").invoice;
const large = demoCase("large").invoice;

describe("caseView", () => {
  it("shows the ledger and the escrow mode before any fund is locked", async () => {
    const { workflow, context } = await world();

    const view = caseView(await workflow.submit(nominal, DOCUMENT_TEXT), context);

    expect(view.ledger).toEqual({ mode: "mock", escrowMode: "payload" });
    expect(view.escrow).toBeNull();
    expect(view.txids).toEqual({});
  });

  it("names the ledger it is given, never a mode of its own", async () => {
    const { workflow, context } = await world();
    const decided = await workflow.submit(nominal, DOCUMENT_TEXT);

    expect(caseView(decided, { ...context, ledger: KASPA }).ledger).toEqual(KASPA);
  });

  it("shows the source, the model, the usage and the cost of the decision", async () => {
    const { workflow, context } = await world();

    const view = caseView(await workflow.submit(nominal, DOCUMENT_TEXT), context);

    expect(view.ai).toEqual({
      source: "live",
      model: { provider: "anthropic", name: "claude-haiku-5-5" },
      usage: { inputTokens: 93000, outputTokens: 5300, costMicroUsd: 11950 },
    });
    expect(view.research).toMatchObject({ engine: "vane", mode: "cache" });
  });

  it("shows the proposal next to the cap: 100 % asked, 90 % granted, and why", async () => {
    const { workflow, context } = await world({ advanceRateBps: 10_000 });

    const view = caseView(await workflow.submit(nominal, DOCUMENT_TEXT), context);

    expect(view.proposal.advanceRateBps).toBe(10_000);
    expect(view.proposal.findings).toHaveLength(1);
    expect(view.governance).toEqual({
      version: 6,
      advanceRateCapBps: 9_000,
      scoreBands: [
        { minScore: 80, rateBps: 9_000 },
        { minScore: 60, rateBps: 7_000 },
      ],
      invoiceCapSompi: 5_000_000_000_000n,
      approvalThresholdSompi: 100_000_000_000n,
      financierFeeBps: 200,
      usualSupplierAddress: nominal.supplierAddress,
    });
    expect(view.decision.advanceSompi).toBe("900000000");
    expect(view.decision.governanceReasons).toContain(
      "Advance rate capped by policy: 10000 bps proposed, 9000 bps applied.",
    );
  });

  it("names the usual address of the supplier of the case, and of no other supplier", async () => {
    const { workflow, context } = await world();
    const paidElsewhere = demoCase("fake-supplier").invoice;
    const stranger = { ...nominal, supplierSiren: "100000009" };

    const diverted = caseView(await workflow.submit(paidElsewhere, DOCUMENT_TEXT), context);
    const unknown = caseView(await workflow.submit(stranger, DOCUMENT_TEXT), context);

    expect(diverted.governance.usualSupplierAddress).toBe(nominal.supplierAddress);
    expect(diverted.invoice.supplierAddress).not.toBe(nominal.supplierAddress);
    expect(unknown.governance.usualSupplierAddress).toBeNull();
    expect(Object.values(unknown.governance)).not.toContain(nominal.supplierAddress);
  });

  it("lists every receipt with its hash, oldest first, the decision in force last", async () => {
    const { workflow, context } = await world();
    const pending = await workflow.submit(large, DOCUMENT_TEXT);

    const view = caseView(await workflow.approve(pending.id, "the approver"), context);

    expect(view.status).toBe("APPROVED");
    expect(view.receipts.map(({ receipt }) => receipt.seq)).toEqual([1, 2]);
    expect(view.receipts.map(({ hash }) => hash)).toEqual(
      view.receipts.map(({ receipt }) => receiptHash(receipt)),
    );
    expect(view.decision).toBe(view.receipts[1]?.receipt.output);
  });

  it("keeps the cost of the model on a case a human then decided for free", async () => {
    const { workflow, context } = await world();
    const pending = await workflow.submit(large, DOCUMENT_TEXT);

    const view = caseView(await workflow.approve(pending.id, "the approver"), context);

    expect(view.receipts[1]?.receipt.usage.costMicroUsd).toBe(0);
    expect(view.ai.usage.costMicroUsd).toBe(11950);
  });

  it("shows the escrow and the transactions once the advance is paid", async () => {
    const { workflow, context } = await world();
    const { id } = await workflow.submit(nominal, DOCUMENT_TEXT);

    const view = caseView(await workflow.advance(id), context);

    expect(view.escrow).toMatchObject({ mode: "payload", amount: 900_000_000n });
    expect(view.txids.advance).toMatch(/^[0-9a-f]{64}$/);
  });

  it("shows how the repayment was split, and nothing before the debtor paid", async () => {
    const { workflow, context } = await world();
    const { id } = await workflow.submit(nominal, DOCUMENT_TEXT);
    const advanced = await workflow.advance(id);

    expect(caseView(advanced, context).repayment).toBeNull();
    expect(caseView(await workflow.repay(id, nominal.amount), context).repayment).toEqual({
      financierSompi: 920_000_000n,
      supplierSompi: 80_000_000n,
    });
  });

  it("gives away neither the salt nor the document hash of the hashed inputs", async () => {
    const { workflow, context } = await world();
    const decided = await workflow.submit(nominal, DOCUMENT_TEXT);

    const view = caseView(decided, context);

    expect(Object.keys(view)).not.toContain("inputs");
    expect(JSON.stringify(view.research)).not.toContain(decided.inputs.salt);
  });
});
