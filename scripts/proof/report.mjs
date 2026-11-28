// docs/proofs.md, rendered from the results of one real run and from nothing else: no default,
// no expected value. Lists and code blocks only, so the file is born the way Prettier wants it.
import { transactionUrl } from "./chain.mjs";

/**
 * @typedef {object} Proof everything a reader needs to check the run without trusting us
 * @property {string} network
 * @property {string} startedAt ISO instant
 * @property {string} node
 * @property {string} financierAddress
 * @property {string} supplierAddress
 * @property {bigint} advanceSompi
 * @property {bigint} lockedSompi
 * @property {bigint} deadlineDaa
 * @property {string} commitmentText the text whose SHA-256 is the commitment
 * @property {string} commitment
 * @property {string} payload
 * @property {string} escrowAddress
 * @property {string} redeemScript
 * @property {string} lockTxid
 * @property {import("./verdict.mjs").Attempt[]} attempts
 * @property {import("./verdict.mjs").IndexedTransaction} indexed
 */

/** @param {string} text */
export const block = (text) => ["```text", text, "```"].join("\n");

/** @param {string} txid */
export const link = (txid) => `[\`${txid}\`](${transactionUrl(txid)})`;

/** @param {Proof} proof */
function terms(proof) {
  return [
    `- **Date:** ${proof.startedAt}`,
    `- **Network:** ${proof.network}`,
    `- **Node:** ${proof.node}`,
    `- **Financier:** \`${proof.financierAddress}\``,
    `- **Supplier:** \`${proof.supplierAddress}\``,
    `- **Advance:** ${proof.advanceSompi} sompi`,
    `- **Locked:** ${proof.lockedSompi} sompi (what exceeds the advance is the miner fee)`,
    `- **Refund deadline:** DAA score ${proof.deadlineDaa}`,
    `- **Commitment:** \`${proof.commitment}\`, the SHA-256 of the text "${proof.commitmentText}". It stands in for a receipt commitment: the script only sees 32 bytes.`,
  ].join("\n");
}

/** @param {Proof} proof */
function escrow(proof) {
  return [
    "## The escrow",
    `Address: \`${proof.escrowAddress}\``,
    "Redeem script, which `buildAdvanceCovenant` rebuilds from the terms above:",
    block(proof.redeemScript),
    `Locked by ${link(proof.lockTxid)}.`,
  ].join("\n\n");
}

/** @param {import("./verdict.mjs").Attempt} attempt */
export function refused(attempt) {
  return [
    `## Refused: ${attempt.label}`,
    `The financier signed a spend of ${attempt.amountSompi} sompi to \`${attempt.toAddress}\`. Its id would have been \`${attempt.txid}\`. The node answered:`,
    block(String(attempt.error)),
  ].join("\n\n");
}

/**
 * An accepted advance as the indexer shows it. What the 32 bytes after "AIA1" are is the
 * caller's to say: a stand-in commitment in the covenant proof, a receipt hash in a real flow.
 *
 * @param {import("./verdict.mjs").IndexedTransaction} indexed
 * @param {string} anchored
 */
export function readBack(indexed, anchored) {
  const [output] = indexed.outputs;
  return [
    `- **Accepting block:** \`${indexed.accepting_block_hash}\``,
    `- **Spends:** \`${indexed.inputs[0]?.previous_outpoint_hash}\``,
    `- **Only output:** ${output?.amount} sompi to \`${output?.script_public_key_address}\``,
    `- **Payload:** \`${indexed.payload}\` ("AIA1", then ${anchored})`,
  ].join("\n");
}

/**
 * @param {import("./verdict.mjs").Attempt} attempt
 * @param {Proof} proof
 */
function accepted(attempt, proof) {
  return [
    `## Accepted: ${attempt.label}`,
    `The financier signed a spend of ${attempt.amountSompi} sompi to \`${attempt.toAddress}\`: ${link(attempt.txid)}.`,
    "Read back from the indexer once accepted:",
    readBack(proof.indexed, "the commitment"),
  ].join("\n\n");
}

/**
 * @param {Proof} proof
 * @returns {string}
 */
export function renderProofs(proof) {
  const sections = [
    `# Covenant proof on ${proof.network}`,
    "Written by `scripts/prove-covenant.mjs` from one real run. Every id and every error below was returned by the network; nothing here is typed by hand. To renew it, run the script again.",
    "The escrow pays out in one way only: exactly the advance, to the supplier, signed by the financier. The same financier key signed every spend below; they differ by the destination or by one sompi. The node accepted only the one that complies.",
    terms(proof),
    escrow(proof),
    ...proof.attempts.map((attempt) =>
      attempt.accepted ? accepted(attempt, proof) : refused(attempt),
    ),
  ];
  return `${sections.join("\n\n")}\n`;
}
