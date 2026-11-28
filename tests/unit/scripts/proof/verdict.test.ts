import { describe, expect, it } from "vitest";

import { proofFailures, repaymentFailures } from "../../../../scripts/proof/verdict.mjs";

const FINANCIER = "kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn";
const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const LOCK_TXID = "10".repeat(32);
const REDIRECTED_TXID = "a1".repeat(32);
const SHORT_TXID = "a2".repeat(32);
const ADVANCE_TXID = "a3".repeat(32);
const PAYLOAD = `41494131${"ab".repeat(32)}`;
const TWO_KAS = 200_000_000n;

/** The node's answers, word for word, as testnet-10 gave them on 2026-11-28. */
const rejection = (txid: string, reason: string) =>
  `RPC Server (remote error) -> Rejected transaction ${txid}: ${reason}`;
const VERIFY_FAILED = "failed to verify the signature script: script ran, but verification failed";
const EVAL_FALSE =
  "failed to verify the signature script: false stack entry at end of script execution";

const expected = {
  lockTxid: LOCK_TXID,
  supplierAddress: SUPPLIER,
  advanceSompi: TWO_KAS,
  payload: PAYLOAD,
};

const redirected = {
  label: "wrong destination",
  toAddress: FINANCIER,
  amountSompi: TWO_KAS,
  compliant: false,
  txid: REDIRECTED_TXID,
  accepted: false,
  error: rejection(REDIRECTED_TXID, VERIFY_FAILED),
};
const short = {
  label: "wrong amount",
  toAddress: SUPPLIER,
  amountSompi: TWO_KAS - 1n,
  compliant: false,
  txid: SHORT_TXID,
  accepted: false,
  error: rejection(SHORT_TXID, EVAL_FALSE),
};
const advance = {
  label: "compliant advance",
  toAddress: SUPPLIER,
  amountSompi: TWO_KAS,
  compliant: true,
  txid: ADVANCE_TXID,
  accepted: true,
};

const indexed = {
  payload: PAYLOAD,
  accepting_block_hash: "b1".repeat(32),
  inputs: [{ previous_outpoint_hash: LOCK_TXID }],
  outputs: [{ amount: 200_000_000, script_public_key_address: SUPPLIER }],
};

describe("proofFailures", () => {
  it("is a go when both deviations are refused on the script and the advance is read back", () => {
    expect(proofFailures(expected, [redirected, short, advance], indexed)).toEqual([]);
  });

  it("is a no-go when the node accepts a spend to another address", () => {
    const accepted = { ...redirected, accepted: true, error: undefined };

    expect(proofFailures(expected, [accepted, short, advance], indexed)).toEqual([
      `the node accepted the wrong destination (${REDIRECTED_TXID})`,
    ]);
  });

  it("is a no-go when the node accepts a spend of another amount", () => {
    const accepted = { ...short, accepted: true, error: undefined };

    expect(proofFailures(expected, [redirected, accepted, advance], indexed)).toEqual([
      `the node accepted the wrong amount (${SHORT_TXID})`,
    ]);
  });

  it("is a no-go when the node refuses the compliant advance, and says why", () => {
    const error = rejection(ADVANCE_TXID, VERIFY_FAILED);
    const refused = { ...advance, accepted: false, error };

    expect(proofFailures(expected, [redirected, short, refused], null)).toEqual([
      `the node refused the compliant advance: ${error}`,
      "the compliant spend could not be read back as accepted",
    ]);
  });

  it.each([
    ["a dropped connection", "WebSocket disconnected"],
    ["an orphan", rejection(REDIRECTED_TXID, `transaction ${REDIRECTED_TXID} is an orphan`)],
    ["a low fee", rejection(REDIRECTED_TXID, "transaction is not standard: fee is too low")],
    ["an answer about another transaction", rejection(SHORT_TXID, VERIFY_FAILED)],
    ["no answer at all", undefined],
  ])("does not count %s as the covenant refusing a spend", (_case, error) => {
    const failures = proofFailures(expected, [{ ...redirected, error }, short, advance], indexed);

    expect(failures).toEqual([`the wrong destination failed, but not on the script: ${error}`]);
  });

  it.each([
    ["payload", { payload: null }, "its payload is not the anchor of the commitment"],
    ["payload", { payload: `41494131${"cd".repeat(32)}` }, "its payload is not the anchor"],
    ["input", { inputs: [{ previous_outpoint_hash: ADVANCE_TXID }] }, "does not spend the lock"],
    ["input", { inputs: [] }, "does not spend the lock"],
    [
      "destination",
      { outputs: [{ amount: 200_000_000, script_public_key_address: FINANCIER }] },
      "does not pay the supplier",
    ],
    [
      "amount",
      { outputs: [{ amount: 199_999_999, script_public_key_address: SUPPLIER }] },
      "does not pay the advance",
    ],
    [
      "output count",
      { outputs: [...indexed.outputs, { amount: 1, script_public_key_address: FINANCIER }] },
      "does not have exactly one output",
    ],
  ])("is a no-go when the %s read back from the indexer differs", (_field, patch, failure) => {
    const failures = proofFailures(expected, [redirected, short, advance], {
      ...indexed,
      ...patch,
    });

    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain(failure);
  });

  it("lists every broken check at once, not only the first", () => {
    const failures = proofFailures(expected, [redirected, short, advance], {
      ...indexed,
      outputs: [],
    });

    expect(failures).toEqual([
      "read back: it does not have exactly one output",
      "read back: it does not pay the supplier",
      "read back: it does not pay the advance",
    ]);
  });
});

