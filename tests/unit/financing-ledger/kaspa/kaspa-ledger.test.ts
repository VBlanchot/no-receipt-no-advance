import { describe, expect, expectTypeOf, it } from "vitest";

import { Escrow } from "@/domain/entities";
import { receiptCovenant } from "@/financing-ledger/escrow/receipt-covenant";
import { KaspaClientError } from "@/financing-ledger/kaspa/client";
import { KaspaLedger, KaspaLedgerError } from "@/financing-ledger/kaspa/kaspa-ledger";
import { receiptHash } from "@/financing-ledger/receipt";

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

const ADVANCE = 900_000_000_000n;
const FEE_MARGIN = 300_000n;
const WALLET = 2_000_000_000_000n;
const SPLIT = { financierSompi: 920_000_000_000n, supplierSompi: 80_000_000_000n };
const ADVANCE_TXID = "4fb726fb3780e878c713f49d455fa39e1b69e148e12adffe827380a6a81b32a0";
const ESCROW = "kaspatest:pqkz8zgere662kl04rp5vmgcgsjvsv5ka4wx847w2gpe9aqc2f267jj9v9k9k";

const receipt = receiptWith();
/** One character of one reason: the smallest change a forger could try. */
const tampered = receiptWith({ reasons: ["Debtor has no insolvency proceedings on record!"] });
const covenant = receiptCovenant(sdk, receipt, {
  financierAddress: FINANCIER,
  deadline: DEADLINE,
  network: NETWORK,
});

const scriptOf = (address: string) => sdk.payToAddressScript(address).script;

/** A ledger on a chain where the financier holds `walletSompi`, and an indexer that knows `known`. */
function world(walletSompi = WALLET, known: Record<string, unknown> = {}) {
  const chain = fakeChain(walletSompi);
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

/** A world where BatiPro's escrow is already funded. */
async function funded() {
  const made = world();
  return { ...made, escrow: await made.ledger.lockFunds(receipt, DEADLINE) };
}

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("Expected a refusal.");
    },
    (error: unknown) => error,
  );

describe("KaspaLedger", () => {
  it("fits the vendored SDK as it is typed, with its own keys, transactions and UTXOs", () => {
    type Sdk = typeof sdk;
    type Tx = Sdk["Transaction"]["prototype"];
    type Utxo = Sdk["UtxoEntryReference"]["prototype"];
    type Key = Sdk["PrivateKey"]["prototype"];
    type Deps = ConstructorParameters<typeof KaspaLedger<Tx, Utxo, Key>>[0];

    expectTypeOf<Sdk>().toExtend<Deps["sdk"]>();
  });

  it("says its escrows are covenants before any fund is locked", () => {
    expect(world().ledger.escrowMode).toBe("covenant");
  });

  it("says it writes to Kaspa", () => {
    expect(world().ledger.mode).toBe("kaspa");
  });
});

describe("KaspaLedger.lockFunds", () => {
  it("returns a covenant escrow at the address only this receipt gives", async () => {
    const { escrow, submitted } = await funded();

    expect(Escrow.parse(escrow)).toEqual(escrow);
    expect(escrow).toEqual({
      mode: "covenant",
      address: covenant.p2shAddress,
      lockTxid: submitted[0]?.id,
      amount: ADVANCE,
      supplierAddress: SUPPLIER,
      deadline: DEADLINE,
    });
  });

  it("pays the advance and the fee margin to the escrow, the change back to the financier", async () => {
    const { submitted } = await funded();

    expect(submitted).toHaveLength(1);
    const [toEscrow, change] = submitted[0]?.outputs ?? [];
    expect(toEscrow?.value).toBe(ADVANCE + FEE_MARGIN);
    expect(toEscrow?.scriptPublicKey.script).toBe(scriptOf(covenant.p2shAddress));
    expect(change?.scriptPublicKey.script).toBe(scriptOf(FINANCIER));
    expect(submitted[0]?.outputs).toHaveLength(2);
  });

  it("locks nothing for a receipt that records a refusal", async () => {
    const { ledger, client } = world();

    const error = await failure(ledger.lockFunds(receiptWith({ decision: "refuse" }), DEADLINE));

    expect(error).toBeInstanceOf(KaspaLedgerError);
    expect(error).toMatchObject({ code: "RECEIPT_NOT_GRANTED" });
    expect(client.submit).not.toHaveBeenCalled();
  });

  it.each([
    ["an advance of zero", receiptWith({ advanceSompi: "0" }), DEADLINE],
    ["a deadline that is not an instant", receipt, "tomorrow"],
  ])("locks nothing for %s", async (_what, asked, deadline) => {
    const { ledger, client } = world();

    await expect(ledger.lockFunds(asked, deadline)).rejects.toThrow();
    expect(client.submit).not.toHaveBeenCalled();
  });

  it("says so when the financier's wallet cannot cover the lock", async () => {
    const { ledger, client } = world(ADVANCE);

    const error = await failure(ledger.lockFunds(receipt, DEADLINE));

    expect(error).toBeInstanceOf(KaspaLedgerError);
    expect(error).toMatchObject({ code: "PAYMENT_NOT_BUILT" });
    expect(String(error)).toContain("Insufficient funds");
    expect(client.submit).not.toHaveBeenCalled();
  });

  it("lets a network failure through as the client's typed error", async () => {
    const { ledger, client } = world();
    const down = new KaspaClientError("UNAVAILABLE", "WebSocket is not connected");
    client.submit.mockRejectedValueOnce(down);

    await expect(ledger.lockFunds(receipt, DEADLINE)).rejects.toBe(down);
  });
});

