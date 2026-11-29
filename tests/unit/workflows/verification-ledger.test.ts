// checkReceipt held to a ledger that shows something else than the record: each test changes one
// thing the ledger answers and reads which checks break.
import { describe, expect, it } from "vitest";

import { Escrow } from "@/domain/entities";
import { MOCK_FINANCIER_ADDRESS } from "@/financing-ledger/mock/mock-ledger";
import type { DecidedCase } from "@/workflows/decision";
import { checkReceipt } from "@/workflows/verification";

import {
  advancedCase,
  ALL_KEPT,
  detailOf,
  recordsWith,
  verdicts,
} from "../../fixtures/verification";
import { DECIDED_AT } from "../../fixtures/workflow";

/** What the Kaspa ledger locks on top of an advance, for the fee of the spend. */
const FEE_MARGIN = 300_000n;

/** The paid case as a ledger with a script at the escrow address records it. */
async function covenantCase() {
  const { records, receipt, advanced } = await advancedCase();
  const escrow = Escrow.parse({ ...advanced.escrow, mode: "covenant" });
  const onRecord: DecidedCase = { ...advanced, escrow };
  return { records: { ...records, findCase: async () => onRecord }, receipt, escrow };
}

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

    const checks = await checkReceipt({ ...records, findCase: async () => locked }, { receipt });

    expect(verdicts(checks)).toEqual({
      ...ALL_KEPT,
      anchor: false,
      "anchor-date": false,
      "advance-paid": false,
    });
    expect(detailOf(checks, "advance-paid")).toBe(
      "No such transaction is on record for this case.",
    );
  });

  it("refuses an anchor the ledger dates before the receipt was issued", async () => {
    const { records, receipt } = await advancedCase();
    const early = recordsWith(records, {
      readAnchor: async (txid) => {
        const anchor = await records.ledger.readAnchor(txid);
        return anchor && { ...anchor, anchoredAt: "2026-11-28T09:59:59.000Z" };
      },
    });

    const kept = await checkReceipt(records, { receipt });
    const broken = await checkReceipt(early, { receipt });

    expect(detailOf(kept, "anchor-date")).toBe(
      `Anchored ${DECIDED_AT}, not before the receipt was issued (${receipt.timestamp}).`,
    );
    expect(verdicts(broken)).toEqual({ ...ALL_KEPT, "anchor-date": false });
    expect(detailOf(broken, "anchor-date")).toContain("2026-11-28T09:59:59.000Z, before the");
  });

  it("keeps the anchor of a covenant escrow whose funds came from the escrow of the receipt", async () => {
    const { records, receipt, escrow } = await covenantCase();
    const fromEscrow = recordsWith(records, {
      readAnchor: async (txid) => {
        const anchor = await records.ledger.readAnchor(txid);
        return anchor && { ...anchor, issuerAddress: escrow.address };
      },
    });

    const checks = await checkReceipt(fromEscrow, { receipt });

    expect(verdicts(checks)).toEqual(ALL_KEPT);
    expect(detailOf(checks, "anchor")).toContain(
      `the hash of this receipt. Its funds came from ${escrow.address}, the escrow this receipt gives.`,
    );
  });

  it("refuses, for a covenant escrow, an anchor anyone could write from another address", async () => {
    const { records, receipt } = await covenantCase();

    const checks = await checkReceipt(records, { receipt });

    expect(verdicts(checks)).toEqual({ ...ALL_KEPT, anchor: false, "anchor-date": false });
    expect(detailOf(checks, "anchor")).toContain(
      `the hash of this receipt. Its funds came from ${MOCK_FINANCIER_ADDRESS}, not the escrow this receipt gives.`,
    );
    expect(detailOf(checks, "anchor-date")).toContain("does not anchor this receipt");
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
