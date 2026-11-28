import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

import { buildAdvanceCovenant } from "@/financing-ledger/escrow/covenant-script";
import { buildAdvanceSpend, buildRefundSpend } from "@/financing-ledger/escrow/covenant-spend";
import { encodeAnchorPayload } from "@/financing-ledger/protocol";

// The real vendored SDK, offline: only it signs the way a Kaspa node verifies.
const sdk: typeof import("../../../../vendor/kaspa-wasm/kaspa.js") = createRequire(import.meta.url)(
  "../../../../vendor/kaspa-wasm/kaspa.js",
);

/** A key that guards nothing: it only has to sign the same way on every run. */
const financierKey = new sdk.PrivateKey("01".repeat(32));
const FINANCIER = financierKey.toAddress("testnet-10").toString();
const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const SUPPLIER_SCRIPT = "20523d3880eef94e7869186b1f3de9f2b1719814f265de13eec6b547cae95da2a0ac";
const COMMITMENT = "ab".repeat(32);
const TWO_KAS = 200_000_000n;
const FEE_MARGIN = 300_000n;
const DEADLINE_DAA = 635_300_000n;
const MAX_SEQUENCE = 2n ** 64n - 1n;

const terms = {
  supplierAddress: SUPPLIER,
  advanceSompi: TWO_KAS,
  financierAddress: FINANCIER,
  deadlineDaa: DEADLINE_DAA,
  commitment: COMMITMENT,
};
const { script } = buildAdvanceCovenant(sdk, terms);

/** What the lock transaction left at the escrow address: the advance plus the fee margin. */
const escrowUtxo = {
  outpoint: { transactionId: "11".repeat(32), index: 0 },
  amount: TWO_KAS + FEE_MARGIN,
  scriptPublicKey: sdk.payToScriptHashScript(script),
  blockDaaScore: 635_000_000n,
  isCoinbase: false,
};

const compliant = {
  escrowUtxo,
  script,
  toAddress: SUPPLIER,
  amountSompi: TWO_KAS,
  payload: encodeAnchorPayload(COMMITMENT),
};

const spend = (patch: Partial<typeof compliant> = {}) =>
  buildAdvanceSpend(sdk, { ...compliant, ...patch }, financierKey);

/** The 65 bytes pushed first: a Schnorr signature, then the sighash type. */
const signatureOf = (signatureScript: string | undefined) => signatureScript?.slice(2, 132);

describe("buildAdvanceSpend", () => {
  it("spends the escrow into a single output: the amount, to the address", () => {
    const tx = spend();

    expect(tx.inputs).toHaveLength(1);
    expect(tx.inputs[0]?.previousOutpoint.transactionId).toBe(escrowUtxo.outpoint.transactionId);
    expect(tx.outputs).toHaveLength(1);
    expect(tx.outputs[0]?.value).toBe(TWO_KAS);
    expect(tx.outputs[0]?.scriptPublicKey.script).toBe(SUPPLIER_SCRIPT);
  });

  it("carries the anchor payload of the receipt", () => {
    expect(spend().payload).toBe(`41494131${COMMITMENT}`);
  });

  it("declares the one signature check the advance branch runs", () => {
    expect(spend().inputs[0]?.sigOpCount).toBe(1);
  });

  it("unlocks the advance branch: the signature, OpTrue, then the redeem script", () => {
    const signatureScript = spend().inputs[0]?.signatureScript;

    // 0x41 pushes 65 bytes (signature and sighash type All), 0x51 is OpTrue, 0x4c pushes the script.
    const pushedScript = `4c${(script.length / 2).toString(16)}${script}`;
    expect(signatureScript).toMatch(/^41[0-9a-f]{128}0151/);
    expect(signatureScript?.slice(134)).toBe(pushedScript);
  });

  it("signs the outputs: a signature given for the supplier does not fit a redirected spend", () => {
    const toSupplier = signatureOf(spend().inputs[0]?.signatureScript);
    const toFinancier = signatureOf(spend({ toAddress: FINANCIER }).inputs[0]?.signatureScript);
    const oneSompiLess = signatureOf(
      spend({ amountSompi: TWO_KAS - 1n }).inputs[0]?.signatureScript,
    );

    expect(toFinancier).not.toBe(toSupplier);
    expect(oneSompiLess).not.toBe(toSupplier);
  });

  it("refuses a redeem script that is not the one the escrow was locked with", () => {
    const otherReceipt = buildAdvanceCovenant(sdk, { ...terms, commitment: "cd".repeat(32) });

    expect(() => spend({ script: otherReceipt.script })).toThrow(/not the one/);
  });

  it("refuses to sign a transaction in which the SDK did not spend the escrow", () => {
    const noInput = {
      ...sdk,
      createTransaction: () => ({ inputs: [], lockTime: 0n, finalize: () => "" }),
      createInputSignature: () => "",
    };

    expect(() => buildAdvanceSpend(noInput, compliant, financierKey)).toThrow(/does not spend/);
  });
});

const refundable = {
  escrowUtxo,
  script,
  toAddress: FINANCIER,
  amountSompi: TWO_KAS,
  deadlineDaa: DEADLINE_DAA,
};

const refund = (patch: Partial<typeof refundable> = {}) =>
  buildRefundSpend(sdk, { ...refundable, ...patch }, financierKey);

describe("buildRefundSpend", () => {
  it("takes the escrow back in a single output, and anchors nothing", () => {
    const tx = refund();

    expect(tx.inputs).toHaveLength(1);
    expect(tx.inputs[0]?.previousOutpoint.transactionId).toBe(escrowUtxo.outpoint.transactionId);
    expect(tx.outputs).toHaveLength(1);
    expect(tx.outputs[0]?.value).toBe(TWO_KAS);
    expect(tx.outputs[0]?.scriptPublicKey.script).toBe(sdk.payToAddressScript(FINANCIER).script);
    expect(tx.payload).toBe("");
  });

  it("locks the transaction until the deadline, with a sequence that keeps the lock in force", () => {
    const tx = refund();

    expect(tx.lockTime).toBe(DEADLINE_DAA);
    expect(tx.inputs[0]?.sequence).not.toBe(MAX_SEQUENCE);
  });

  it("is identified by what a node will hash, lock time included", () => {
    const tx = refund();
    const id = tx.id;

    expect(tx.finalize().toString()).toBe(id);
    expect(refund({ deadlineDaa: DEADLINE_DAA + 1n }).id).not.toBe(id);
  });

  it("declares the one signature check the refund branch runs", () => {
    expect(refund().inputs[0]?.sigOpCount).toBe(1);
  });

  it("unlocks the refund branch: the signature, OpFalse, then the redeem script", () => {
    const signatureScript = refund().inputs[0]?.signatureScript;

    // 0x41 pushes 65 bytes (signature and sighash type All), 0x00 is OpFalse, 0x4c pushes the script.
    const pushedScript = `4c${(script.length / 2).toString(16)}${script}`;
    expect(signatureScript).toMatch(/^41[0-9a-f]{128}0100/);
    expect(signatureScript?.slice(134)).toBe(pushedScript);
  });

  it("refuses a redeem script that is not the one the escrow was locked with", () => {
    const otherReceipt = buildAdvanceCovenant(sdk, { ...terms, commitment: "cd".repeat(32) });

    expect(() => refund({ script: otherReceipt.script })).toThrow(/not the one/);
  });
});