describe("KaspaLedger.releaseAdvance", () => {
  it("spends the escrow into one output: the receipt amount, to the supplier", async () => {
    const { ledger, escrow, submitted } = await funded();

    const { txid } = await ledger.releaseAdvance(escrow, receipt);

    const advance = submitted[1];
    expect(txid).toBe(advance?.id);
    expect(advance?.inputs).toHaveLength(1);
    expect(advance?.inputs[0]?.previousOutpoint.transactionId).toBe(escrow.lockTxid);
    expect(advance?.outputs).toHaveLength(1);
    expect(advance?.outputs[0]?.value).toBe(ADVANCE);
    expect(advance?.outputs[0]?.scriptPublicKey.script).toBe(scriptOf(SUPPLIER));
  });

  it("anchors the receipt: the AIA1 prefix, then the 32 bytes of the receipt hash", async () => {
    const { ledger, escrow, submitted } = await funded();

    await ledger.releaseAdvance(escrow, receipt);

    expect(submitted[1]?.payload).toBe(`41494131${receiptHash(receipt)}`);
  });

  it("reveals the script of the receipt to unlock the escrow", async () => {
    const { ledger, escrow, submitted } = await funded();

    await ledger.releaseAdvance(escrow, receipt);

    expect(submitted[1]?.inputs[0]?.signatureScript?.endsWith(covenant.script)).toBe(true);
  });

  it.each([
    ["a receipt modified by one character", tampered, {}],
    ["a receipt for one sompi more", receiptWith({ advanceSompi: "900000000001" }), {}],
    ["an escrow whose deadline was edited", receipt, { deadline: "2027-01-28T00:00:00Z" }],
  ])("refuses %s before anything is read or submitted", async (_what, asked, edit) => {
    const { ledger, escrow, client } = await funded();
    client.utxosOf.mockClear();
    client.submit.mockClear();

    const error = await failure(ledger.releaseAdvance({ ...escrow, ...edit }, asked));

    expect(error).toBeInstanceOf(KaspaLedgerError);
    expect(error).toMatchObject({ code: "RECEIPT_MISMATCH" });
    expect(client.utxosOf).not.toHaveBeenCalled();
    expect(client.submit).not.toHaveBeenCalled();
  });

  it("waits for the lock to reach a block before spending it", async () => {
    const { ledger, escrow, client, web } = await funded();
    client.utxosOf.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    await expect(ledger.releaseAdvance(escrow, receipt)).resolves.toMatchObject({
      txid: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(web.naps).toEqual([1000, 1000]);
  });

  it("gives up on an escrow the node never shows funded, and submits nothing", async () => {
    const { ledger, escrow, client, web } = await funded();
    client.submit.mockClear();

    const error = await failure(
      ledger.releaseAdvance({ ...escrow, lockTxid: "ee".repeat(32) }, receipt),
    );

    expect(error).toBeInstanceOf(KaspaLedgerError);
    expect(error).toMatchObject({ code: "ESCROW_UNFUNDED" });
    expect(web.naps).toHaveLength(9);
    expect(client.submit).not.toHaveBeenCalled();
  });

  it("does not release the same coin twice", async () => {
    const { ledger, escrow } = await funded();
    await ledger.releaseAdvance(escrow, receipt);

    const error = await failure(ledger.releaseAdvance(escrow, receipt));

    expect(error).toMatchObject({ code: "ESCROW_UNFUNDED" });
  });

  it("surfaces a network failure as a typed error, and a retry releases the same coin", async () => {
    const { ledger, escrow, client } = await funded();
    const down = new KaspaClientError("UNAVAILABLE", "WebSocket is not connected");
    client.submit.mockRejectedValueOnce(down);

    await expect(ledger.releaseAdvance(escrow, receipt)).rejects.toBe(down);
    await expect(ledger.releaseAdvance(escrow, receipt)).resolves.toMatchObject({
      txid: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it("hands the node's refusal over in the node's words", async () => {
    const { ledger, escrow, client } = await funded();
    const refusal = new KaspaClientError("REJECTED", "Rejected transaction: script ran, but ...");
    client.submit.mockRejectedValueOnce(refusal);

    await expect(ledger.releaseAdvance(escrow, receipt)).rejects.toBe(refusal);
  });
});

describe("KaspaLedger.repay", () => {
  it("remits the supplier's balance from the financier's wallet, with no anchor payload", async () => {
    const { ledger, escrow, submitted } = await funded();

    const { txid } = await ledger.repay(escrow, SPLIT);

    const repayment = submitted[1];
    expect(txid).toBe(repayment?.id);
    const [toSupplier, change] = repayment?.outputs ?? [];
    expect(toSupplier?.value).toBe(SPLIT.supplierSompi);
    expect(toSupplier?.scriptPublicKey.script).toBe(scriptOf(SUPPLIER));
    expect(change?.scriptPublicKey.script).toBe(scriptOf(FINANCIER));
    expect(repayment?.outputs).toHaveLength(2);
    expect(repayment?.payload).toBe("");
  });

  it("refuses a split that leaves the supplier nothing: there is no payment to make", async () => {
    const { ledger, escrow, client } = await funded();
    client.submit.mockClear();

    const error = await failure(ledger.repay(escrow, { ...SPLIT, supplierSompi: 0n }));

    expect(error).toBeInstanceOf(KaspaLedgerError);
    expect(error).toMatchObject({ code: "PAYMENT_NOT_BUILT" });
    expect(client.submit).not.toHaveBeenCalled();
  });
});

describe("KaspaLedger.expire", () => {
  it("refuses instead of pretending: an escrow alone cannot reveal its script", async () => {
    const { ledger, escrow, client } = await funded();
    client.utxosOf.mockClear();
    client.submit.mockClear();

    const error = await failure(ledger.expire(escrow));

    expect(error).toBeInstanceOf(KaspaLedgerError);
    expect(error).toMatchObject({ code: "UNSUPPORTED" });
    expect(String(error)).toContain('not supported in escrow mode "covenant"');
    expect(client.utxosOf).not.toHaveBeenCalled();
    expect(client.submit).not.toHaveBeenCalled();
  });
});

/** The advance of docs/proofs.md as the indexer returns it, with a receipt hash as its payload. */
const indexedAdvance = {
  transaction_id: ADVANCE_TXID,
  is_accepted: true,
  payload: `41494131${receiptHash(receipt)}`,
  block_time: 1795865174369,
  inputs: [{ previous_outpoint_address: ESCROW, previous_outpoint_amount: 200300000 }],
  outputs: [{ amount: 200000000, script_public_key_address: SUPPLIER }],
};

const anchorIn = (body: unknown) => world(WALLET, { [ADVANCE_TXID]: body }).ledger;

describe("KaspaLedger.readAnchor", () => {
  it("reads the receipt hash, whose funds were spent and when, from the indexer", async () => {
    await expect(anchorIn(indexedAdvance).readAnchor(ADVANCE_TXID)).resolves.toEqual({
      txid: ADVANCE_TXID,
      receiptHash: receiptHash(receipt),
      issuerAddress: ESCROW,
      anchoredAt: "2026-11-28T11:26:14.369Z",
    });
  });

  it.each([
    ["carries somebody else's payload", { ...indexedAdvance, payload: "4b4f4231040100" }],
    ["carries no payload", { ...indexedAdvance, payload: null }],
    ["carries a truncated anchor", { ...indexedAdvance, payload: "41494131abcd" }],
    ["no block has accepted yet", { ...indexedAdvance, is_accepted: false }],
    ["spends nothing", { ...indexedAdvance, inputs: null }],
    [
      "spends funds the indexer cannot attribute",
      {
        ...indexedAdvance,
        inputs: [{ previous_outpoint_address: null, previous_outpoint_amount: null }],
      },
    ],
  ])("finds no anchor in a transaction that %s", async (_what, body) => {
    await expect(anchorIn(body).readAnchor(ADVANCE_TXID)).resolves.toBeNull();
  });

  it("finds no anchor in a transaction the indexer does not know", async () => {
    await expect(world().ledger.readAnchor(ADVANCE_TXID)).resolves.toBeNull();
  });

  it("surfaces an indexer that answers something else as a typed error", async () => {
    const error = await failure(anchorIn("<html>Bad gateway</html>").readAnchor(ADVANCE_TXID));

    expect(error).toBeInstanceOf(KaspaClientError);
    expect(error).toMatchObject({ code: "MALFORMED_RESPONSE" });
  });
});
