import { format, resolveConfig } from "prettier";
import { describe, expect, it } from "vitest";

import { DecisionReceipt } from "@/domain/entities";

import { receiptJson, renderFlow, withSection } from "../../../../scripts/flow/report.mjs";
import { transactionUrl } from "../../../../scripts/proof/chain.mjs";
import { receiptJson as batiproReceipt } from "../../../fixtures/batipro";

const FINANCIER = "kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn";
const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const ESCROW = "kaspatest:pzulpnvx3qluuv7d53yh2pzz2q8cj44zapwr9fhhs8yepam3p84425sghszt3";
const EXPIRY_ESCROW = "kaspatest:pqkz8zgere662kl04rp5vmgcgsjvsv5ka4wx847w2gpe9aqc2f267jj9v9k9k";
const LOCK_TXID = "10".repeat(32);
const REDIRECTED_TXID = "a1".repeat(32);
const ADVANCE_TXID = "a3".repeat(32);
const EXPIRY_LOCK_TXID = "20".repeat(32);
const REFUND_TXID = "a5".repeat(32);
const RECEIPT_HASH = "ab".repeat(32);
const COMMITMENT = "cd".repeat(32);
const PAYLOAD = `41494131${RECEIPT_HASH}`;
const REDEEM_SCRIPT = `20${COMMITMENT}7563`;
const MISMATCH = `The receipt does not rebuild the escrow address ${ESCROW}.`;
const SCRIPT_REFUSAL = `RPC Server (remote error) -> Rejected transaction ${REDIRECTED_TXID}: failed to verify the signature script: script ran, but verification failed`;
const EARLY_REFUSAL = `RPC Server (remote error) -> Rejected transaction ${REFUND_TXID}: transaction is not finalized`;

const receipt = DecisionReceipt.parse({
  ...batiproReceipt,
  source: "seed",
  usage: { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 },
  output: { ...batiproReceipt.output, advanceSompi: "900000000", supplierAddress: SUPPLIER },
});
const invoice = {
  number: "FA-2026-0042",
  amount: 1_000_000_000n,
  supplierSiren: "745420653",
  debtorSiren: "552037806",
};
const part = {
  invoice,
  receipt,
  receiptHash: RECEIPT_HASH,
  commitment: COMMITMENT,
  redeemScript: REDEEM_SCRIPT,
};
const escrowAt = (address: string, lockTxid: string, deadline: string) => ({
  mode: "covenant" as const,
  address,
  lockTxid,
  amount: 900_000_000n,
  supplierAddress: SUPPLIER,
  deadline,
});

const flow = {
  startedAt: "2026-11-28T12:40:00.000Z",
  node: "wss://node.example/testnet-10 (kaspad 2.1.0)",
  ledgerMode: "kaspa",
  financierAddress: FINANCIER,
  advance: {
    receiptFile: "proofs/tn10-advance-receipt.json",
    run: {
      ...part,
      demoCase: "nominal",
      escrow: escrowAt(ESCROW, LOCK_TXID, "2027-01-28T00:00:00.000Z"),
      deadlineDaa: 687_089_904n,
      tampered: { accepted: false, code: "RECEIPT_MISMATCH", error: MISMATCH },
      attempts: [
        {
          label: "wrong destination",
          toAddress: FINANCIER,
          amountSompi: 900_000_000n,
          compliant: false,
          txid: REDIRECTED_TXID,
          accepted: false,
          error: SCRIPT_REFUSAL,
        },
        {
          label: "compliant advance",
          toAddress: SUPPLIER,
          amountSompi: 900_000_000n,
          compliant: true,
          txid: ADVANCE_TXID,
          accepted: true,
        },
      ],
    },
    read: {
      indexed: {
        payload: PAYLOAD,
        accepting_block_hash: "b1".repeat(32),
        inputs: [{ previous_outpoint_hash: LOCK_TXID }],
        outputs: [{ amount: 900_000_000, script_public_key_address: SUPPLIER }],
      },
      anchor: {
        txid: ADVANCE_TXID,
        receiptHash: RECEIPT_HASH,
        issuerAddress: ESCROW,
        anchoredAt: "2026-11-28T12:40:09.000Z",
      },
      lock: {
        outputs: [
          { address: ESCROW, amountSompi: 900_300_000n },
          { address: FINANCIER, amountSompi: 4_099_000_000n },
        ],
      },
      rebuilt: { receiptHash: RECEIPT_HASH, address: ESCROW },
    },
  },
  expiry: {
    receiptFile: "proofs/tn10-expiry-receipt.json",
    run: {
      ...part,
      demoCase: "trapped",
      escrow: escrowAt(EXPIRY_ESCROW, EXPIRY_LOCK_TXID, "2026-11-28T12:46:30.000Z"),
      deadlineDaa: 635_342_204n,
      early: { daaScore: 635_340_410n, accepted: false, code: "REJECTED", error: EARLY_REFUSAL },
      late: { daaScore: 635_342_211n, accepted: true, txid: REFUND_TXID },
    },
    refund: {
      payload: null,
      inputs: [{ address: EXPIRY_ESCROW, amountSompi: 900_300_000n }],
      outputs: [{ address: FINANCIER, amountSompi: 900_000_000n }],
    },
  },
};

