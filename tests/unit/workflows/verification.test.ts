import { describe, expect, it } from "vitest";

import { type CurrentReceipt, DecisionReceipt } from "@/domain/entities";
import { receiptHash } from "@/financing-ledger/receipt";
import { checkReceipt } from "@/workflows/verification";

import { receiptV1Json } from "../../fixtures/batipro";
import { demoCase } from "../../fixtures/composition";
import {
  advancedCase,
  ALL_BROKEN,
  ALL_KEPT,
  CHECK_NAMES,
  detailOf,
  verdicts,
  world,
} from "../../fixtures/verification";
import { DOCUMENT_TEXT } from "../../fixtures/workflow";

const UNKNOWN_TXID = "00".repeat(32);

function withReason(receipt: CurrentReceipt, reason: string): CurrentReceipt {
  return { ...receipt, output: { ...receipt.output, governanceReasons: [reason] } };
}

describe("checkReceipt on the receipt of an advanced case", () => {
  it("keeps every check, in a fixed order, from the receipt alone", async () => {
    const { records, receipt } = await advancedCase();

    const checks = await checkReceipt(records, { receipt });

    expect(checks.map(({ name }) => name)).toEqual(CHECK_NAMES);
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
    const [reason = ""] = receipt.output.governanceReasons;

    const checks = await checkReceipt(records, { receipt: withReason(receipt, `${reason}!`) });

    expect(verdicts(checks)).toEqual({
      ...ALL_BROKEN,
      "receipt-schema": true,
      // Its place in the chain was not touched either: that link still reads as sound.
      "chain-link": true,
      // The supplier and the amount were not touched: that payment did happen.
      "advance-paid": true,
    });
    expect(detailOf(checks, "anchor-date")).toContain("does not anchor this receipt");
    expect(detailOf(checks, "receipt-hash")).toContain("it is not the hash of receipt 1 on record");
    expect(detailOf(checks, "anchor")).toContain("not the hash of this receipt");
  });

  it("breaks the payment too when the amount changes by one sompi", async () => {
    const { records, receipt } = await advancedCase();
    const richer = { ...receipt, output: { ...receipt.output, advanceSompi: "900000001" } };

    const checks = await checkReceipt(records, { receipt: richer });

    expect(verdicts(checks)).toEqual({ ...ALL_BROKEN, "receipt-schema": true, "chain-link": true });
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

    expect(verdicts(await checkReceipt(records, claim))).toMatchObject({
      "receipt-hash": false,
      "chain-link": false,
    });
  });

  it.each([
    [
      "a hash that is not hex",
      (receipt: CurrentReceipt) => ({ ...receipt, inputHash: "g".repeat(64) }),
    ],
    ["an added field", (receipt: CurrentReceipt) => ({ ...receipt, note: "approved by phone" })],
    [
      "an amount as a number",
      (receipt: CurrentReceipt) => ({
        ...receipt,
        output: { ...receipt.output, advanceSompi: 900000000 },
      }),
    ],
    ["no receipt at all", () => null],
  ])("fails every check on %s: it is not a receipt", async (_label, damage) => {
    const { records, receipt } = await advancedCase();

    const checks = await checkReceipt(records, { receipt: damage(receipt) });

    expect(checks.map(({ name }) => name)).toEqual(CHECK_NAMES);
    expect(verdicts(checks)).toEqual(ALL_BROKEN);
    expect(new Set(checks.map(({ detail }) => detail))).toEqual(
      new Set(["This is not a valid decision receipt (nrna/1 or nrna/2)."]),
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

  it("breaks the anchor checks alone on a transaction that anchors nothing", async () => {
    const { records, receipt, advanced } = await advancedCase();

    const lock = await checkReceipt(records, { receipt, txid: advanced.escrow?.lockTxid });
    const unknown = await checkReceipt(records, { receipt, txid: UNKNOWN_TXID });

    expect(verdicts(lock)).toEqual({ ...ALL_KEPT, anchor: false, "anchor-date": false });
    expect(detailOf(unknown, "anchor")).toBe(
      `Transaction ${UNKNOWN_TXID} anchors no receipt on the mock ledger.`,
    );
  });
});

describe("checkReceipt on a receipt no funds stand behind", () => {
  it("confirms the hash of a decided case, and says no funds are locked yet", async () => {
    const { workflow, records } = await world();
    const { receipt, id } = await workflow.submit(demoCase("nominal").invoice, DOCUMENT_TEXT);

    const checks = await checkReceipt(records, { receipt });

    expect(verdicts(checks)).toEqual({
      ...ALL_BROKEN,
      "receipt-schema": true,
      "receipt-hash": true,
      "chain-link": true,
    });
    expect(detailOf(checks, "anchor")).toBe(
      "No transaction was given and no advance is on record.",
    );
    expect(detailOf(checks, "escrow-address")).toBe(`Case ${id} has no funds locked.`);
  });

  it("only holds a receipt of an unknown case to the hash its holder was given", async () => {
    const { receipt } = await advancedCase();
    const elsewhere = (await world()).records;

    const alone = await checkReceipt(elsewhere, { receipt });
    const withHash = await checkReceipt(elsewhere, { receipt, expectedHash: receiptHash(receipt) });

    // A first receipt opens a chain whatever the record holds: that link needs no case.
    expect(verdicts(alone)).toEqual({ ...ALL_BROKEN, "receipt-schema": true, "chain-link": true });
    expect(detailOf(alone, "receipt-hash")).toContain("so nothing confirms it.");
    expect(verdicts(withHash)).toEqual({
      ...ALL_BROKEN,
      "receipt-schema": true,
      "receipt-hash": true,
      "chain-link": true,
    });
    expect(detailOf(withHash, "escrow-funded")).toBe(
      `Case ${receipt.caseId} is not on record here.`,
    );
  });

  it("still reads an nrna/1 receipt, issued before the reasons were split", async () => {
    const issued = DecisionReceipt.parse(receiptV1Json);

    const checks = await checkReceipt((await world()).records, {
      receipt: receiptV1Json,
      expectedHash: receiptHash(issued),
    });

    expect(verdicts(checks)).toMatchObject({ "receipt-schema": true, "receipt-hash": true });
    expect(detailOf(checks, "receipt-schema")).toBe("A valid nrna/1 decision receipt.");
  });

  it("tells the receipt a human replaced from the one the funds were locked on", async () => {
    const { workflow, records } = await world();
    const pending = await workflow.submit(demoCase("large").invoice, DOCUMENT_TEXT);
    await workflow.approve(pending.id, "the approver");
    const advanced = await workflow.advance(pending.id);

    const replaced = await checkReceipt(records, { receipt: pending.receipt });
    const inForce = await checkReceipt(records, { receipt: advanced.receipt });

    expect(verdicts(replaced)).toMatchObject({
      "receipt-hash": true,
      "chain-link": true,
      anchor: false,
      "escrow-address": false,
      "escrow-funded": false,
    });
    expect(verdicts(inForce)).toEqual(ALL_KEPT);
    expect(detailOf(inForce, "chain-link")).toBe(
      "seq 2 follows receipt 1 on record for its case: prevReceiptHash is its hash.",
    );
  });
});
