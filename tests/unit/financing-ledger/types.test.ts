import { describe, expect, expectTypeOf, it } from "vitest";

import { DecisionReceipt, Escrow } from "@/domain/entities";
import type { Anchor, FinancingLedger, RepaymentSplit, TxRef } from "@/financing-ledger/types";

import { DEADLINE, ESCROW_ADDRESS, receiptJson, TXID } from "../../fixtures/batipro";

const receipt = DecisionReceipt.parse(receiptJson);
const anchor: Anchor = {
  txid: TXID,
  receiptHash: "ef".repeat(32),
  issuerAddress: ESCROW_ADDRESS,
  anchoredAt: "2026-11-28T10:00:01Z",
};

/** The smallest object that satisfies the contract: what every implementation must at least do. */
function ledgerDouble(): FinancingLedger {
  const tx: TxRef = { txid: TXID };
  return {
    mode: "mock",
    escrowMode: "payload",
    lockFunds: async (from, deadline) => ({
      mode: "payload",
      address: ESCROW_ADDRESS,
      lockTxid: TXID,
      amount: BigInt(from.output.advanceSompi),
      supplierAddress: from.output.supplierAddress,
      deadline,
    }),
    releaseAdvance: async () => tx,
    repay: async () => tx,
    expire: async () => tx,
    readAnchor: async (txid) => (txid === anchor.txid ? anchor : null),
    escrowAddress: () => ESCROW_ADDRESS,
    readPayments: async () => null,
  };
}

describe("FinancingLedger contract", () => {
  it("cannot lock funds without a decision receipt", () => {
    expectTypeOf<FinancingLedger["lockFunds"]>().parameters.toEqualTypeOf<
      [receipt: DecisionReceipt, deadline: string]
    >();
  });

  it("cannot return locked funds without the receipt they were locked on", () => {
    expectTypeOf<FinancingLedger["expire"]>().parameters.toEqualTypeOf<
      [escrow: Escrow, receipt: DecisionReceipt]
    >();
  });

  it("locks the amount and the destination written in the receipt", async () => {
    const escrow = await ledgerDouble().lockFunds(receipt, DEADLINE);

    expect(Escrow.parse(escrow)).toEqual(escrow);
    expect(escrow.amount).toBe(900_000_000_000n);
    expect(escrow.supplierAddress).toBe(receipt.output.supplierAddress);
  });

  it("moves money only through an escrow, in bigint sompi", async () => {
    const ledger = ledgerDouble();
    const escrow = await ledger.lockFunds(receipt, DEADLINE);
    const split: RepaymentSplit = {
      financierSompi: 920_000_000_000n,
      supplierSompi: 80_000_000_000n,
    };

    await expect(ledger.releaseAdvance(escrow, receipt)).resolves.toEqual({ txid: TXID });
    await expect(ledger.repay(escrow, split)).resolves.toEqual({ txid: TXID });
    await expect(ledger.expire(escrow, receipt)).resolves.toEqual({ txid: TXID });
  });

  it("returns no anchor for a transaction that carries no receipt", async () => {
    const ledger = ledgerDouble();

    await expect(ledger.readAnchor(TXID)).resolves.toEqual(anchor);
    await expect(ledger.readAnchor("00".repeat(32))).resolves.toBeNull();
  });

  it("derives an escrow address from a receipt and a deadline, as it locks funds", () => {
    expectTypeOf<FinancingLedger["escrowAddress"]>().parameters.toEqualTypeOf<
      Parameters<FinancingLedger["lockFunds"]>
    >();
    expectTypeOf<FinancingLedger["escrowAddress"]>().returns.toEqualTypeOf<string>();
  });
});
