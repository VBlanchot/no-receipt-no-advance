import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

import { buildAdvanceCovenant } from "@/financing-ledger/escrow/covenant-script";
import { buildRepaymentCovenant } from "@/financing-ledger/escrow/repayment-script";

// The real vendored SDK, offline: only it can tell whether these bytes are the ones a node hashes.
const sdk: typeof import("../../../../vendor/kaspa-wasm/kaspa.js") = createRequire(import.meta.url)(
  "../../../../vendor/kaspa-wasm/kaspa.js",
);

const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const SUPPLIER_SCRIPT = "20523d3880eef94e7869186b1f3de9f2b1719814f265de13eec6b547cae95da2a0ac";
const FINANCIER = "kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn";
const FINANCIER_SCRIPT = "2098057a79b1992053c10a53587ded0560723cd878b1beffbf6b72ee0c5e61dd8eac";
const SUPPLIER_ON_MAINNET = "kaspa:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32q7urxzq60";
/** A third party, so that changing one side never makes it the other side. */
const OTHER = new sdk.PrivateKey("02".repeat(32)).toAddress("testnet-10").toString();
const COMMITMENT = "ab".repeat(32);

/** An invoice of 10 KAS, an advance of 8 KAS and a fee of 2 %: the financier is owed 8.2 KAS. */
const TERMS = {
  financierAddress: FINANCIER,
  financierSompi: 820_000_000n,
  supplierAddress: SUPPLIER,
  minerFeeSompi: 1_000_000n,
  commitment: COMMITMENT,
};

const build = (patch: Partial<typeof TERMS> = {}) =>
  buildRepaymentCovenant(sdk, { ...TERMS, ...patch });

describe("buildRepaymentCovenant", () => {
  it("pins one input, two outputs, the financier's share, and the supplier's balance", () => {
    const expected = [
      `20${COMMITMENT}75`, // the commitment, pushed then dropped: it only counts in the address
      "b3519d", // OpTxInputCount 1 OpNumEqualVerify: no second lock settled by the same outputs
      "b4529d", // OpTxOutputCount 2 OpNumEqualVerify: nothing else leaves
      `00c3240000${FINANCIER_SCRIPT}88`, // output 0 pays the financier
      "00c2040035e0309d", // exactly 820 000 000 sompi, the advance and the fee
      `51c3240000${SUPPLIER_SCRIPT}88`, // output 1 pays the supplier
      "51c2", // and its amount
      "00be044077ef30949c", // equals input 0 less 821 000 000: the financier's share and the fee
    ].join("");

    expect(build().script).toBe(expected);
  });

  it("returns the testnet pay-to-script-hash address of the script it returns", () => {
    const { script, p2shAddress } = build();
    const address = sdk.addressFromScriptPublicKey(sdk.payToScriptHashScript(script), "testnet-10");

    expect(p2shAddress).toBe(address?.toString());
    expect(p2shAddress).toMatch(/^kaspatest:p/);
  });

  it("gives the same address for the same terms, so anyone can recompute where to pay", () => {
    expect(build()).toEqual(build());
  });

  it.each([
    ["financier", { financierAddress: OTHER }],
    ["financier's share", { financierSompi: TERMS.financierSompi + 1n }],
    ["supplier", { supplierAddress: OTHER }],
    ["miner fee", { minerFeeSompi: TERMS.minerFeeSompi + 1n }],
    ["commitment", { commitment: "cd".repeat(32) }],
  ])("moves the covenant to another address when the %s changes", (_term, patch) => {
    expect(build(patch).p2shAddress).not.toBe(build().p2shAddress);
  });

  it("is not the advance escrow of the same commitment", () => {
    const advance = buildAdvanceCovenant(sdk, {
      supplierAddress: SUPPLIER,
      advanceSompi: 800_000_000n,
      financierAddress: FINANCIER,
      deadlineDaa: 635_300_000n,
      commitment: COMMITMENT,
    });

    expect(build().p2shAddress).not.toBe(advance.p2shAddress);
  });

  it.each([0n, -1n, 2n ** 63n, 2n ** 64n + 5n])(
    "refuses a financier share of %d sompi",
    (financierSompi) => {
      expect(() => build({ financierSompi })).toThrow(/financierSompi/);
    },
  );

  it.each([0n, -1n, 2n ** 63n])("refuses a miner fee of %d sompi", (minerFeeSompi) => {
    expect(() => build({ minerFeeSompi })).toThrow(/minerFeeSompi/);
  });

  it("refuses a share and a fee whose sum the script could not hold", () => {
    expect(() => build({ financierSompi: 2n ** 63n - 1n, minerFeeSompi: 1n })).toThrow(
      /financierSompi \+ minerFeeSompi/,
    );
  });

  it("refuses the same address on both sides: the split would no longer be visible", () => {
    expect(() => build({ supplierAddress: FINANCIER })).toThrow(/same address/);
  });

  it("refuses a supplier or a financier that is not on testnet", () => {
    expect(() => build({ supplierAddress: SUPPLIER_ON_MAINNET })).toThrow(/Testnet only/);
    expect(() => build({ financierAddress: SUPPLIER_ON_MAINNET })).toThrow(/Testnet only/);
  });

  it("refuses a commitment that is not 32 bytes in lower-case hex", () => {
    expect(() => build({ commitment: "AB".repeat(32) })).toThrow(/32 bytes/);
  });
});
