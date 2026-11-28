import { describe, expect, it } from "vitest";

import { advanceFailures, expiryFailures } from "../../../../scripts/flow/verdict.mjs";

const FINANCIER = "kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn";
const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const ESCROW = "kaspatest:pzulpnvx3qluuv7d53yh2pzz2q8cj44zapwr9fhhs8yepam3p84425sghszt3";
const ELSEWHERE = "kaspatest:pqkz8zgere662kl04rp5vmgcgsjvsv5ka4wx847w2gpe9aqc2f267jj9v9k9k";
const LOCK_TXID = "10".repeat(32);
const REDIRECTED_TXID = "a1".repeat(32);
const ADVANCE_TXID = "a3".repeat(32);
const REFUND_TXID = "a5".repeat(32);
const RECEIPT_HASH = "ab".repeat(32);
const PAYLOAD = `41494131${RECEIPT_HASH}`;
const ADVANCE = 900_000_000n;
const SCRIPT_REFUSAL = `RPC Server (remote error) -> Rejected transaction ${REDIRECTED_TXID}: failed to verify the signature script: script ran, but verification failed`;
const EARLY_REFUSAL = `RPC Server (remote error) -> Rejected transaction ${REFUND_TXID}: transaction is not finalized`;

const escrow = { address: ESCROW, lockTxid: LOCK_TXID, supplierAddress: SUPPLIER, amount: ADVANCE };

const tampered = {
  accepted: false,
  code: "RECEIPT_MISMATCH",
  error: `The receipt does not rebuild the escrow address ${ESCROW}.`,
};
const redirected = {
  label: "wrong destination",
  toAddress: FINANCIER,
  amountSompi: ADVANCE,
  compliant: false,
  txid: REDIRECTED_TXID,
  accepted: false,
  error: SCRIPT_REFUSAL,
};
const paid = {
  label: "compliant advance",
  toAddress: SUPPLIER,
  amountSompi: ADVANCE,
  compliant: true,
  txid: ADVANCE_TXID,
  accepted: true,
};
const run = {
  escrow,
  receiptHash: RECEIPT_HASH,
  payload: PAYLOAD,
  tampered,
  attempts: [redirected, paid],
};

const indexed = {
  payload: PAYLOAD,
  inputs: [{ previous_outpoint_hash: LOCK_TXID }],
  outputs: [{ amount: 900_000_000, script_public_key_address: SUPPLIER }],
};
const anchor = { receiptHash: RECEIPT_HASH, issuerAddress: ESCROW };
const lock = {
  accepted: true,
  payload: null,
  inputs: [{ address: FINANCIER, amountSompi: 5_000_000_000n }],
  outputs: [
    { address: ESCROW, amountSompi: 900_300_000n },
    { address: FINANCIER, amountSompi: 4_099_000_000n },
  ],
};
const read = { indexed, anchor, lock, rebuilt: { receiptHash: RECEIPT_HASH, address: ESCROW } };

