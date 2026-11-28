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
/** @typedef {Outcome & { outputs: { address: string, amount: bigint }[] }} SplitAttempt a repayment */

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
 * @param {Outcome} attempt
 */
function isScriptRejection(attempt) {
  const answer = attempt.error ?? "";
  return answer.includes(`Rejected transaction ${attempt.txid}`) && answer.includes(SCRIPT_FAILURE);
}

/** @param {Outcome} attempt */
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

/** @param {[string, boolean][]} checks what must hold, each with the failure it would be */
const failedChecks = (checks) =>
  checks.filter(([, holds]) => !holds).map(([failure]) => `read back: ${failure}`);

/**
 * The indexer gives a JSON number: amounts are compared digit for digit, never computed with.
 *
 * @param {{ amount: number, script_public_key_address: string } | undefined} output
 * @param {string} address
 * @param {bigint} sompi
 */
const pays = (output, address, sompi) =>
  output?.script_public_key_address === address && String(output.amount) === String(sompi);

/**
 * @param {Expected} expected
 * @param {IndexedTransaction} indexed
 */
function readBackFailures(expected, indexed) {
  const [output] = indexed.outputs;
  return failedChecks([
    ["its payload is not the anchor of the commitment", indexed.payload === expected.payload],
    ["it does not spend the lock", indexed.inputs[0]?.previous_outpoint_hash === expected.lockTxid],
    ["it does not have exactly one output", indexed.outputs.length === 1],
    [
      "it does not pay the supplier",
      output?.script_public_key_address === expected.supplierAddress,
    ],
    ["it does not pay the advance", String(output?.amount) === String(expected.advanceSompi)],
  ]);
}

/**
 * @param {Outcome[]} attempts
 * @param {IndexedTransaction | null} indexed
 * @param {(indexed: IndexedTransaction) => string[]} readBack
 */
function verdict(attempts, indexed, readBack) {
  const failures = attempts.map(attemptFailure).filter((failure) => failure !== undefined);
  if (indexed === null) {
    return [...failures, "the compliant spend could not be read back as accepted"];
  }
  return [...failures, ...readBack(indexed)];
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
  return verdict(attempts, indexed, (read) => readBackFailures(expected, read));
}

/**
 * @typedef {object} ExpectedSplit
 * @property {string} lockTxid
 * @property {string} financierAddress
 * @property {bigint} financierSompi
 * @property {string} supplierAddress
 * @property {bigint} balanceSompi
 */

/**
 * The same go / no-go for the repayment covenant: the accepted spend is the split, read back.
 *
 * @param {ExpectedSplit} expected
 * @param {SplitAttempt[]} attempts
 * @param {IndexedTransaction | null} indexed
 * @returns {string[]}
 */
export function repaymentFailures(expected, attempts, indexed) {
  return verdict(attempts, indexed, (read) => {
    const [financier, supplier] = read.outputs;
    return failedChecks([
      ["it does not spend the lock", read.inputs[0]?.previous_outpoint_hash === expected.lockTxid],
      ["it does not have exactly two outputs", read.outputs.length === 2],
      [
        "output 0 does not pay the financier its share",
        pays(financier, expected.financierAddress, expected.financierSompi),
      ],
      [
        "output 1 does not pay the supplier its balance",
        pays(supplier, expected.supplierAddress, expected.balanceSompi),
      ],
    ]);
  });
}
