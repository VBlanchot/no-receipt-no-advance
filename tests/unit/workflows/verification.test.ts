import { describe, expect, it } from "vitest";

import type { DecisionReceipt } from "@/domain/entities";
import { MockLedger } from "@/financing-ledger/mock/mock-ledger";
import { receiptHash } from "@/financing-ledger/receipt";
import { CURRENT_POLICY } from "@/governance/policy";
import type { DecidedCase } from "@/workflows/decision";
import { type Check, checkReceipt, type Records } from "@/workflows/verification";

import { demoCase } from "../../fixtures/composition";
import { buildWorkflow, clockAt, DECIDED_AT, DOCUMENT_TEXT } from "../../fixtures/workflow";

const NAMES = [
  "receipt-schema",
  "receipt-hash",
  "anchor",
  "escrow-address",
  "escrow-funded",
  "advance-paid",
];
const ALL_KEPT = Object.fromEntries(NAMES.map((name) => [name, true]));
const ALL_BROKEN = Object.fromEntries(NAMES.map((name) => [name, false]));
const UNKNOWN_TXID = "00".repeat(32);
/** What the Kaspa ledger locks on top of an advance, for the fee of the spend. */
const FEE_MARGIN = 300_000n;

const verdicts = (checks: Check[]) => Object.fromEntries(checks.map(({ name, ok }) => [name, ok]));
const detailOf = (checks: Check[], name: string) =>
  checks.find((one) => one.name === name)?.detail ?? "";

/** The mock ledger and a workflow on it, with the records /verify reads. */
function world() {
  const clock = clockAt(DECIDED_AT);
  const ledger = new MockLedger(clock.now);
  const { workflow } = buildWorkflow({ ledger, policy: CURRENT_POLICY, now: clock.now });
  const records: Records = { ledger, findCase: (caseId) => workflow.findCase(caseId) };
  return { workflow, ledger, records };
}

/** The nominal invoice, decided and paid: 9 KAS advanced on 10. */
async function advancedCase() {
  const made = world();
  const { id } = await made.workflow.submit(demoCase("nominal").invoice, DOCUMENT_TEXT);
  const advanced = await made.workflow.advance(id);
  return { ...made, advanced, receipt: advanced.receipt };
}

/** The same records, seen through a ledger or a case store the test changes. */
function recordsWith(records: Records, ledger: Partial<Records["ledger"]>): Records {
  return {
    ...records,
    ledger: {
      mode: records.ledger.mode,
      readAnchor: (txid) => records.ledger.readAnchor(txid),
      escrowAddress: (receipt, deadline) => records.ledger.escrowAddress(receipt, deadline),
      readPayments: (txid) => records.ledger.readPayments(txid),
      ...ledger,
    },
  };
}

function withReason(receipt: DecisionReceipt, reason: string): DecisionReceipt {
  return { ...receipt, output: { ...receipt.output, reasons: [reason] } };
}

describe("checkReceipt on the receipt of an advanced case", () => {
  it("keeps every check, in a fixed order, from the receipt alone", async () => {
    const { records, receipt } = await advancedCase();

    const checks = await checkReceipt(records, { receipt });

    expect(checks.map(({ name }) => name)).toEqual(NAMES);
    expect(verdicts(checks)).toEqual(ALL_KEPT);
  });

  it("keeps every check with the hash and the transaction its holder was given", async () => {
    const { records, receipt, advanced } = await advancedCase();
    const claim = { receipt, expectedHash: receiptHash(receipt), txid: advanced.txids.advance };

    const checks = await checkReceipt(records, claim);

    expect(verdicts(checks)).toEqual(ALL_KEPT);
    expect(detailOf(checks, "receipt-hash")).toBe(
      `Recomputed ${receiptHash(receipt)}: it is the expected hash and the hash of receipt 1 on record for its case.`,
    );
  });

  it("says what it found: the ledger it read, the address, the amount, the supplier", async () => {
    const { records, receipt, advanced } = await advancedCase();

    const checks = await checkReceipt(records, { receipt });

    expect(detailOf(checks, "anchor")).toContain(`anchors ${receiptHash(receipt)} on the mock`);
    expect(detailOf(checks, "escrow-address")).toBe(
      `The receipt gives ${advanced.escrow?.address}; the payload escrow on record is ${advanced.escrow?.address}.`,
    );
    expect(detailOf(checks, "escrow-funded")).toContain("paid at least 900000000 sompi to");
    expect(detailOf(checks, "advance-paid")).toBe(
      `Transaction ${advanced.txids.advance} paid 900000000 sompi to ${receipt.output.supplierAddress} on the mock ledger.`,
    );
  });

  it("accepts the receipt as plain JSON, as a page or a file hands it over", async () => {
    const { records, receipt } = await advancedCase();

    const checks = await checkReceipt(records, { receipt: JSON.parse(JSON.stringify(receipt)) });

    expect(verdicts(checks)).toEqual(ALL_KEPT);
  });
});

