import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

import { DecisionReceipt } from "@/domain/entities";
import {
  buildAdvanceCovenant,
  testnetAddressScript,
} from "@/financing-ledger/escrow/covenant-script";
import { receiptCommitment } from "@/financing-ledger/receipt";

import { receiptJson } from "../../../fixtures/batipro";

// The real vendored SDK (`npm run sdk:fetch`), loaded offline: only it can tell whether the bytes
// built here are the ones a Kaspa node hashes into an address. It is a CommonJS build, hence the
// require; the annotation makes the compiler check it against the narrow interface of the module.
const sdk: typeof import("../../../../vendor/kaspa-wasm/kaspa.js") = createRequire(import.meta.url)(
  "../../../../vendor/kaspa-wasm/kaspa.js",
);

// The two throwaway testnet-10 wallets of the demo, with the x-only key each address encodes.
const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const SUPPLIER_KEY = "523d3880eef94e7869186b1f3de9f2b1719814f265de13eec6b547cae95da2a0";
const FINANCIER = "kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn";
const FINANCIER_KEY = "98057a79b1992053c10a53587ded0560723cd878b1beffbf6b72ee0c5e61dd8e";
/** The supplier's key behind the mainnet prefix: same script, real money, so it must be refused. */
const SUPPLIER_ON_MAINNET = "kaspa:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32q7urxzq60";
const BAD_CHECKSUM = `${SUPPLIER.slice(0, -1)}q`;

/** Pay-to-pubkey: push 32 bytes, the key, OpCheckSig. No scriptPublicKey version in front. */
const SUPPLIER_SCRIPT = `20${SUPPLIER_KEY}ac`;
const COMMITMENT = "ab".repeat(32);
const OTHER_COMMITMENT = "cd".repeat(32);
const FIVE_KAS = 500_000_000n;
const DEADLINE_DAA = 635_300_000n;
const TESTNET_ONLY = /Testnet only/;

const TERMS = {
  supplierAddress: SUPPLIER,
  advanceSompi: FIVE_KAS,
  financierAddress: FINANCIER,
  deadlineDaa: DEADLINE_DAA,
  commitment: COMMITMENT,
};

/** Byte offsets in the redeem script, fixed for any amount: everything before it has a fixed width. */
const COMMITMENT_AT = 1;
const SUPPLIER_AT = 75;
const AMOUNT_AT = 114;

const build = (patch: Partial<typeof TERMS> = {}) =>
  buildAdvanceCovenant(sdk, { ...TERMS, ...patch });

function bytesAt(script: string, offset: number, length: number): string {
  return script.slice(offset * 2, (offset + length) * 2);
}

describe("testnetAddressScript", () => {
  it("returns the script bytes without the version, as receiptCommitment expects them", () => {
    expect(testnetAddressScript(sdk, SUPPLIER)).toBe(SUPPLIER_SCRIPT);
  });

  it("refuses a mainnet address, although it encodes the very same script", () => {
    expect(sdk.Address.validate(SUPPLIER_ON_MAINNET)).toBe(true);
    expect(() => testnetAddressScript(sdk, SUPPLIER_ON_MAINNET)).toThrow(TESTNET_ONLY);
  });

  it.each([BAD_CHECKSUM, SUPPLIER.toUpperCase(), "kaspatest:", ""])(
    "refuses %j, which is not a valid address, with an Error and not the SDK's bare string",
    (address) => {
      expect(() => testnetAddressScript(sdk, address)).toThrow(Error);
    },
  );
});

