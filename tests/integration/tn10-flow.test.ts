// The receipt-bound flow of scripts/run-tn10-flow.mjs, offline: the application's workflow, the
// Kaspa ledger and the real SDK build and sign everything, the node and the indexer are fakes.
// What a real node refuses for a script is proven on chain (docs/proofs.md); here the fake node
// is told to refuse it, and the flow has to record that refusal and carry on.
import { describe, expect, it } from "vitest";

import { KaspaClientError } from "@/financing-ledger/kaspa/client";
import { KaspaLedger } from "@/financing-ledger/kaspa/kaspa-ledger";
import { decodeAnchorPayload } from "@/financing-ledger/protocol";
import { receiptHash } from "@/financing-ledger/receipt";

import { readAdvance, readRefund, runAdvance, runExpiry } from "../../scripts/flow/onchain.mjs";
import { advanceFailures, expiryFailures } from "../../scripts/flow/verdict.mjs";
import {
  fakeChain,
  fakeWeb,
  FINANCIER,
  financierKey,
  indexed,
  NETWORK,
  sdk,
  SUPPLIER,
} from "../fixtures/fake-kaspa";

const WALLET = 5_000_000_000n;
const NOW = new Date("2026-11-28T12:30:00.000Z");
/** What one pause is worth on the fake chain: a little under three hours of testnet-10. */
const PAUSE_DAA = 100_000n;

type Transaction = InstanceType<typeof sdk.Transaction>;

function setUp() {
  const chain = fakeChain(WALLET);
  const known: Record<string, unknown> = {};
  const web = fakeWeb(known);
  const ledger = new KaspaLedger({
    sdk,
    client: chain.client,
    web,
    financierKey,
    network: NETWORK,
  });
  const bench = {
    sdk,
    ledger,
    client: chain.client,
    web,
    financier: { address: FINANCIER, key: financierKey },
    now: () => NOW,
    pause: async () => {
      chain.node.daaScore += PAUSE_DAA;
    },
    daaScore: async () => chain.node.daaScore,
  };
  return { chain, known, bench };
}

/** The fake node checks no script: it is told to refuse the next spend the way kaspad words it. */
function refuseNextSpend(chain: ReturnType<typeof fakeChain>) {
  const accept = chain.client.submit.getMockImplementation();
  if (accept === undefined) {
    throw new Error("The fake node has no way to accept a transaction.");
  }
  chain.client.submit
    .mockImplementationOnce(accept)
    .mockImplementationOnce(async (transaction: Transaction) => {
      throw new KaspaClientError(
        "REJECTED",
        `RPC Server (remote error) -> Rejected transaction ${transaction.id}: failed to verify the signature script: script ran, but verification failed`,
      );
    });
}

/** The indexer's record of a spend of `from`, with the outpoint the covenant verdict looks for. */
function spendOf(transaction: Transaction, from: string) {
  const record = indexed(transaction, from);
  const [input] = transaction.inputs;
  const spent = { previous_outpoint_hash: input?.previousOutpoint.transactionId };
  return { ...record, inputs: record.inputs.map((resolved) => ({ ...resolved, ...spent })) };
}

describe("the receipt-bound advance", () => {
  it("locks on a receipt the workflow built, records both refusals, pays, and verifies from the receipt alone", async () => {
    const { chain, known, bench } = setUp();
    refuseNextSpend(chain);

    const run = await runAdvance(bench);

    const [lockTx, advanceTx] = chain.submitted;
    if (lockTx === undefined || advanceTx === undefined) {
      throw new Error("Two accepted transactions were expected: the lock, then the advance.");
    }
    expect(run.receipt).toMatchObject({
      source: "seed",
      output: { decision: "grant", advanceSompi: "900000000", supplierAddress: SUPPLIER },
    });
    expect(run.escrow).toMatchObject({
      mode: "covenant",
      lockTxid: lockTx.id,
      amount: 900_000_000n,
    });
    expect(run.tampered).toMatchObject({ accepted: false, code: "RECEIPT_MISMATCH" });
    expect(run.attempts).toMatchObject([
      { label: "wrong destination", toAddress: FINANCIER, accepted: false, code: "REJECTED" },
      { label: "compliant advance", toAddress: SUPPLIER, accepted: true, txid: advanceTx.id },
    ]);
    // The forged receipt never reached the node: the lock, the redirected spend, the advance.
    expect(chain.client.submit).toHaveBeenCalledTimes(3);
    expect(decodeAnchorPayload(advanceTx.payload)).toBe(receiptHash(run.receipt));
    const supplierCoins = await chain.client.utxosOf(SUPPLIER);
    expect(supplierCoins.map((coin) => coin.amount)).toEqual([900_000_000n]);

    known[lockTx.id] = indexed(lockTx, FINANCIER);
    known[advanceTx.id] = spendOf(advanceTx, run.escrow.address);
    const read = await readAdvance(bench, run);

    expect(read.rebuilt).toEqual({ receiptHash: run.receiptHash, address: run.escrow.address });
    expect(read.anchor).toMatchObject({ receiptHash: run.receiptHash });
    expect(advanceFailures(run, read)).toEqual([]);
  });

  it("stops when the redirected spend goes through: nothing is left to advance, nothing to record", async () => {
    const { chain, bench } = setUp();

    await expect(runAdvance(bench)).rejects.toMatchObject({ code: "ESCROW_UNFUNDED" });

    const supplierCoins = await chain.client.utxosOf(SUPPLIER);
    expect(supplierCoins).toEqual([]);
  });
});

describe("the expiry of a receipt-bound escrow", () => {
  it("sets a deadline the chain has not reached, is refused before it and refunded after", async () => {
    const { chain, known, bench } = setUp();
    // The chain runs ahead of the nominal clock: "now" already converts to a score in its past.
    chain.node.daaScore = 635_340_000n;

    const run = await runExpiry(bench);

    const [lockTx, refundTx] = chain.submitted;
    if (lockTx === undefined || refundTx === undefined) {
      throw new Error("Two accepted transactions were expected: the lock, then the refund.");
    }
    expect(run.demoCase).toBe("second-lot");
    expect(run.receipt.output).toMatchObject({ decision: "grant", advanceSompi: "810000000" });
    expect(Date.parse(run.escrow.deadline)).toBeGreaterThan(NOW.getTime());
    expect(run.deadlineDaa).toBeGreaterThanOrEqual(635_340_000n + 1_800n);
    expect(run.early).toMatchObject({ daaScore: 635_340_000n, accepted: false, code: "REJECTED" });
    expect(run.late).toMatchObject({ accepted: true, txid: refundTx.id });
    expect(run.late.daaScore).toBeGreaterThan(run.deadlineDaa);
    expect(refundTx.lockTime).toBe(run.deadlineDaa);
    await expect(chain.client.utxosOf(SUPPLIER)).resolves.toEqual([]);

    known[refundTx.id] = indexed(refundTx, run.escrow.address);
    const refund = await readRefund(bench, run);

    expect(expiryFailures(run, refund, FINANCIER)).toEqual([]);
  });

  it("reads nothing back when the node never accepted a refund", async () => {
    const { bench } = setUp();
    const refused = { accepted: false, code: "REJECTED", error: "not finalized", daaScore: 1n };

    await expect(readRefund(bench, { late: refused })).resolves.toBeNull();
    expect(bench.web.fetch).not.toHaveBeenCalled();
  });
});