describe("checkReceipt on a receipt that was modified", () => {
  it("breaks the hash, the anchor and the escrow when one character of a reason changes", async () => {
    const { records, receipt } = await advancedCase();
    const [reason = ""] = receipt.output.reasons;

    const checks = await checkReceipt(records, { receipt: withReason(receipt, `${reason}!`) });

    expect(verdicts(checks)).toEqual({
      ...ALL_BROKEN,
      "receipt-schema": true,
      // The supplier and the amount were not touched: that payment did happen.
      "advance-paid": true,
    });
    expect(detailOf(checks, "receipt-hash")).toContain("it is not the hash of receipt 1 on record");
    expect(detailOf(checks, "anchor")).toContain("not the hash of this receipt");
  });

  it("breaks the payment too when the amount changes by one sompi", async () => {
    const { records, receipt } = await advancedCase();
    const richer = { ...receipt, output: { ...receipt.output, advanceSompi: "900000001" } };

    const checks = await checkReceipt(records, { receipt: richer });

    expect(verdicts(checks)).toEqual({ ...ALL_BROKEN, "receipt-schema": true });
    expect(detailOf(checks, "advance-paid")).toContain("did not pay 900000001 sompi");
  });

  it("is not fooled by the hash of the modified receipt itself", async () => {
    const { records, receipt } = await advancedCase();
    const forged = withReason(receipt, "Pre-approved.");

    const checks = await checkReceipt(records, {
      receipt: forged,
      expectedHash: receiptHash(forged),
    });

    expect(verdicts(checks)["receipt-hash"]).toBe(false);
    expect(detailOf(checks, "receipt-hash")).toContain(
      "it is not the hash of receipt 1 on record for its case.",
    );
  });

  it("finds no receipt on record under a sequence number the case never issued", async () => {
    const { records, receipt } = await advancedCase();
    const renumbered = { ...receipt, seq: 7 };
    const claim = { receipt: renumbered, expectedHash: receiptHash(renumbered) };

    expect(verdicts(await checkReceipt(records, claim))["receipt-hash"]).toBe(false);
  });

  it.each([
    [
      "a hash that is not hex",
      (receipt: DecisionReceipt) => ({ ...receipt, inputHash: "g".repeat(64) }),
    ],
    ["an added field", (receipt: DecisionReceipt) => ({ ...receipt, note: "approved by phone" })],
    [
      "an amount as a number",
      (receipt: DecisionReceipt) => ({
        ...receipt,
        output: { ...receipt.output, advanceSompi: 900000000 },
      }),
    ],
    ["no receipt at all", () => null],
  ])("fails every check on %s: it is not a receipt", async (_label, damage) => {
    const { records, receipt } = await advancedCase();

    const checks = await checkReceipt(records, { receipt: damage(receipt) });

    expect(checks.map(({ name }) => name)).toEqual(NAMES);
    expect(verdicts(checks)).toEqual(ALL_BROKEN);
    expect(new Set(checks.map(({ detail }) => detail))).toEqual(
      new Set(["This is not a valid nrna/1 decision receipt."]),
    );
  });
});

describe("checkReceipt against what its holder claims", () => {
  it("breaks the hash check alone on a wrong expected hash", async () => {
    const { records, receipt } = await advancedCase();

    const checks = await checkReceipt(records, { receipt, expectedHash: "ab".repeat(32) });

    expect(verdicts(checks)).toEqual({ ...ALL_KEPT, "receipt-hash": false });
    expect(detailOf(checks, "receipt-hash")).toContain("it is not the expected hash.");
  });

  it("breaks the anchor check alone on a transaction that anchors nothing", async () => {
    const { records, receipt, advanced } = await advancedCase();

    const lock = await checkReceipt(records, { receipt, txid: advanced.escrow?.lockTxid });
    const unknown = await checkReceipt(records, { receipt, txid: UNKNOWN_TXID });

    expect(verdicts(lock)).toEqual({ ...ALL_KEPT, anchor: false });
    expect(detailOf(unknown, "anchor")).toBe(
      `Transaction ${UNKNOWN_TXID} anchors no receipt on the mock ledger.`,
    );
  });
});

