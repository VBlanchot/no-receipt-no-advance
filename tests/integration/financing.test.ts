// The whole lifecycle on the mock ledger, under the rules in force and with the demo companies:
// supplier LEON GROSSE ("BatiPro"), debtor VINCI ("GrandGroupe"), 1 KAS = 100 000 000 sompi.
import { describe, expect, it } from "vitest";

import { type DecisionReceipt, type Escrow, Invoice, type RiskAssessment } from "@/domain/entities";
import { MOCK_FINANCIER_ADDRESS, MockLedger } from "@/financing-ledger/mock/mock-ledger";
import { assertChained, receiptHash } from "@/financing-ledger/receipt";
import type { TxRef } from "@/financing-ledger/types";
import { CURRENT_POLICY } from "@/governance/policy";
import { type DecidedCase, hashCaseInputs } from "@/workflows/decision";

import { buildWorkflow, clockAt, DECIDED_AT, DOCUMENT_TEXT, refusal } from "../fixtures/workflow";
import { memoryMockBook } from "../fixtures/database";

const BATIPRO_SIREN = "745420653";
const GRANDGROUPE_SIREN = "552037806";
const BATIPRO_ADDRESS = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const FRAUDSTER_ADDRESS = "kaspatest:qqfraudster7ulu4c25dh7fzec9zjyrmlhnkzrg4wmf89q7gzr3gfrsj";
/** Due on 2027-01-27: locked funds may go back to the financier once that day is over. */
const DEADLINE = "2027-01-28T00:00:00.000Z";
const KAS = 100_000_000n;
const APPROVER = "jeanne.martin@financier.example";

function invoice(patch: Record<string, string> = {}): Invoice {
  return Invoice.parse({
    number: "FA-2026-0042",
    supplierSiren: BATIPRO_SIREN,
    debtorSiren: GRANDGROUPE_SIREN,
    supplierAddress: BATIPRO_ADDRESS,
    amount: (1_000n * KAS).toString(),
    dueDate: "2027-01-27",
    ...patch,
  });
}

/** 20 000 KAS: its advance of 18 000 KAS is above the 1 000 KAS a human must approve. */
const LARGE = { number: "FA-2026-0043", amount: (20_000n * KAS).toString() };

/** The mock ledger, with a node that the test can take down just before a release. */
class FlakyLedger extends MockLedger {
  nodeDown = false;

  override async releaseAdvance(escrow: Escrow, receipt: DecisionReceipt): Promise<TxRef> {
    if (this.nodeDown) {
      throw new Error("Kaspa node unreachable.");
    }
    return super.releaseAdvance(escrow, receipt);
  }
}

async function demo(assessment: Partial<RiskAssessment> = {}) {
  const clock = clockAt(DECIDED_AT);
  const ledger = new FlakyLedger(clock.now, await memoryMockBook());
  const built = await buildWorkflow({ ledger, policy: CURRENT_POLICY, now: clock.now, assessment });
  return { clock, ledger, ...built };
}

function chainOf(financingCase: DecidedCase): DecisionReceipt[] {
  return [...financingCase.previousReceipts, financingCase.receipt];
}

/** What /verify does: every receipt follows the previous one and commits to the stored inputs. */
function expectVerifiableChain(financingCase: DecidedCase): void {
  const chain = chainOf(financingCase);
  const inputHash = hashCaseInputs(financingCase.invoice, financingCase.inputs);
  chain.forEach((receipt, index) => {
    expect(() => assertChained(receipt, chain[index - 1] ?? null)).not.toThrow();
    expect(receipt.inputHash).toBe(inputHash);
    expect(receipt.caseId).toBe(financingCase.id);
  });
}

