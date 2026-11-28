import { format, resolveConfig } from "prettier";
import { describe, expect, it } from "vitest";

import { transactionUrl } from "../../../../scripts/proof/chain.mjs";
import { renderProofs } from "../../../../scripts/proof/report.mjs";

const FINANCIER = "kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn";
const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const ESCROW = "kaspatest:pzulpnvx3qluuv7d53yh2pzz2q8cj44zapwr9fhhs8yepam3p84425sghszt3";
const LOCK_TXID = "10".repeat(32);
const REDIRECTED_TXID = "a1".repeat(32);
const ADVANCE_TXID = "a3".repeat(32);
const COMMITMENT = "ab".repeat(32);
const PAYLOAD = `41494131${COMMITMENT}`;
const REDEEM_SCRIPT = `20${COMMITMENT}7563`;
const NODE_ANSWER = `RPC Server (remote error) -> Rejected transaction ${REDIRECTED_TXID}: failed to verify the signature script: script ran, but verification failed`;

const proof = {
  network: "testnet-10",
  startedAt: "2026-11-28T11:21:19.408Z",
  node: "wss://node.example/testnet-10 (kaspad 2.1.0)",
  financierAddress: FINANCIER,
  supplierAddress: SUPPLIER,
  advanceSompi: 200_000_000n,
  lockedSompi: 200_300_000n,
  deadlineDaa: 635_327_034n,
  commitmentText: "nrna covenant proof 2026-11-28T11:21:19.408Z",
  commitment: COMMITMENT,
  payload: PAYLOAD,
  escrowAddress: ESCROW,
  redeemScript: REDEEM_SCRIPT,
  lockTxid: LOCK_TXID,
  attempts: [
    {
      label: "wrong destination",
      toAddress: FINANCIER,
      amountSompi: 200_000_000n,
      compliant: false,
      txid: REDIRECTED_TXID,
      accepted: false,
      error: NODE_ANSWER,
    },
    {
      label: "compliant advance",
      toAddress: SUPPLIER,
      amountSompi: 200_000_000n,
      compliant: true,
      txid: ADVANCE_TXID,
      accepted: true,
    },
  ],
  indexed: {
    payload: PAYLOAD,
    accepting_block_hash: "b1".repeat(32),
    inputs: [{ previous_outpoint_hash: LOCK_TXID }],
    outputs: [{ amount: 200_000_000, script_public_key_address: SUPPLIER }],
  },
};

const rendered = renderProofs(proof);

describe("renderProofs", () => {
  it("states the terms anyone needs to rebuild the escrow address", () => {
    expect(rendered).toContain("- **Network:** testnet-10");
    expect(rendered).toContain(`- **Financier:** \`${FINANCIER}\``);
    expect(rendered).toContain(`- **Supplier:** \`${SUPPLIER}\``);
    expect(rendered).toContain("- **Advance:** 200000000 sompi");
    expect(rendered).toContain("- **Refund deadline:** DAA score 635327034");
    expect(rendered).toContain(`\`${COMMITMENT}\`, the SHA-256 of the text "nrna covenant proof`);
    expect(rendered).toContain(`Address: \`${ESCROW}\``);
    expect(rendered).toContain(`\`\`\`text\n${REDEEM_SCRIPT}\n\`\`\``);
  });

  it("links the lock and the accepted advance to the indexer, where they can be read back", () => {
    expect(rendered).toContain(`[\`${LOCK_TXID}\`](${transactionUrl(LOCK_TXID)})`);
    expect(rendered).toContain(`[\`${ADVANCE_TXID}\`](${transactionUrl(ADVANCE_TXID)})`);
  });

  it("quotes the node's refusal word for word, and never links a spend that does not exist", () => {
    expect(rendered).toContain("## Refused: wrong destination");
    expect(rendered).toContain(`\`\`\`text\n${NODE_ANSWER}\n\`\`\``);
    expect(rendered).not.toContain(transactionUrl(REDIRECTED_TXID));
  });

  it("shows the accepted advance as the indexer returned it", () => {
    expect(rendered).toContain("## Accepted: compliant advance");
    expect(rendered).toContain(`- **Spends:** \`${LOCK_TXID}\``);
    expect(rendered).toContain(`- **Only output:** 200000000 sompi to \`${SUPPLIER}\``);
    expect(rendered).toContain(`- **Payload:** \`${PAYLOAD}\``);
  });

  it("orders the sections as the run went: the refusals, then the acceptance", () => {
    expect(rendered.indexOf("## The escrow")).toBeLessThan(rendered.indexOf("## Refused"));
    expect(rendered.indexOf("## Refused")).toBeLessThan(rendered.indexOf("## Accepted"));
  });

  it("is already formatted the way the quality gate demands, so nobody edits it by hand", async () => {
    const options = await resolveConfig("docs/proofs.md");

    await expect(format(rendered, { ...options, parser: "markdown" })).resolves.toBe(rendered);
  });
});