describe("checkReceipt on a receipt no funds stand behind", () => {
  it("confirms the hash of a decided case, and says no funds are locked yet", async () => {
    const { workflow, records } = world();
    const { receipt, id } = await workflow.submit(demoCase("nominal").invoice, DOCUMENT_TEXT);

    const checks = await checkReceipt(records, { receipt });

    expect(verdicts(checks)).toEqual({
      ...ALL_BROKEN,
      "receipt-schema": true,
      "receipt-hash": true,
    });
    expect(detailOf(checks, "anchor")).toBe(
      "No transaction was given and no advance is on record.",
    );
    expect(detailOf(checks, "escrow-address")).toBe(`Case ${id} has no funds locked.`);
  });

  it("only holds a receipt of an unknown case to the hash its holder was given", async () => {
    const { receipt } = await advancedCase();
    const elsewhere = world().records;

    const alone = await checkReceipt(elsewhere, { receipt });
    const withHash = await checkReceipt(elsewhere, { receipt, expectedHash: receiptHash(receipt) });

    expect(verdicts(alone)).toEqual({ ...ALL_BROKEN, "receipt-schema": true });
    expect(detailOf(alone, "receipt-hash")).toContain("so nothing confirms it.");
    expect(verdicts(withHash)).toEqual({
      ...ALL_BROKEN,
      "receipt-schema": true,
      "receipt-hash": true,
    });
    expect(detailOf(withHash, "escrow-funded")).toBe(
      `Case ${receipt.caseId} is not on record here.`,
    );
  });

  it("tells the receipt a human replaced from the one the funds were locked on", async () => {
    const { workflow, records } = world();
    const pending = await workflow.submit(demoCase("large").invoice, DOCUMENT_TEXT);
    await workflow.approve(pending.id, "the approver");
    const advanced = await workflow.advance(pending.id);

    const replaced = await checkReceipt(records, { receipt: pending.receipt });
    const inForce = await checkReceipt(records, { receipt: advanced.receipt });

    expect(verdicts(replaced)).toMatchObject({
      "receipt-hash": true,
      anchor: false,
      "escrow-address": false,
      "escrow-funded": false,
    });
    expect(verdicts(inForce)).toEqual(ALL_KEPT);
  });
});

describe("checkReceipt and what the ledger shows", () => {
  it("accepts a lock that holds more than the advance, as the fee margin on Kaspa", async () => {
    const { records, receipt, advanced } = await advancedCase();
    const escrow = advanced.escrow;
    const withMargin = recordsWith(records, {
      readPayments: async (txid) =>
        txid === escrow?.lockTxid
          ? [{ to: escrow.address, sompi: escrow.amount + FEE_MARGIN }]
          : records.ledger.readPayments(txid),
    });

    expect(verdicts(await checkReceipt(withMargin, { receipt }))).toEqual(ALL_KEPT);
  });

  it.each([
    ["a lock one sompi short of the advance", "escrow-funded", -1n],
    ["an advance one sompi above the receipt", "advance-paid", 1n],
  ])("refuses %s", async (_label, broken, difference) => {
    const { records, receipt } = await advancedCase();
    const off = recordsWith(records, {
      readPayments: async (txid) =>
        ((await records.ledger.readPayments(txid)) ?? []).map(({ to, sompi }) => ({
          to,
          sompi: sompi + difference,
        })),
    });

    expect(verdicts(await checkReceipt(off, { receipt }))[broken]).toBe(false);
  });

  it("breaks both payment checks while the ledger does not show the transactions", async () => {
    const { records, receipt, advanced } = await advancedCase();
    const blind = recordsWith(records, { readPayments: async () => null });

    const checks = await checkReceipt(blind, { receipt });

    expect(verdicts(checks)).toEqual({
      ...ALL_KEPT,
      "escrow-funded": false,
      "advance-paid": false,
    });
    expect(detailOf(checks, "advance-paid")).toBe(
      `The mock ledger does not show transaction ${advanced.txids.advance}.`,
    );
  });

  it("breaks the escrow checks when the ledger derives no address from the receipt", async () => {
    const { records, receipt } = await advancedCase();
    const refusing = recordsWith(records, {
      mode: "kaspa",
      escrowAddress: () => {
        throw new Error("Testnet only: expected a valid kaspatest address.");
      },
    });

    const checks = await checkReceipt(refusing, { receipt });

    expect(verdicts(checks)).toMatchObject({ "escrow-address": false, "escrow-funded": false });
    expect(detailOf(checks, "escrow-address")).toBe(
      "This receipt gives no escrow on the kaspa ledger.",
    );
  });

  it("says so when funds are locked but the advance was never paid", async () => {
    const { records, receipt, advanced } = await advancedCase();
    const locked: DecidedCase = { ...advanced, status: "APPROVED", txids: {} };

    const checks = await checkReceipt({ ...records, findCase: () => locked }, { receipt });

    expect(verdicts(checks)).toEqual({ ...ALL_KEPT, anchor: false, "advance-paid": false });
    expect(detailOf(checks, "advance-paid")).toBe(
      "No such transaction is on record for this case.",
    );
  });

  it("lets a ledger that cannot be read fail the verification, not pass for a broken check", async () => {
    const { records, receipt } = await advancedCase();
    const down = recordsWith(records, {
      readAnchor: async () => {
        throw new Error("Indexer unreachable.");
      },
    });

    await expect(checkReceipt(down, { receipt })).rejects.toThrow("Indexer unreachable.");
  });
});