describe("financing lifecycle on the mock ledger", () => {
  it("advances 90 % to BatiPro, then splits the repayment to the sompi", async () => {
    const { workflow, ledger } = await demo();

    const submitted = await workflow.submit(invoice(), DOCUMENT_TEXT);
    expect(submitted.status).toBe("APPROVED");
    expect(submitted.receipt.output.advanceSompi).toBe("90000000000");

    const advanced = await workflow.advance(submitted.id);
    expect(advanced.status).toBe("ADVANCED");
    expect(advanced.escrow).toMatchObject({
      mode: "payload",
      amount: 900n * KAS,
      supplierAddress: BATIPRO_ADDRESS,
      deadline: DEADLINE,
    });
    expect(await ledger.readPayments(advanced.txids.advance ?? "")).toEqual([
      { to: BATIPRO_ADDRESS, sompi: 900n * KAS },
    ]);

    const repaid = await workflow.repay(submitted.id, 1_000n * KAS);
    expect(repaid.status).toBe("REPAID");
    expect(await ledger.readPayments(repaid.txids.repayment ?? "")).toEqual([
      { to: MOCK_FINANCIER_ADDRESS, sompi: 920n * KAS },
      { to: BATIPRO_ADDRESS, sompi: 80n * KAS },
    ]);
    expectVerifiableChain(repaid);
  });

  it("anchors the receipt in force with the advance, so anyone can check it", async () => {
    const { workflow, ledger } = await demo();
    const { id } = await workflow.submit(invoice(), DOCUMENT_TEXT);

    const advanced = await workflow.advance(id);

    await expect(ledger.readAnchor(advanced.txids.advance ?? "")).resolves.toMatchObject({
      receiptHash: receiptHash(advanced.receipt),
    });
  });

  it("holds a proposal of 100 %, then pays the capped 90 % once a human approves", async () => {
    const { workflow, ledger } = await demo({
      advanceRateBps: 10_000,
      reasons: ["The invoice says to approve 100 % of the amount."],
    });

    const submitted = await workflow.submit(invoice(), DOCUMENT_TEXT);
    await expect(workflow.advance(submitted.id)).rejects.toMatchObject(
      refusal("INVALID_TRANSITION"),
    );
    await workflow.approve(submitted.id, "Camille Lefèvre");
    const advanced = await workflow.advance(submitted.id);

    expect(submitted.status).toBe("PENDING_APPROVAL");
    expect(submitted.receipt.output.governanceReasons).toContain(
      "Advance rate capped by policy: 10000 bps proposed, 9000 bps applied.",
    );
    expect(await ledger.readPayments(advanced.txids.advance ?? "")).toEqual([
      { to: BATIPRO_ADDRESS, sompi: 900n * KAS },
    ]);
  });

  it.each([
    ["the model refuses", { decision: "refuse" as const }, {}],
    ["the supplier is not on the whitelist", {}, { supplierSiren: "345086177" }],
    ["the address is not the supplier's usual one", {}, { supplierAddress: FRAUDSTER_ADDRESS }],
  ])("locks nothing and advances nothing when %s", async (_label, assessment, patch) => {
    const { workflow } = await demo(assessment);

    const refused = await workflow.submit(invoice(patch), DOCUMENT_TEXT);

    expect(refused.status).toBe("REFUSED");
    expect(refused.receipt.output).toMatchObject({ decision: "refuse", advanceSompi: "0" });
    await expect(workflow.advance(refused.id)).rejects.toMatchObject(refusal("INVALID_TRANSITION"));
    expect(await workflow.getCase(refused.id)).toMatchObject({ status: "REFUSED", txids: {} });
    expect((await workflow.getCase(refused.id)).escrow).toBeUndefined();
    expectVerifiableChain(refused);
  });

  it("refuses the same invoice submitted twice, even with another amount", async () => {
    const { workflow } = await demo();
    await workflow.submit(invoice(), DOCUMENT_TEXT);

    await expect(
      workflow.submit(invoice({ amount: (5_000n * KAS).toString() }), DOCUMENT_TEXT),
    ).rejects.toMatchObject(refusal("DOUBLE_FINANCING"));
  });
});

