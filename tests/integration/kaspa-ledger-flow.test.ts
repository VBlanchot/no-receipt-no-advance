// Cases on the Kaspa ledger, from lock to repayment or to expiry, verified the way /verify will:
// from the receipt alone. The real SDK builds and signs everything; the node and the indexer are
// fakes.
import { describe, expect, it } from "vitest";

import { type DecisionReceipt, Invoice } from "@/domain/entities";
import { receiptCovenant } from "@/financing-ledger/escrow/receipt-covenant";
import { KaspaClientError } from "@/financing-ledger/kaspa/client";
import { KaspaLedger } from "@/financing-ledger/kaspa/kaspa-ledger";
import { receiptHash } from "@/financing-ledger/receipt";
import type { Anchor } from "@/financing-ledger/types";
import { CURRENT_POLICY } from "@/governance/policy";

import { DEADLINE } from "../fixtures/batipro";
import {
  fakeChain,
  fakeWeb,
  FINANCIER,
  financierKey,
  indexed,
  NETWORK,
  receiptWith,
  sdk,
  SUPPLIER,
} from "../fixtures/fake-kaspa";
import { buildWorkflow, clockAt, DECIDED_AT, DOCUMENT_TEXT, refusal } from "../fixtures/workflow";

const WALLET = 2_000_000_000_000n;
const ADVANCE = 900_000_000_000n;
const BALANCE = 80_000_000_000n;
/** The advance of BATIPRO_INVOICE below: 90 % of 1 000 KAS, under the human approval threshold. */
const BATIPRO_ADVANCE = 90_000_000_000n;

const receipt = receiptWith();
const tampered = receiptWith({ score: 99 });
/** The supplier the policy in force whitelists at SUPPLIER; 1 000 KAS, so a 900 KAS advance. */
const BATIPRO_INVOICE = Invoice.parse({
  number: "FA-2026-0042",
  supplierSiren: "745420653",
  debtorSiren: "552037806",
  supplierAddress: SUPPLIER,
  amount: "100000000000",
  dueDate: "2027-01-27",
});

/** What a holder of a receipt can check with no secret: the hash, and where the funds came from. */
function anchors(anchor: Anchor | null, claimed: DecisionReceipt): boolean {
  const terms = { financierAddress: FINANCIER, deadline: DEADLINE, network: NETWORK };
  return (
    anchor?.receiptHash === receiptHash(claimed) &&
    anchor.issuerAddress === receiptCovenant(sdk, claimed, terms).p2shAddress
  );
}

describe("a case on the Kaspa ledger", () => {
  it("locks on the receipt, advances through the covenant, and verifies from the receipt alone", async () => {
    const chain = fakeChain(WALLET);
    const known: Record<string, unknown> = {};
    const ledger = new KaspaLedger({
      sdk,
      client: chain.client,
      web: fakeWeb(known),
      financierKey,
      network: NETWORK,
    });

    const escrow = await ledger.lockFunds(receipt, DEADLINE);
    const advance = await ledger.releaseAdvance(escrow, receipt);
    const repayment = await ledger.repay(escrow, {
      financierSompi: 920_000_000_000n,
      supplierSompi: BALANCE,
    });

    const [lockTx, advanceTx, repaymentTx] = chain.submitted;
    if (lockTx === undefined || advanceTx === undefined || repaymentTx === undefined) {
      throw new Error("Three transactions were expected: the lock, the advance, the repayment.");
    }
    expect([lockTx.id, advanceTx.id, repaymentTx.id]).toEqual([
      escrow.lockTxid,
      advance.txid,
      repayment.txid,
    ]);
    // The supplier holds the advance and its balance; nothing is left at the escrow.
    const supplierCoins = await chain.client.utxosOf(SUPPLIER);
    expect(supplierCoins.map((coin) => coin.amount)).toEqual([ADVANCE, BALANCE]);
    await expect(chain.client.utxosOf(escrow.address)).resolves.toEqual([]);

    known[advance.txid] = indexed(advanceTx, escrow.address);
    known[repayment.txid] = indexed(repaymentTx, FINANCIER);
    const anchor = await ledger.readAnchor(advance.txid);
    expect(anchors(anchor, receipt)).toBe(true);
    expect(anchors(anchor, tampered)).toBe(false);
    // The lock is not indexed here and the repayment carries no anchor: neither proves a receipt.
    await expect(ledger.readAnchor(escrow.lockTxid)).resolves.toBeNull();
    await expect(ledger.readAnchor(repayment.txid)).resolves.toBeNull();
  });

  it("takes back funds that were locked but never advanced, once the chain is past the deadline", async () => {
    const chain = fakeChain(WALLET);
    const known: Record<string, unknown> = {};
    const ledger = new KaspaLedger({
      sdk,
      client: chain.client,
      web: fakeWeb(known),
      financierKey,
      network: NETWORK,
    });
    const clock = clockAt(DECIDED_AT);
    const { workflow } = await buildWorkflow({ ledger, policy: CURRENT_POLICY, now: clock.now });
    const { id } = await workflow.submit(BATIPRO_INVOICE, DOCUMENT_TEXT);

    // The node accepts the lock, then drops before the release: the advance is never paid.
    const accept = chain.client.submit.getMockImplementation();
    if (accept === undefined) {
      throw new Error("The fake node has no way to accept a transaction.");
    }
    const down = new KaspaClientError("UNAVAILABLE", "WebSocket is not connected");
    chain.client.submit.mockImplementationOnce(accept).mockRejectedValueOnce(down);
    await expect(workflow.advance(id)).rejects.toBe(down);
    const { escrow, receipt: decided } = await workflow.getCase(id);
    if (escrow === undefined) {
      throw new Error("The lock was expected to be recorded on the case.");
    }
    const terms = { financierAddress: FINANCIER, deadline: escrow.deadline, network: NETWORK };
    const { deadlineDaa } = receiptCovenant(sdk, decided, terms);

    // The application's clock is past the deadline, the chain is not: the node decides.
    clock.at = new Date(escrow.deadline);
    chain.node.daaScore = deadlineDaa;
    await expect(workflow.expire(id)).rejects.toMatchObject({ code: "REJECTED" });
    expect(await workflow.getCase(id)).toMatchObject({ status: "APPROVED", txids: {} });

    chain.node.daaScore = deadlineDaa + 1n;
    const expired = await workflow.expire(id);

    const refundTx = chain.submitted[1];
    if (refundTx === undefined) {
      throw new Error("Two transactions were expected: the lock, then the refund.");
    }
    expect(expired.status).toBe("EXPIRED");
    expect(expired.txids).toEqual({ expiry: refundTx.id });
    expect(refundTx.lockTime).toBe(deadlineDaa);
    // The financier holds the advance again; the escrow is empty and the supplier got nothing.
    const financierCoins = await chain.client.utxosOf(FINANCIER);
    expect(financierCoins.map((coin) => coin.amount)).toContain(BATIPRO_ADVANCE);
    await expect(chain.client.utxosOf(escrow.address)).resolves.toEqual([]);
    await expect(chain.client.utxosOf(SUPPLIER)).resolves.toEqual([]);
    await expect(workflow.advance(id)).rejects.toMatchObject(refusal("INVALID_TRANSITION"));
    // A refund anchors no receipt, even though it left the escrow of one.
    known[refundTx.id] = indexed(refundTx, escrow.address);
    await expect(ledger.readAnchor(refundTx.id)).resolves.toBeNull();
  });
});