const SPLIT_TXID = "a4".repeat(32);
const SHARE = 820_000_000n;
const BALANCE = 179_000_000n;
const owed = {
  lockTxid: LOCK_TXID,
  financierAddress: FINANCIER,
  financierSompi: SHARE,
  supplierAddress: SUPPLIER,
  balanceSompi: BALANCE,
};
const outputs = (financier: bigint, supplier: bigint) => [
  { address: FINANCIER, amount: financier },
  { address: SUPPLIER, amount: supplier },
];
const shifted = {
  label: "financier short by one sompi",
  outputs: outputs(SHARE - 1n, BALANCE + 1n),
  compliant: false,
  txid: SHORT_TXID,
  accepted: false,
  error: rejection(SHORT_TXID, VERIFY_FAILED),
};
const split = {
  label: "compliant split",
  outputs: outputs(SHARE, BALANCE),
  compliant: true,
  txid: SPLIT_TXID,
  accepted: true,
};
const PAID_FINANCIER = { amount: 820_000_000, script_public_key_address: FINANCIER };
const PAID_SUPPLIER = { amount: 179_000_000, script_public_key_address: SUPPLIER };
const indexedSplit = {
  payload: null,
  inputs: [{ previous_outpoint_hash: LOCK_TXID }],
  outputs: [PAID_FINANCIER, PAID_SUPPLIER],
};

describe("repaymentFailures", () => {
  it("is a go when the deviation is refused on the script and the split is read back", () => {
    expect(repaymentFailures(owed, [shifted, split], indexedSplit)).toEqual([]);
  });

  it("is a no-go when the node accepts a split that is one sompi off", () => {
    const accepted = { ...shifted, accepted: true, error: undefined };

    expect(repaymentFailures(owed, [accepted, split], indexedSplit)).toEqual([
      `the node accepted the financier short by one sompi (${SHORT_TXID})`,
    ]);
  });

  it("is a no-go when the compliant split never reads back as accepted", () => {
    expect(repaymentFailures(owed, [shifted, split], null)).toEqual([
      "the compliant spend could not be read back as accepted",
    ]);
  });

  it.each([
    ["the two outputs swapped", [PAID_SUPPLIER, PAID_FINANCIER], ["output 0", "output 1"]],
    ["a third output", [PAID_FINANCIER, PAID_SUPPLIER, PAID_SUPPLIER], ["exactly two"]],
    [
      "the balance one sompi short",
      [PAID_FINANCIER, { ...PAID_SUPPLIER, amount: 178_999_999 }],
      ["output 1"],
    ],
  ])("is a no-go when the indexer shows %s", (_case, read, failures) => {
    const found = repaymentFailures(owed, [shifted, split], { ...indexedSplit, outputs: read });

    expect(found).toHaveLength(failures.length);
    failures.forEach((failure, index) => expect(found[index]).toContain(failure));
  });

  it("is a no-go when the split does not spend the lock", () => {
    const elsewhere = { ...indexedSplit, inputs: [{ previous_outpoint_hash: SPLIT_TXID }] };

    expect(repaymentFailures(owed, [shifted, split], elsewhere)).toEqual([
      "read back: it does not spend the lock",
    ]);
  });
});