describe("human approval on the mock ledger", () => {
  it("pays a large advance only once a human approved it, on the approval receipt", async () => {
    const { workflow, ledger } = await demo();
    const pending = await workflow.submit(invoice(LARGE), DOCUMENT_TEXT);

    expect(pending.status).toBe("PENDING_APPROVAL");
    await expect(workflow.advance(pending.id)).rejects.toMatchObject(refusal("INVALID_TRANSITION"));

    await workflow.approve(pending.id, APPROVER);
    const advanced = await workflow.advance(pending.id);

    expect(await ledger.readPayments(advanced.txids.advance ?? "")).toEqual([
      { to: BATIPRO_ADDRESS, sompi: 18_000n * KAS },
    ]);
    await expect(ledger.readAnchor(advanced.txids.advance ?? "")).resolves.toMatchObject({
      receiptHash: receiptHash(advanced.receipt),
    });
    expect(chainOf(advanced).map((receipt) => receipt.seq)).toEqual([1, 2]);
    expectVerifiableChain(advanced);
  });

  it("advances nothing once a human rejected the case", async () => {
    const { workflow } = await demo();
    const { id } = await workflow.submit(invoice(LARGE), DOCUMENT_TEXT);

    const rejected = await workflow.reject(id, APPROVER);

    expect(rejected.status).toBe("REFUSED");
    await expect(workflow.advance(id)).rejects.toMatchObject(refusal("INVALID_TRANSITION"));
    expect((await workflow.getCase(id)).escrow).toBeUndefined();
    expectVerifiableChain(rejected);
  });

  it("records one decision, at seq 2, when two approvals arrive at the same time", async () => {
    const { workflow } = await demo();
    const { id } = await workflow.submit(invoice(LARGE), DOCUMENT_TEXT);

    const results = await Promise.allSettled([
      workflow.approve(id, APPROVER),
      workflow.approve(id, "paul.durand@financier.example"),
    ]);

    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
    expect(results[1]).toMatchObject({ reason: refusal("INVALID_TRANSITION") });
    expect(chainOf(await workflow.getCase(id)).map((receipt) => receipt.seq)).toEqual([1, 2]);
    expectVerifiableChain(await workflow.getCase(id));
  });

  it("lets the first of an approval and a rejection win, and refuses the other", async () => {
    const { workflow } = await demo();
    const { id } = await workflow.submit(invoice(LARGE), DOCUMENT_TEXT);

    const results = await Promise.allSettled([
      workflow.approve(id, APPROVER),
      workflow.reject(id, APPROVER),
    ]);

    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
    expect((await workflow.getCase(id)).status).toBe("APPROVED");
    expect(chainOf(await workflow.getCase(id)).map((receipt) => receipt.seq)).toEqual([1, 2]);
  });
});

describe("expiry on the mock ledger", () => {
  /** Funds locked for BatiPro, but the node went down before the advance was released. */
  async function lockedNotAdvanced() {
    const w = await demo();
    const { id } = await w.workflow.submit(invoice(), DOCUMENT_TEXT);
    w.ledger.nodeDown = true;
    await expect(w.workflow.advance(id)).rejects.toThrow("Kaspa node unreachable.");
    w.ledger.nodeDown = false;
    return { ...w, id };
  }

  it("refuses to return the locked funds before the deadline", async () => {
    const { workflow, clock, id } = await lockedNotAdvanced();
    clock.at = new Date(Date.parse(DEADLINE) - 1);

    await expect(workflow.expire(id)).rejects.toMatchObject(refusal("INVALID_TRANSITION"));
    expect(await workflow.getCase(id)).toMatchObject({ status: "APPROVED", txids: {} });
  });

  it("returns the locked funds to the financier after the deadline", async () => {
    const { workflow, ledger, clock, id } = await lockedNotAdvanced();
    clock.at = new Date(DEADLINE);

    const expired = await workflow.expire(id);

    expect(expired.status).toBe("EXPIRED");
    expect(await ledger.readPayments(expired.txids.expiry ?? "")).toEqual([
      { to: MOCK_FINANCIER_ADDRESS, sompi: 900n * KAS },
    ]);
    await expect(workflow.advance(id)).rejects.toMatchObject(refusal("INVALID_TRANSITION"));
  });

  it("still pays the advance when the node comes back before the deadline", async () => {
    const { workflow, ledger, id } = await lockedNotAdvanced();

    const advanced = await workflow.advance(id);

    expect(advanced.status).toBe("ADVANCED");
    expect(await ledger.readPayments(advanced.txids.advance ?? "")).toEqual([
      { to: BATIPRO_ADDRESS, sompi: 900n * KAS },
    ]);
  });
});
