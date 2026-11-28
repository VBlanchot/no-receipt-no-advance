import { describe, expect, it } from "vitest";

import {
  buildAdvanceCovenant,
  testnetAddressScript,
} from "@/financing-ledger/escrow/covenant-script";
import { receiptCovenant } from "@/financing-ledger/escrow/receipt-covenant";
import { receiptCommitment } from "@/financing-ledger/receipt";

import { FINANCIER, NETWORK, receiptWith, sdk, SUPPLIER } from "../../../fixtures/fake-kaspa";

/** The instant and the DAA score of the run recorded in docs/proofs.md. */
const PROOF_INSTANT = "2026-11-28T11:26:13Z";
const PROOF_DAA_SCORE = 635_294_034n;
const ONE_HOUR_LATER = "2026-11-28T12:26:13Z";

const receipt = receiptWith();
const terms = { financierAddress: FINANCIER, deadline: ONE_HOUR_LATER, network: NETWORK };
const covenant = receiptCovenant(sdk, receipt, terms);

/**
 * The script built by hand from the same receipt, with the deadline given as a DAA score, and
 * that score beside it: a refund has to lock on the very number the script holds.
 */
const builtWith = (deadlineDaa: bigint) => ({
  ...buildAdvanceCovenant(sdk, {
    supplierAddress: SUPPLIER,
    advanceSompi: 900_000_000_000n,
    financierAddress: FINANCIER,
    deadlineDaa,
    commitment: receiptCommitment(receipt, testnetAddressScript(sdk, SUPPLIER)),
  }),
  deadlineDaa,
});

describe("receiptCovenant", () => {
  it("builds the escrow that pays the receipt's supplier the receipt's amount", () => {
    expect(covenant).toEqual(builtWith(PROOF_DAA_SCORE + 36_000n));
    expect(covenant.p2shAddress).toMatch(/^kaspatest:p/);
  });

  it("starts the script with the commitment of the receipt", () => {
    const commitment = receiptCommitment(receipt, testnetAddressScript(sdk, SUPPLIER));

    // 0x20 pushes 32 bytes, 0x75 is OpDrop.
    expect(covenant.script.startsWith(`20${commitment}75`)).toBe(true);
  });

  it("gives the same address to the same receipt and terms, whoever asks", () => {
    expect(receiptCovenant(sdk, receiptWith(), { ...terms })).toEqual(covenant);
  });

  it.each([
    [
      "one modified character in a reason",
      { modelReasons: ["Debtor has no insolvency on record!"] },
    ],
    ["one sompi more", { advanceSompi: "900000000001" }],
    ["another supplier", { supplierAddress: FINANCIER }],
    ["another score", { score: 81 }],
  ])("gives another address to a receipt with %s", (_difference, output) => {
    const other = receiptCovenant(sdk, receiptWith(output), terms);

    expect(other.p2shAddress).not.toBe(covenant.p2shAddress);
  });

  it("counts the deadline in DAA score: ten per second from the point read on chain", () => {
    const at = (deadline: string) => receiptCovenant(sdk, receipt, { ...terms, deadline });

    expect(at(PROOF_INSTANT)).toEqual(builtWith(PROOF_DAA_SCORE));
    expect(at("2026-11-28T11:26:13.100Z")).toEqual(builtWith(PROOF_DAA_SCORE + 1n));
    expect(at("2027-01-27T00:00:00Z")).toEqual(builtWith(686_722_304n));
  });

  it("gives another address to another financier", () => {
    const other = receiptCovenant(sdk, receipt, { ...terms, financierAddress: SUPPLIER });

    expect(other.p2shAddress).not.toBe(covenant.p2shAddress);
  });

  it("refuses a network whose DAA clock it does not know", () => {
    expect(() => receiptCovenant(sdk, receipt, { ...terms, network: "testnet-11" })).toThrow(
      /No DAA clock is recorded for testnet-11/,
    );
  });

  it.each(["", "tomorrow", "2027-01-27", "2027-02-30T00:00:00Z", "2027-01-27T00:00:00+01:00"])(
    "refuses %j, which is not a UTC instant",
    (deadline) => {
      expect(() => receiptCovenant(sdk, receipt, { ...terms, deadline })).toThrow();
    },
  );

  it("refuses a deadline the chain passed before the clock was read", () => {
    const longAgo = { ...terms, deadline: "2020-01-01T00:00:00Z" };

    expect(() => receiptCovenant(sdk, receipt, longAgo)).toThrow(/deadlineDaa/);
  });

  it("refuses a receipt that advances nothing", () => {
    expect(() => receiptCovenant(sdk, receiptWith({ advanceSompi: "0" }), terms)).toThrow(
      /advanceSompi/,
    );
  });
});
