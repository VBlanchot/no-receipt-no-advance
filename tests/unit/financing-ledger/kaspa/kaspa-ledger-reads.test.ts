// What the Kaspa ledger lets anyone check about a receipt without moving a sompi: the escrow
// address the receipt gives, and whom a transaction paid.
import { describe, expect, it } from "vitest";

import { receiptCovenant } from "@/financing-ledger/escrow/receipt-covenant";
import { KaspaLedger } from "@/financing-ledger/kaspa/kaspa-ledger";

import { DEADLINE } from "../../../fixtures/batipro";
import {
  fakeChain,
  fakeWeb,
  FINANCIER,
  financierKey,
  NETWORK,
  receiptWith,
  sdk,
  SUPPLIER,
} from "../../../fixtures/fake-kaspa";

const WALLET = 2_000_000_000_000n;
const ADVANCE_TXID = "4fb726fb3780e878c713f49d455fa39e1b69e148e12adffe827380a6a81b32a0";

const receipt = receiptWith();
/** One character of one reason: the smallest change a forger could try. */
const tampered = receiptWith({ modelReasons: ["Debtor has no insolvency proceedings on record!"] });
const covenant = receiptCovenant(sdk, receipt, {
  financierAddress: FINANCIER,
  deadline: DEADLINE,
  network: NETWORK,
});

/** The advance of docs/proofs.md, as the indexer shows it. */
const indexedAdvance = {
  transaction_id: ADVANCE_TXID,
  is_accepted: true,
  payload: null,
  block_time: 1795865174369,
  inputs: [
    { previous_outpoint_address: covenant.p2shAddress, previous_outpoint_amount: 200300000 },
  ],
  outputs: [{ amount: 200000000, script_public_key_address: SUPPLIER }],
};

/** A ledger on a chain where the financier holds a wallet, and an indexer that knows `known`. */
function world(known: Record<string, unknown> = {}) {
  const chain = fakeChain(WALLET);
  const web = fakeWeb(known);
  const ledger = new KaspaLedger({
    sdk,
    client: chain.client,
    web,
    financierKey,
    network: NETWORK,
  });
  return { ...chain, web, ledger };
}

const indexing = (body: unknown) => world({ [ADVANCE_TXID]: body }).ledger;

describe("KaspaLedger.escrowAddress", () => {
  it("rebuilds the covenant address from the receipt alone: no node, no indexer, no fund", () => {
    const { ledger, client, web, submitted } = world();

    expect(ledger.escrowAddress(receipt, DEADLINE)).toBe(covenant.p2shAddress);
    expect(client.utxosOf).not.toHaveBeenCalled();
    expect(web.fetch).not.toHaveBeenCalled();
    expect(submitted).toEqual([]);
  });

  it("is the address lockFunds pays", async () => {
    const { ledger } = world();

    const escrow = await ledger.lockFunds(receipt, DEADLINE);

    expect(ledger.escrowAddress(receipt, DEADLINE)).toBe(escrow.address);
  });

  it.each([
    ["a receipt modified by one character", tampered, DEADLINE],
    ["another amount", receiptWith({ advanceSompi: "900000000001" }), DEADLINE],
    ["another deadline", receipt, "2027-01-28T00:00:00Z"],
  ])("gives another address for %s", (_label, other, deadline) => {
    expect(world().ledger.escrowAddress(other, deadline)).not.toBe(covenant.p2shAddress);
  });

  it("has no address for a receipt that advances nothing", () => {
    const refusal = receiptWith({ decision: "refuse", advanceSompi: "0" });

    expect(() => world().ledger.escrowAddress(refusal, DEADLINE)).toThrow(/advanceSompi/);
  });
});

describe("KaspaLedger.readPayments", () => {
  it("reads whom an accepted transaction paid from the indexer, in bigint sompi", async () => {
    await expect(indexing(indexedAdvance).readPayments(ADVANCE_TXID)).resolves.toEqual([
      { to: SUPPLIER, sompi: 200_000_000n },
    ]);
  });

  it("leaves out an output that no address stands for", async () => {
    const unnamed = { amount: 5000, script_public_key_address: null };
    const body = { ...indexedAdvance, outputs: [...indexedAdvance.outputs, unnamed] };

    await expect(indexing(body).readPayments(ADVANCE_TXID)).resolves.toEqual([
      { to: SUPPLIER, sompi: 200_000_000n },
    ]);
  });

  it("holds nobody paid while no block has accepted the transaction", async () => {
    const pending = { ...indexedAdvance, is_accepted: false };

    await expect(indexing(pending).readPayments(ADVANCE_TXID)).resolves.toBeNull();
  });

  it("knows nothing of a transaction the indexer does not know", async () => {
    await expect(world().ledger.readPayments(ADVANCE_TXID)).resolves.toBeNull();
  });

  it("surfaces an indexer that answers something else as a typed error", async () => {
    await expect(
      indexing("<html>Bad gateway</html>").readPayments(ADVANCE_TXID),
    ).rejects.toMatchObject({ name: "KaspaClientError", code: "MALFORMED_RESPONSE" });
  });
});
