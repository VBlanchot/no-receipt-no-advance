// The go / no-go itself: what a run must show before anyone may write "the network enforces it".
// A list of reasons and not a boolean, because a no-go has to be explained to the whole team.

/**
 * @typedef {object} Outcome one spend of a covenant handed to the node, and its answer
 * @property {string} label
 * @property {boolean} compliant whether it pays what the covenant allows, and only that
 * @property {string} txid
 * @property {boolean} accepted
 * @property {string | undefined} [error] the node's answer, word for word, when it refused
 */

/** @typedef {Outcome & { toAddress: string, amountSompi: bigint }} Attempt a spend of the advance */

/**
 * @typedef {object} IndexedTransaction what the REST indexer returns for a transaction
 * @property {string | null} payload
 * @property {string} [accepting_block_hash]
 * @property {{ previous_outpoint_hash: string }[]} inputs
 * @property {{ amount: number, script_public_key_address: string }[]} outputs
 */

/**
 * @typedef {object} Expected
 * @property {string} lockTxid
 * @property {string} supplierAddress
 * @property {bigint} advanceSompi
 * @property {string} payload
 */

/**
 * How kaspad 2.1.0 words a transaction whose script did not validate (rusty-kaspa
 * consensus/core/src/errors/tx.rs), as observed on testnet-10 on 2026-11-28.
 */
const SCRIPT_FAILURE = "failed to verify the signature script";

/**
 * A refusal only counts if the node gave it about this very transaction and because of its
 * script. A dropped connection, a spent output or a low fee also "fail", and say nothing about
 * the covenant.
 *
 * @param {Attempt} attempt
 */
function isScriptRejection(attempt) {
  const answer = attempt.error ?? "";
  return answer.includes(`Rejected transaction ${attempt.txid}`) && answer.includes(SCRIPT_FAILURE);
}

/** @param {Attempt} attempt */
function attemptFailure(attempt) {
  if (attempt.compliant) {
    return attempt.accepted ? undefined : `the node refused the ${attempt.label}: ${attempt.error}`;
  }
  if (attempt.accepted) {
    return `the node accepted the ${attempt.label} (${attempt.txid})`;
  }
  return isScriptRejection(attempt)
    ? undefined
    : `the ${attempt.label} failed, but not on the script: ${attempt.error}`;
}

/**
 * @param {Expected} expected
 * @param {IndexedTransaction} indexed
 */
function readBackFailures(expected, indexed) {
  const [output] = indexed.outputs;
  const checks = [
    ["its payload is not the anchor of the commitment", indexed.payload === expected.payload],
    ["it does not spend the lock", indexed.inputs[0]?.previous_outpoint_hash === expected.lockTxid],
    ["it does not have exactly one output", indexed.outputs.length === 1],
    [
      "it does not pay the supplier",
      output?.script_public_key_address === expected.supplierAddress,
    ],
    // The indexer gives a JSON number: compared digit for digit, never computed with.
    ["it does not pay the advance", String(output?.amount) === String(expected.advanceSompi)],
  ];
  return checks.filter(([, holds]) => !holds).map(([failure]) => `read back: ${failure}`);
}

/**
 * Empty means go. `indexed` is the compliant spend as the indexer reports it once accepted, or
 * null when it never got that far.
 *
 * @param {Expected} expected
 * @param {Attempt[]} attempts
 * @param {IndexedTransaction | null} indexed
 * @returns {string[]}
 */
export function proofFailures(expected, attempts, indexed) {
  const failures = attempts.map(attemptFailure).filter((failure) => failure !== undefined);
  if (indexed === null) {
    return [...failures, "the compliant spend could not be read back as accepted"];
  }
  return [...failures, ...readBackFailures(expected, indexed)];
}
