// The receipt-bound section of docs/proofs.md, rendered from the results of one real run and from
// nothing else, with the pieces the covenant proof already renders. It is only ever rendered for
// a run whose verdict is empty, so it states what was read, never what was hoped.
import { format, resolveConfig } from "prettier";

import { NETWORK } from "../proof/chain.mjs";
import { block, link, readBack, refused } from "../proof/report.mjs";

const TITLE = `# Receipt-bound flow on ${NETWORK}`;
const READ_BACK = "Read back from the indexer once accepted:";

/**
 * @typedef {object} Part one receipt and its escrow, as onchain.mjs returns them
 * @property {string} demoCase
 * @property {{ number: string, amount: bigint, supplierSiren: string, debtorSiren: string }} invoice
 * @property {import("../../src/domain/entities.ts").DecisionReceipt} receipt
 * @property {import("../../src/domain/entities.ts").Escrow} escrow
 * @property {string} receiptHash
 * @property {string} commitment
 * @property {string} redeemScript
 * @property {bigint} deadlineDaa
 */

/**
 * The receipt as it is published. Its hash is taken on the canonical JSON, not on the file, so
 * the file is laid out by the repository's formatter: the quality gate then has nothing to change
 * in a proof.
 *
 * @param {import("../../src/domain/entities.ts").DecisionReceipt} receipt
 * @param {string} file where it will be written
 */
export async function receiptJson(receipt, file) {
  return format(JSON.stringify(receipt), { ...(await resolveConfig(file)), filepath: file });
}

/**
 * The document with this section in it, once: a section is a level-one heading and what follows
 * it. A new run takes the place of the previous one, a first run goes last, and every other
 * section stays byte for byte: two scripts write docs/proofs.md and neither erases the other.
 *
 * @param {string} document "" when the file does not exist yet
 * @param {string} section
 */
export function withSection(document, section) {
  const [title] = section.split("\n");
  const parts = document.split(/^(?=# )/m).filter((part) => part.trim() !== "");
  const previous = parts.findIndex((part) => part.startsWith(`${title}\n`));
  parts[previous === -1 ? parts.length : previous] = section;
  return `${parts.map((part) => part.trimEnd()).join("\n\n")}\n`;
}

/**
 * @param {Part} part
 * @param {string} file the published receipt, relative to docs/
 */
function receiptAndEscrow(part, file) {
  const { invoice, receipt, escrow } = part;
  const { decision, advanceSompi, supplierAddress } = receipt.output;
  const terms = [
    `- **Demo case:** \`${part.demoCase}\`, invoice ${invoice.number} of ${invoice.amount} sompi, supplier SIREN ${invoice.supplierSiren}, debtor SIREN ${invoice.debtorSiren}`,
    `- **Receipt:** [\`${file}\`](${file}), as the workflow built it`,
    `- **Decision:** ${decision}, source \`${receipt.source}\`, AI cost ${receipt.usage.costMicroUsd} micro-USD`,
    `- **Receipt hash:** \`${part.receiptHash}\` (SHA-256 of the canonical JSON of the receipt)`,
    `- **Commitment:** \`${part.commitment}\` (the 32 bytes the escrow script starts with)`,
    `- **Advance:** ${advanceSompi} sompi to \`${supplierAddress}\``,
    `- **Refund deadline:** ${escrow.deadline}, held by the script as DAA score ${part.deadlineDaa}`,
    `- **Escrow:** \`${escrow.address}\`, mode \`${escrow.mode}\``,
  ];
  return [
    terms.join("\n"),
    "Redeem script, which `receiptCovenant` rebuilds from the receipt, the financier's address and the deadline:",
    block(part.redeemScript),
    `Locked by ${link(escrow.lockTxid)}.`,
  ];
}

/**
 * @param {{ run: Part & { tampered: { code?: string, error?: string }, attempts: import("../proof/verdict.mjs").Attempt[] }, read: any, receiptFile: string }} advance
 */
function advanceSections({ run, read, receiptFile }) {
  const [redirected, paid] = run.attempts;
  const { rebuilt, anchor, lock } = read;
  const funded = lock.outputs.find((output) => output.address === rebuilt.address);
  return [
    "## The receipt and its escrow",
    ...receiptAndEscrow(run, receiptFile),
    "## Refused: a receipt changed by one byte",
    "The ledger was asked to release the advance on the same receipt with one character of its `inputHash` changed. It refused before anything was signed or submitted:",
    block(`${run.tampered.code}: ${run.tampered.error}`),
    refused(redirected),
    `## Accepted: ${paid.label}`,
    `The workflow released ${paid.amountSompi} sompi to \`${paid.toAddress}\` through the ledger: ${link(paid.txid)}.`,
    READ_BACK,
    readBack(read.indexed, "the receipt hash"),
    "## Verified from the receipt alone",
    "Recomputed from the receipt file and the two public terms of its escrow (the financier's address and the deadline), then compared with what the indexer shows:",
    [
      `- **Receipt hash:** \`${rebuilt.receiptHash}\`, the 32 bytes the advance carries after "AIA1"`,
      `- **Escrow address:** \`${rebuilt.address}\``,
      `- **Funded by the lock:** ${funded.amountSompi} sompi sent to that address`,
      `- **Spent by the advance:** its funds come from \`${anchor.issuerAddress}\``,
      `- **Anchored at:** ${anchor.anchoredAt}`,
    ].join("\n"),
  ];
}

/**
 * @param {{ run: Part & { early: any, late: any }, refund: any, receiptFile: string }} expiry
 */
function expirySections({ run, refund, receiptFile }) {
  const [returned] = refund.outputs;
  return [
    "## Expiry: funds locked and never advanced",
    "A second receipt, on another invoice, was locked the same way with a deadline a few minutes ahead, and its advance was never paid.",
    ...receiptAndEscrow(run, receiptFile),
    "## Refused: refund before the deadline",
    `The ledger submitted the refund while the node was at DAA score ${run.early.daaScore}. The node answered:`,
    block(run.early.error),
    "## Accepted: refund after the deadline",
    `With the node at DAA score ${run.late.daaScore}, the same refund was accepted: ${link(run.late.txid)}.`,
    READ_BACK,
    [
      `- **Spends from:** \`${refund.inputs[0].address}\``,
      `- **Only output:** ${returned.amountSompi} sompi to \`${returned.address}\``,
      `- **Payload:** ${refund.payload || "none"}`,
    ].join("\n"),
  ];
}

/**
 * @param {{ startedAt: string, node: string, ledgerMode: string, financierAddress: string, advance: Parameters<typeof advanceSections>[0], expiry: Parameters<typeof expirySections>[0] }} flow
 * @returns {string}
 */
export function renderFlow(flow) {
  const sections = [
    TITLE,
    "Written by `scripts/run-tn10-flow.mjs` from one real run. Every id and every refusal below was returned by the network or by the ledger; nothing here is typed by hand. To renew it, run the script again.",
    "The run goes through the application's own code. The workflow and governance build each decision receipt, the Kaspa ledger locks the advance at the address derived from that receipt, and the same ledger pays it out or takes it back. No model was called and no research was attached: both decisions come from the frozen seed of their demo case, and each receipt says so.",
    [
      `- **Date:** ${flow.startedAt}`,
      `- **Network:** ${NETWORK}`,
      `- **Node:** ${flow.node}`,
      `- **Ledger:** \`${flow.ledgerMode}\``,
      `- **Financier:** \`${flow.financierAddress}\``,
    ].join("\n"),
    ...advanceSections(flow.advance),
    ...expirySections(flow.expiry),
  ];
  return `${sections.join("\n\n")}\n`;
}
