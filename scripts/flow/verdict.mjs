// What a receipt-bound run must show before its txids are written down as proofs. Like the
// covenant verdict it extends, it answers with the list of what does not hold: empty means that
// the flow may be recorded.
import { proofFailures } from "../proof/verdict.mjs";

/** The ledger's own refusal of a receipt that does not rebuild the escrow address. */
const RECEIPT_MISMATCH = "RECEIPT_MISMATCH";
/** How the Kaspa client marks a transaction the node checked and refused. */
const NODE_REJECTED = "REJECTED";

/**
 * @typedef {object} Outcome what a request got
 * @property {boolean} accepted
 * @property {string} [txid]
 * @property {unknown} [code] the code of the error, when it has one
 * @property {string} [error] the words of whoever refused
 */

/** @typedef {{ address: string | null, amountSompi: bigint | null }} Coin one side of a transaction */
/** @typedef {{ accepted: boolean, payload: string | null, inputs: Coin[], outputs: Coin[] }} Indexed `readTransaction` of client.ts */

/**
 * @param {[string, boolean][]} checks what should hold, each with the sentence for when it does not
 * @returns {string[]}
 */
const broken = (checks) => checks.filter(([, holds]) => !holds).map(([failure]) => failure);

/**
 * A forged receipt has to be stopped by the ledger, with its own code: a failure for any other
 * reason (a node that is down, a coin not found) would say nothing about the receipt.
 *
 * @param {Outcome} tampered
 */
function forgeryFailure(tampered) {
  if (tampered.accepted) {
    return `the ledger released the advance on a forged receipt (${tampered.txid})`;
  }
  return tampered.code === RECEIPT_MISMATCH
    ? undefined
    : `the forged receipt failed, but not as a receipt mismatch: ${tampered.error}`;
}

/**
 * @param {{ escrow: { address: string }, receiptHash: string }} run
 * @param {{ anchor: { receiptHash: string, issuerAddress: string } | null, lock: Indexed | null, rebuilt: { receiptHash: string, address: string } }} read
 */
function receiptAloneFailures(run, { anchor, lock, rebuilt }) {
  const funded = lock?.outputs.some((output) => output.address === rebuilt.address) === true;
  return broken([
    ["its file does not hash to the receipt of the run", rebuilt.receiptHash === run.receiptHash],
    ["the address rebuilt from it is not the escrow", rebuilt.address === run.escrow.address],
    ["the anchor does not carry its hash", anchor?.receiptHash === rebuilt.receiptHash],
    [
      "the advance did not leave the address rebuilt from it",
      anchor?.issuerAddress === rebuilt.address,
    ],
    ["the lock did not fund the address rebuilt from it", funded],
  ]).map((failure) => `receipt alone: ${failure}`);
}

/**
 * The advance: the forgery stopped by the ledger, the redirected spend refused by the node on its
 * script and the compliant one accepted and read back (the covenant verdict, on a real receipt),
 * then everything again from the receipt alone.
 *
 * @param {Parameters<typeof receiptAloneFailures>[0] & { escrow: { lockTxid: string, supplierAddress: string, amount: bigint }, payload: string, tampered: Outcome, attempts: import("../proof/verdict.mjs").Attempt[] }} run
 * @param {Parameters<typeof receiptAloneFailures>[1] & { indexed: import("../proof/verdict.mjs").IndexedTransaction | null }} read
 * @returns {string[]}
 */
export function advanceFailures(run, read) {
  const { lockTxid, supplierAddress, amount } = run.escrow;
  const expected = { lockTxid, supplierAddress, advanceSompi: amount, payload: run.payload };
  const forgery = forgeryFailure(run.tampered);
  return [
    ...(forgery === undefined ? [] : [forgery]),
    ...proofFailures(expected, run.attempts, read.indexed),
    ...receiptAloneFailures(run, read),
  ];
}

/**
 * @param {Outcome} early
 * @param {Outcome} late
 */
function refundFailures(early, late) {
  const failures = [];
  if (early.accepted) {
    failures.push(`the node accepted a refund before the deadline (${early.txid})`);
  } else if (early.code !== NODE_REJECTED) {
    failures.push(`the early refund failed, but not on the node's refusal: ${early.error}`);
  }
  if (!late.accepted) {
    failures.push(`the refund was refused after the deadline: ${late.error}`);
  }
  return failures;
}

/**
 * The expiry: the node refused the refund while the chain was before the deadline, accepted it
 * after, and the accepted one gives the whole advance back to the financier and anchors nothing.
 *
 * @param {{ escrow: { address: string, amount: bigint }, early: Outcome, late: Outcome }} run
 * @param {Indexed | null} refund the accepted refund as the indexer shows it
 * @param {string} financierAddress
 * @returns {string[]}
 */
export function expiryFailures(run, refund, financierAddress) {
  const failures = refundFailures(run.early, run.late);
  if (refund === null) {
    return [...failures, "the refund could not be read back as accepted"];
  }
  const [output] = refund.outputs;
  const readBack = broken([
    ["it does not spend the escrow", refund.inputs[0]?.address === run.escrow.address],
    ["it does not have exactly one output", refund.outputs.length === 1],
    ["it does not pay the financier", output?.address === financierAddress],
    ["it does not return the advance", output?.amountSompi === run.escrow.amount],
    ["it carries a payload", (refund.payload ?? "") === ""],
  ]);
  return [...failures, ...readBack.map((failure) => `refund read back: ${failure}`)];
}
