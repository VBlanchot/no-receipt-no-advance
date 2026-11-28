// The receipts published in docs/proofs/ against today's code: each one must still parse, and
// still rebuild the hash, the script and the escrow address that docs/proofs.md says were funded on
// testnet-10. What the node refused or accepted there is an on-chain record, not this test.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { DecisionReceipt } from "@/domain/entities";
import { receiptCovenant } from "@/financing-ledger/escrow/receipt-covenant";
import { receiptHash } from "@/financing-ledger/receipt";

import { NETWORK, sdk } from "../fixtures/fake-kaspa";

const DOCS = new URL("../../docs/", import.meta.url);
const proofs = readFileSync(new URL("proofs.md", DOCS), "utf8");
/** The two public terms of an escrow that its receipt does not hold. */
const FINANCIER = "kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn";

describe("the receipts published with the testnet-10 proof", () => {
  it.each([
    ["proofs/tn10-advance-receipt.json", "2027-01-28T00:00:00.000Z"],
    ["proofs/tn10-expiry-receipt.json", "2026-11-28T12:38:25.000Z"],
  ])("%s rebuilds the escrow the proof says was funded", (file, deadline) => {
    const receipt = DecisionReceipt.parse(JSON.parse(readFileSync(new URL(file, DOCS), "utf8")));

    const { p2shAddress, script, deadlineDaa } = receiptCovenant(sdk, receipt, {
      financierAddress: FINANCIER,
      deadline,
      network: NETWORK,
    });

    expect(proofs).toContain(`**Financier:** \`${FINANCIER}\``);
    expect(proofs).toContain(`**Receipt hash:** \`${receiptHash(receipt)}\``);
    expect(proofs).toContain(`${deadline}, held by the script as DAA score ${deadlineDaa}`);
    expect(proofs).toContain(`**Escrow:** \`${p2shAddress}\``);
    expect(proofs).toContain(`\n${script}\n`);
  });
});
