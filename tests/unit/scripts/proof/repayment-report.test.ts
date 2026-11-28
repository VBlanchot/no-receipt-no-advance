import { format, resolveConfig } from "prettier";
import { describe, expect, it } from "vitest";

import { transactionUrl } from "../../../../scripts/proof/chain.mjs";
import { renderRepaymentProof } from "../../../../scripts/proof/repayment-report.mjs";

const FINANCIER = "kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn";
const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const COVENANT = "kaspatest:ppdnk0rqfn94dn8fmstkh8kuf56mk66jnc82sckwgs7mqvf3u35h63fmny4ma";
const LOCK_TXID = "10".repeat(32);
const SHIFTED_TXID = "a1".repeat(32);
const SPLIT_TXID = "a4".repeat(32);
const COMMITMENT = "ab".repeat(32);
const REDEEM_SCRIPT = `20${COMMITMENT}75b3519db4529d`;
const NODE_ANSWER = `RPC Server (remote error) -> Rejected transaction ${SHIFTED_TXID}: failed to verify the signature script: script ran, but verification failed`;

const proof = {
  startedAt: "2026-11-28T20:00:00.000Z",
  node: "wss://node.example/testnet-10 (kaspad 2.1.0)",
  financierAddress: FINANCIER,
  supplierAddress: SUPPLIER,
  invoiceSompi: 1_000_000_000n,
  advanceSompi: 800_000_000n,
  financierSompi: 820_000_000n,
  minerFeeSompi: 1_000_000n,
  balanceSompi: 179_000_000n,
  commitmentText: "nrna repayment proof 2026-11-28T20:00:00.000Z",
  commitment: COMMITMENT,
  escrowAddress: COVENANT,
  redeemScript: REDEEM_SCRIPT,
  lockTxid: LOCK_TXID,
  attempts: [
    {
      label: "financier short by one sompi, given to the supplier",
      outputs: [
        { address: FINANCIER, amount: 819_999_999n },
        { address: SUPPLIER, amount: 179_000_001n },
      ],
      compliant: false,
      txid: SHIFTED_TXID,
      accepted: false,
      error: NODE_ANSWER,
    },
    {
      label: "compliant split",
      outputs: [
        { address: FINANCIER, amount: 820_000_000n },
        { address: SUPPLIER, amount: 179_000_000n },
      ],
      compliant: true,
      txid: SPLIT_TXID,
      accepted: true,
    },
  ],
  indexed: {
    payload: null,
    accepting_block_hash: "b1".repeat(32),
    inputs: [{ previous_outpoint_hash: LOCK_TXID }],
    outputs: [
      { amount: 820_000_000, script_public_key_address: FINANCIER },
      { amount: 179_000_000, script_public_key_address: SUPPLIER },
    ],
  },
};

const rendered = renderRepaymentProof(proof);

describe("renderRepaymentProof", () => {
  it("states the split and the terms anyone needs to rebuild the covenant address", () => {
    expect(rendered).toContain("# Repayment covenant proof on testnet-10");
    expect(rendered).toContain("- **Invoice:** 1000000000 sompi");
    expect(rendered).toContain(`- **Financier:** \`${FINANCIER}\`, owed 820000000 sompi`);
    expect(rendered).toContain(`- **Supplier:** \`${SUPPLIER}\`, owed the balance: 179000000`);
    expect(rendered).toContain("- **Miner fee:** 1000000 sompi");
    expect(rendered).toContain(`Address: \`${COVENANT}\``);
    expect(rendered).toContain(`\`\`\`text\n${REDEEM_SCRIPT}\n\`\`\``);
  });

  it("quotes the node's refusal word for word, with the outputs it refused", () => {
    expect(rendered).toContain("## Refused: financier short by one sompi, given to the supplier");
    expect(rendered).toContain(`- **Output 0:** 819999999 sompi to \`${FINANCIER}\``);
    expect(rendered).toContain(`\`\`\`text\n${NODE_ANSWER}\n\`\`\``);
    expect(rendered).not.toContain(transactionUrl(SHIFTED_TXID));
  });

  it("links the lock and the accepted split, and shows the split as the indexer returned it", () => {
    expect(rendered).toContain(`[\`${LOCK_TXID}\`](${transactionUrl(LOCK_TXID)})`);
    expect(rendered).toContain(`[\`${SPLIT_TXID}\`](${transactionUrl(SPLIT_TXID)})`);
    expect(rendered).toContain(`- **Spends:** \`${LOCK_TXID}\``);
    expect(rendered).toContain(`- **Output 1:** 179000000 sompi to \`${SUPPLIER}\``);
  });

  it("orders the sections as the run went: the refusals, then the acceptance", () => {
    expect(rendered.indexOf("## The covenant")).toBeLessThan(rendered.indexOf("## Refused"));
    expect(rendered.indexOf("## Refused")).toBeLessThan(rendered.indexOf("## Accepted"));
  });

  it("is already formatted the way the quality gate demands, so nobody edits it by hand", async () => {
    const options = await resolveConfig("docs/proofs.md");

    await expect(format(rendered, { ...options, parser: "markdown" })).resolves.toBe(rendered);
  });
});