const rendered = renderFlow(flow);
const markdown = async (text: string) =>
  format(text, { ...(await resolveConfig("docs/proofs.md")), parser: "markdown" });

describe("renderFlow", () => {
  it("shows the active ledger, the escrow mode, the decision source and the AI cost (rule 7)", () => {
    expect(rendered).toContain("- **Ledger:** `kaspa`");
    expect(rendered).toContain(`- **Escrow:** \`${ESCROW}\`, mode \`covenant\``);
    expect(rendered).toContain("- **Decision:** grant, source `seed`, AI cost 0 micro-USD");
    expect(rendered).toContain("No model was called and no research was attached");
  });

  it("states what anyone needs to rebuild each escrow from its receipt", () => {
    expect(rendered).toContain(`- **Financier:** \`${FINANCIER}\``);
    expect(rendered).toContain(
      "- **Receipt:** [`proofs/tn10-advance-receipt.json`](proofs/tn10-advance-receipt.json)",
    );
    expect(rendered).toContain(
      "- **Receipt:** [`proofs/tn10-expiry-receipt.json`](proofs/tn10-expiry-receipt.json)",
    );
    expect(rendered).toContain(`- **Receipt hash:** \`${RECEIPT_HASH}\``);
    expect(rendered).toContain(`- **Commitment:** \`${COMMITMENT}\``);
    expect(rendered).toContain(`- **Advance:** 900000000 sompi to \`${SUPPLIER}\``);
    expect(rendered).toContain(
      "- **Refund deadline:** 2027-01-28T00:00:00.000Z, held by the script as DAA score 687089904",
    );
    expect(rendered).toContain(`\`\`\`text\n${REDEEM_SCRIPT}\n\`\`\``);
    expect(rendered).toContain(
      "invoice FA-2026-0042 of 1000000000 sompi, supplier SIREN 745420653, debtor SIREN 552037806",
    );
  });

  it("links every accepted transaction to the indexer, and none that was refused", () => {
    for (const txid of [LOCK_TXID, ADVANCE_TXID, EXPIRY_LOCK_TXID, REFUND_TXID]) {
      expect(rendered).toContain(`[\`${txid}\`](${transactionUrl(txid)})`);
    }
    expect(rendered).not.toContain(transactionUrl(REDIRECTED_TXID));
  });

  it("quotes each refusal word for word, with who refused", () => {
    expect(rendered).toContain("## Refused: a receipt changed by one byte");
    expect(rendered).toContain(`\`\`\`text\nRECEIPT_MISMATCH: ${MISMATCH}\n\`\`\``);
    expect(rendered).toContain("## Refused: wrong destination");
    expect(rendered).toContain(`\`\`\`text\n${SCRIPT_REFUSAL}\n\`\`\``);
    expect(rendered).toContain("## Refused: refund before the deadline");
    expect(rendered).toContain("while the node was at DAA score 635340410");
    expect(rendered).toContain(`\`\`\`text\n${EARLY_REFUSAL}\n\`\`\``);
  });

  it("shows the advance as read back, then what the receipt alone rebuilds", () => {
    expect(rendered).toContain("## Accepted: compliant advance");
    expect(rendered).toContain(`- **Spends:** \`${LOCK_TXID}\``);
    expect(rendered).toContain(`- **Payload:** \`${PAYLOAD}\` ("AIA1", then the receipt hash)`);
    expect(rendered).toContain("## Verified from the receipt alone");
    expect(rendered).toContain(`- **Escrow address:** \`${ESCROW}\``);
    expect(rendered).toContain("- **Funded by the lock:** 900300000 sompi sent to that address");
    expect(rendered).toContain(`- **Spent by the advance:** its funds come from \`${ESCROW}\``);
  });

  it("shows the refund as read back: the whole advance, to the financier, anchoring nothing", () => {
    expect(rendered).toContain("## Accepted: refund after the deadline");
    expect(rendered).toContain("With the node at DAA score 635342211");
    expect(rendered).toContain(`- **Spends from:** \`${EXPIRY_ESCROW}\``);
    expect(rendered).toContain(`- **Only output:** 900000000 sompi to \`${FINANCIER}\``);
    expect(rendered).toContain("- **Payload:** none");
  });

  it("tells the run in order: the advance and its refusals first, then the expiry", () => {
    const positions = [
      "# Receipt-bound flow on testnet-10",
      "## The receipt and its escrow",
      "## Refused: a receipt changed by one byte",
      "## Refused: wrong destination",
      "## Accepted: compliant advance",
      "## Verified from the receipt alone",
      "## Expiry: funds locked and never advanced",
      "## Refused: refund before the deadline",
      "## Accepted: refund after the deadline",
    ].map((heading) => rendered.indexOf(`${heading}\n`));

    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
  });

  it("is already formatted the way the quality gate demands, so nobody edits it by hand", async () => {
    await expect(markdown(rendered)).resolves.toBe(rendered);
  });
});

