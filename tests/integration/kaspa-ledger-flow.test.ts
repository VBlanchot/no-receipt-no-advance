// One case from lock to repayment on the Kaspa ledger, then verified the way /verify will: from
// the receipt alone. The real SDK builds and signs everything; the node and the indexer are fakes.
import { describe, expect, it } from "vitest";

import type { DecisionReceipt } from "@/domain/entities";
import { receiptCovenant } from "@/financing-ledger/escrow/receipt-covenant";
import { KaspaLedger } from "@/financing-ledger/kaspa/kaspa-ledger";
import { receiptHash } from "@/financing-ledger/receipt";
import type { Anchor } from "@/financing-ledger/types";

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

const WALLET = 2_000_000_000_000n;
const ADVANCE = 900_000_000_000n;
const BALANCE = 80_000_000_000n;

const receipt = receiptWith();
const tampered = receiptWith({ score: 99 });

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
});