describe("advanceFailures", () => {
  it("has nothing to say when both refusals, the advance and the receipt-alone checks hold", () => {
    expect(advanceFailures(run, read)).toEqual([]);
  });

  it("fails when the ledger released the advance on a forged receipt", () => {
    const released = { accepted: true, txid: ADVANCE_TXID };

    expect(advanceFailures({ ...run, tampered: released }, read)).toEqual([
      `the ledger released the advance on a forged receipt (${ADVANCE_TXID})`,
    ]);
  });

  it("does not count a forged receipt that failed for another reason than the receipt", () => {
    const unfunded = { accepted: false, code: "ESCROW_UNFUNDED", error: "The node shows no coin." };

    expect(advanceFailures({ ...run, tampered: unfunded }, read)).toEqual([
      "the forged receipt failed, but not as a receipt mismatch: The node shows no coin.",
    ]);
  });

  it("fails when the node accepted the redirected spend", () => {
    const accepted = { ...redirected, accepted: true, error: undefined };

    expect(advanceFailures({ ...run, attempts: [accepted, paid] }, read)).toEqual([
      `the node accepted the wrong destination (${REDIRECTED_TXID})`,
    ]);
  });

  it("does not count a redirected spend that failed without the script speaking", () => {
    const dropped = { ...redirected, error: "WebSocket is not connected" };

    expect(advanceFailures({ ...run, attempts: [dropped, paid] }, read)).toEqual([
      "the wrong destination failed, but not on the script: WebSocket is not connected",
    ]);
  });

  it("fails when the advance read back does not carry the hash of the receipt", () => {
    const other = { ...indexed, payload: `41494131${"cd".repeat(32)}` };

    expect(advanceFailures(run, { ...read, indexed: other })).toEqual([
      "read back: its payload is not the anchor of the commitment",
    ]);
  });

  it("fails when the advance was never read back as accepted", () => {
    expect(advanceFailures(run, { ...read, indexed: null })).toEqual([
      "the compliant spend could not be read back as accepted",
    ]);
  });

  it.each([
    [
      "the published file is another receipt",
      { rebuilt: { receiptHash: "cd".repeat(32), address: ESCROW } },
      [
        "receipt alone: its file does not hash to the receipt of the run",
        "receipt alone: the anchor does not carry its hash",
      ],
    ],
    [
      "the receipt rebuilds another address",
      { rebuilt: { receiptHash: RECEIPT_HASH, address: ELSEWHERE } },
      [
        "receipt alone: the address rebuilt from it is not the escrow",
        "receipt alone: the advance did not leave the address rebuilt from it",
        "receipt alone: the lock did not fund the address rebuilt from it",
      ],
    ],
    [
      "the advance spent other funds",
      { anchor: { receiptHash: RECEIPT_HASH, issuerAddress: FINANCIER } },
      ["receipt alone: the advance did not leave the address rebuilt from it"],
    ],
    [
      "the ledger reads no anchor in the advance",
      { anchor: null },
      [
        "receipt alone: the anchor does not carry its hash",
        "receipt alone: the advance did not leave the address rebuilt from it",
      ],
    ],
    [
      "the indexer does not know the lock",
      { lock: null },
      ["receipt alone: the lock did not fund the address rebuilt from it"],
    ],
  ])("fails when %s", (_, change, failures) => {
    expect(advanceFailures(run, { ...read, ...change })).toEqual(failures);
  });
});

const early = { daaScore: 635_340_000n, accepted: false, code: "REJECTED", error: EARLY_REFUSAL };
const late = { daaScore: 635_341_900n, accepted: true, txid: REFUND_TXID };
const expiry = { escrow, early, late };
const refund = {
  accepted: true,
  payload: null,
  inputs: [{ address: ESCROW, amountSompi: 900_300_000n }],
  outputs: [{ address: FINANCIER, amountSompi: ADVANCE }],
};

describe("expiryFailures", () => {
  it("has nothing to say when the node refused the refund early and accepted it after", () => {
    expect(expiryFailures(expiry, refund, FINANCIER)).toEqual([]);
    expect(expiryFailures(expiry, { ...refund, payload: "" }, FINANCIER)).toEqual([]);
  });

  it("fails when the node accepted a refund before the deadline", () => {
    const taken = { daaScore: early.daaScore, accepted: true, txid: REFUND_TXID };

    expect(expiryFailures({ ...expiry, early: taken }, refund, FINANCIER)).toEqual([
      `the node accepted a refund before the deadline (${REFUND_TXID})`,
    ]);
  });

  it("does not count an early refund that the node never judged", () => {
    const unfunded = { ...early, code: "ESCROW_UNFUNDED", error: "The node shows no coin." };

    expect(expiryFailures({ ...expiry, early: unfunded }, refund, FINANCIER)).toEqual([
      "the early refund failed, but not on the node's refusal: The node shows no coin.",
    ]);
  });

  it("fails when the refund is still refused after the deadline, and has nothing to read back", () => {
    const refused = { ...early, daaScore: late.daaScore };

    expect(expiryFailures({ ...expiry, late: refused }, null, FINANCIER)).toEqual([
      `the refund was refused after the deadline: ${EARLY_REFUSAL}`,
      "the refund could not be read back as accepted",
    ]);
  });

  it.each([
    [
      "spends other funds",
      { inputs: [{ address: ELSEWHERE, amountSompi: 900_300_000n }] },
      "it does not spend the escrow",
    ],
    [
      "pays someone else",
      { outputs: [{ address: SUPPLIER, amountSompi: ADVANCE }] },
      "it does not pay the financier",
    ],
    [
      "returns one sompi less",
      { outputs: [{ address: FINANCIER, amountSompi: ADVANCE - 1n }] },
      "it does not return the advance",
    ],
    [
      "has a second output",
      { outputs: [...refund.outputs, { address: SUPPLIER, amountSompi: 1n }] },
      "it does not have exactly one output",
    ],
    ["anchors something", { payload: PAYLOAD }, "it carries a payload"],
  ])("fails when the refund read back %s", (_, change, failure) => {
    expect(expiryFailures(expiry, { ...refund, ...change }, FINANCIER)).toEqual([
      `refund read back: ${failure}`,
    ]);
  });
});