describe("withSection", () => {
  const covenantProof =
    "# Covenant proof on testnet-10\n\nWritten by one real run.\n\n## The escrow\n";

  it("adds the section under the covenant proof, which stays byte for byte", async () => {
    const document = withSection(covenantProof, rendered);

    expect(document.startsWith(covenantProof)).toBe(true);
    expect(document).toBe(`${covenantProof}\n${rendered}`);
    await expect(markdown(document)).resolves.toBe(document);
  });

  it("replaces the section of a previous run instead of piling a second one", () => {
    const first = withSection(covenantProof, rendered.replace(ADVANCE_TXID, "ee".repeat(32)));

    const second = withSection(first, rendered);

    expect(second).toBe(withSection(covenantProof, rendered));
    expect(second).not.toContain("ee".repeat(32));
  });

  it("replaces the section in place: what was written after it stays after it", () => {
    const later = "# Another proof\n\nSomething else.\n";
    const stale = rendered.replace(ADVANCE_TXID, "ee".repeat(32));

    const document = withSection(`${withSection(covenantProof, stale)}\n${later}`, rendered);

    expect(document).toBe(`${covenantProof}\n${rendered}\n${later}`);
  });

  it("rewrites the first section without erasing the one under it", () => {
    const both = withSection(covenantProof, rendered);
    const rerun = covenantProof.replace("one real run", "a later run");

    expect(withSection(both, rerun)).toBe(`${rerun}\n${rendered}`);
  });

  it("starts the document when there is none yet", () => {
    expect(withSection("", covenantProof)).toBe(covenantProof);
  });
});

describe("receiptJson", () => {
  const FILE = "docs/proofs/tn10-advance-receipt.json";

  it("publishes the receipt itself: read back, it is the same receipt", async () => {
    const text = await receiptJson(receipt, FILE);

    expect(DecisionReceipt.parse(JSON.parse(text))).toEqual(receipt);
  });

  it("is already formatted the way the quality gate demands", async () => {
    const options = await resolveConfig(FILE);
    const text = await receiptJson(receipt, FILE);

    expect(text).toContain('"modelReasons": ["Debtor has no insolvency proceedings on record."]');
    await expect(format(text, { ...options, parser: "json" })).resolves.toBe(text);
  });
});
