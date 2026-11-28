// The repayment section of docs/proofs.md, rendered from the results of one real run and from
// nothing else, with the pieces the advance proof already renders. Only a run whose verdict is
// empty gets here, so it states what was read, never what was hoped.
import { NETWORK } from "./chain.mjs";
import { block, link } from "./report.mjs";

/**
 * @typedef {object} RepaymentProof everything a reader needs to check the run without trusting us
 * @property {string} startedAt ISO instant
 * @property {string} node
 * @property {string} financierAddress
 * @property {string} supplierAddress
 * @property {bigint} invoiceSompi what the debtor locked at the covenant
 * @property {bigint} advanceSompi
 * @property {bigint} financierSompi
 * @property {bigint} minerFeeSompi
 * @property {bigint} balanceSompi
 * @property {string} commitmentText the text whose SHA-256 is the commitment
 * @property {string} commitment
 * @property {string} escrowAddress
 * @property {string} redeemScript
 * @property {string} lockTxid
 * @property {import("./verdict.mjs").SplitAttempt[]} attempts
 * @property {import("./verdict.mjs").IndexedTransaction} indexed
 */

/** @param {RepaymentProof} proof */
function terms(proof) {
  return [
    `- **Date:** ${proof.startedAt}`,
    `- **Network:** ${NETWORK}`,
    `- **Node:** ${proof.node}`,
    `- **Invoice:** ${proof.invoiceSompi} sompi, paid in full to the covenant by the lock below (the financier's wallet plays the debtor)`,
    `- **Financier:** \`${proof.financierAddress}\`, owed ${proof.financierSompi} sompi: the advance of ${proof.advanceSompi} and the fee that \`splitRepayment\` computes`,
    `- **Supplier:** \`${proof.supplierAddress}\`, owed the balance: ${proof.balanceSompi} sompi`,
    `- **Miner fee:** ${proof.minerFeeSompi} sompi, fixed by the script and taken from the balance`,
    `- **Commitment:** \`${proof.commitment}\`, the SHA-256 of the text "${proof.commitmentText}". It only makes the address unique to this run.`,
  ].join("\n");
}

/** @param {import("./verdict.mjs").SplitAttempt} attempt */
function outputs(attempt) {
  return attempt.outputs
    .map(
      (output, index) => `- **Output ${index}:** ${output.amount} sompi to \`${output.address}\``,
    )
    .join("\n");
}

/** @param {import("./verdict.mjs").SplitAttempt} attempt */
function refused(attempt) {
  return [
    `## Refused: ${attempt.label}`,
    outputs(attempt),
    `Its id would have been \`${attempt.txid}\`. The node answered:`,
    block(String(attempt.error)),
  ].join("\n\n");
}

/**
 * @param {import("./verdict.mjs").SplitAttempt} attempt
 * @param {import("./verdict.mjs").IndexedTransaction} indexed
 */
function accepted(attempt, indexed) {
  const read = indexed.outputs.map(
    (output, index) =>
      `- **Output ${index}:** ${output.amount} sompi to \`${output.script_public_key_address}\``,
  );
  return [
    `## Accepted: ${attempt.label}`,
    outputs(attempt),
    `Submitted unsigned: ${link(attempt.txid)}. Read back from the indexer once accepted:`,
    [
      `- **Accepting block:** \`${indexed.accepting_block_hash}\``,
      `- **Spends:** \`${indexed.inputs[0]?.previous_outpoint_hash}\``,
      ...read,
    ].join("\n"),
  ].join("\n\n");
}

/**
 * @param {RepaymentProof} proof
 * @returns {string}
 */
export function renderRepaymentProof(proof) {
  const sections = [
    `# Repayment covenant proof on ${NETWORK}`,
    "Written by `scripts/prove-repayment.mjs` from one real run. Every id and every error below was returned by the network; nothing here is typed by hand. To renew it, run the script again.",
    "The debtor pays the invoice to the covenant, and the funds leave in one way only: the financier's share in output 0, the supplier's balance in output 1, nothing else. No key signs any spend below: the script alone tells them apart, and the node accepted only the one that complies.",
    terms(proof),
    "## The covenant",
    `Address: \`${proof.escrowAddress}\``,
    "Redeem script, which `buildRepaymentCovenant` rebuilds from the terms above:",
    block(proof.redeemScript),
    `Locked by ${link(proof.lockTxid)}.`,
    ...proof.attempts.map((attempt) =>
      attempt.accepted ? accepted(attempt, proof.indexed) : refused(attempt),
    ),
  ];
  return `${sections.join("\n\n")}\n`;
}