describe("buildAdvanceCovenant", () => {
  it("builds the commitment, the signed advance to the supplier, then the refund after the deadline", () => {
    const expected = [
      `20${COMMITMENT}`, // push the 32 bytes of the receipt commitment
      "75", // OpDrop: they only count in the script hash
      "63", // OpIf: the advance
      `20${FINANCIER_KEY}ad`, // the financier signs: OpCheckSigVerify
      "b4519d", // OpTxOutputCount 1 OpNumEqualVerify: no second output
      `b9c3240000${SUPPLIER_SCRIPT}88`, // the output at this input's index pays the supplier
      "b9c2040065cd1d9c", // and it pays 500 000 000 sompi, little-endian
      "67", // OpElse: the refund
      "04a0e8dd25b0", // OpCheckLockTimeVerify on DAA score 635 300 000
      `20${FINANCIER_KEY}ac`, // the financier signs: OpCheckSig
      "68", // OpEndIf
    ].join("");

    expect(build().script).toBe(expected);
  });

  it("embeds the commitment, the supplier scriptPublicKey and the amount at fixed offsets", () => {
    const { script } = build();

    expect(bytesAt(script, COMMITMENT_AT, 32)).toBe(COMMITMENT);
    // What a node compares an output with: 2 bytes of version (0), then the script.
    expect(bytesAt(script, SUPPLIER_AT, 36)).toBe(`0000${SUPPLIER_SCRIPT}`);
    expect(bytesAt(script, AMOUNT_AT, 5)).toBe("040065cd1d");
  });

  it.each([
    [17n, "0111"],
    [128n, "028000"],
    [100_000_000n, "0400e1f505"],
    [900_000_000_000n, "0600282e8cd100"],
    [2n ** 63n - 1n, "08ffffffffffffff7f"],
  ])("encodes %d sompi as the minimal script number %s", (advanceSompi, encoded) => {
    const { script } = build({ advanceSompi });

    // OpTxOutputAmount before, OpNumEqual and OpElse after: nothing else can sit there.
    expect(bytesAt(script, AMOUNT_AT - 1, encoded.length / 2 + 3)).toBe(`c2${encoded}9c67`);
  });

  it("gives the same script and the same address for the same terms", () => {
    expect(build()).toEqual(build());
  });

  it("returns the testnet pay-to-script-hash address of the script it returns", () => {
    const { script, p2shAddress } = build();
    const address = sdk.addressFromScriptPublicKey(sdk.payToScriptHashScript(script), "testnet-10");

    expect(p2shAddress).toBe(address?.toString());
    expect(p2shAddress).toMatch(/^kaspatest:p/);
  });

  it("gives two different addresses for two different commitments", () => {
    expect(build({ commitment: OTHER_COMMITMENT }).p2shAddress).not.toBe(build().p2shAddress);
  });

  it("no longer finds the escrow address once one byte of the receipt has changed", () => {
    const receipt = DecisionReceipt.parse({
      ...receiptJson,
      output: { ...receiptJson.output, supplierAddress: SUPPLIER },
    });
    const tampered = { ...receipt, output: { ...receipt.output, score: receipt.output.score + 1 } };
    const escrowOf = (issued: DecisionReceipt) =>
      build({
        supplierAddress: issued.output.supplierAddress,
        advanceSompi: BigInt(issued.output.advanceSompi),
        commitment: receiptCommitment(
          issued,
          testnetAddressScript(sdk, issued.output.supplierAddress),
        ),
      }).p2shAddress;

    expect(escrowOf(tampered)).not.toBe(escrowOf(receipt));
  });

  it.each([
    ["supplier", { supplierAddress: FINANCIER }],
    ["amount", { advanceSompi: FIVE_KAS + 1n }],
    ["financier", { financierAddress: SUPPLIER }],
    ["deadline", { deadlineDaa: DEADLINE_DAA + 1n }],
  ])("moves the escrow to another address when the %s changes", (_term, patch) => {
    expect(build(patch).p2shAddress).not.toBe(build().p2shAddress);
  });

  it.each([
    0n,
    -1n,
    // Above 64 bits the SDK keeps the low bits only: this one would lock an advance of 5 sompi.
    2n ** 64n + 5n,
    2n ** 63n,
  ])("refuses an advance of %d sompi", (advanceSompi) => {
    expect(() => build({ advanceSompi })).toThrow(/advanceSompi/);
  });

  it.each([
    0n,
    -1n,
    // From this value on a lock time is a timestamp in milliseconds, no longer a DAA score.
    500_000_000_000n,
    2n ** 64n,
  ])("refuses the deadline %d, which is not a DAA score", (deadlineDaa) => {
    expect(() => build({ deadlineDaa })).toThrow(/deadlineDaa/);
  });

  it.each([
    ["31 bytes", "ab".repeat(31)],
    ["33 bytes", "ab".repeat(33)],
    ["upper case", "AB".repeat(32)],
    ["not hex", "zz".repeat(32)],
  ])("refuses a commitment that is not 32 bytes in lower-case hex: %s", (_case, commitment) => {
    expect(() => build({ commitment })).toThrow(/32 bytes/);
  });

  it("refuses a supplier or a financier that is not on testnet", () => {
    expect(() => build({ supplierAddress: SUPPLIER_ON_MAINNET })).toThrow(TESTNET_ONLY);
    expect(() => build({ supplierAddress: BAD_CHECKSUM })).toThrow(TESTNET_ONLY);
    expect(() => build({ financierAddress: SUPPLIER_ON_MAINNET })).toThrow(TESTNET_ONLY);
  });

  it("refuses a financier address that holds no key to check a signature against", () => {
    const scriptHashAddress = build().p2shAddress;

    expect(() => build({ financierAddress: scriptHashAddress })).toThrow(/pay-to-pubkey/);
  });

  it("refuses to return an escrow when the SDK derives no address for the script", () => {
    const noAddress = { ...sdk, addressFromScriptPublicKey: () => undefined };

    expect(() => buildAdvanceCovenant(noAddress, TERMS)).toThrow(/no address/);
  });
});
