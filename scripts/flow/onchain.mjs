// The chain side of the receipt-bound flow: what the Kaspa ledger is asked, in order, and what it
// or the node answers. A dry run and a real run walk through exactly this code; only the bench
// they are given differs.
//
// The advance goes through the application's workflow. The expiry does not: the workflow sets the
// deadline at the end of the invoice's due date, and a proof cannot wait sixty days, so that
// escrow is locked on the ledger directly with a deadline a few minutes ahead.
import { DecisionReceipt, Escrow } from "../../src/domain/entities.ts";
import { testnetAddressScript } from "../../src/financing-ledger/escrow/covenant-script.ts";
import { buildAdvanceSpend } from "../../src/financing-ledger/escrow/covenant-spend.ts";
import { receiptCovenant } from "../../src/financing-ledger/escrow/receipt-covenant.ts";
import { readTransaction, reasonOf } from "../../src/financing-ledger/kaspa/client.ts";
import { encodeAnchorPayload } from "../../src/financing-ledger/protocol.ts";
import { receiptCommitment, receiptHash } from "../../src/financing-ledger/receipt.ts";
import { NETWORK, awaitEscrowUtxo, readAccepted } from "../proof/chain.mjs";
import { decideDemoCase, demoWorkflow, tamperOneByte } from "./decision.mjs";

/** The sound invoice of the demo: 10 KAS owed by VINCI, so an advance of 9 KAS. */
const ADVANCE_CASE = "nominal";
/**
 * Another sound invoice, because an invoice is financed once, and one that governance approves
 * by itself: funds are only locked on a receipt that grants with no human left to ask. Its
 * advance is locked and never paid.
 */
const EXPIRY_CASE = "second-lot";
/** About three minutes of testnet-10: time to lock and to be refused, not long to wait after. */
const REFUND_DELAY_DAA = 1_800n;
const DEADLINE_STEP_MS = 10_000;
/** A day of steps: beyond that the DAA conversion is not the one this script knows. */
const DEADLINE_STEPS = 8_640;
/** One look per pause, a second apart in a real run: ten minutes for a three-minute deadline. */
const DEADLINE_LOOKS = 600;
const MS_PER_SECOND = 1_000;

/**
 * @typedef {object} Bench what a run works with, the same for a dry run, a real one and a test
 * @property {any} sdk the vendored Kaspa SDK
 * @property {import("../../src/financing-ledger/types.ts").FinancingLedger} ledger the KaspaLedger
 * @property {{ utxosOf(address: string): Promise<any[]>, submit(transaction: any): Promise<string> }} client the node the ledger writes to
 * @property {import("../../src/financing-ledger/kaspa/client.ts").Web} web the indexer
 * @property {{ address: string, key: any }} financier
 * @property {() => Date} now
 * @property {() => Promise<unknown>} pause
 * @property {() => Promise<bigint>} daaScore the node's virtual DAA score, read again at each call
 */

/**
 * What one request got: a transaction id, or the words of whoever refused it. A refusal is a
 * result here, not a failure: half of this flow exists to record them.
 *
 * @param {() => Promise<string>} submit
 */
async function attempt(submit) {
  try {
    return { accepted: true, txid: await submit() };
  } catch (refusal) {
    const code = refusal instanceof Error && "code" in refusal ? refusal.code : undefined;
    return { accepted: false, code, error: reasonOf(refusal) };
  }
}

/**
 * Everything the report states about an escrow, derived from the receipt and the two public terms.
 *
 * @param {Bench} bench
 * @param {import("../../src/domain/entities.ts").DecisionReceipt} receipt
 * @param {string} deadline
 */
function escrowFacts({ sdk, financier }, receipt, deadline) {
  const terms = { financierAddress: financier.address, deadline, network: NETWORK };
  const { script, deadlineDaa } = receiptCovenant(sdk, receipt, terms);
  const supplierScript = testnetAddressScript(sdk, receipt.output.supplierAddress);
  return {
    receiptHash: receiptHash(receipt),
    commitment: receiptCommitment(receipt, supplierScript),
    payload: encodeAnchorPayload(receiptHash(receipt)),
    redeemScript: script,
    deadlineDaa,
  };
}

/**
 * The right receipt, the right script, the right amount and the financier's own signature, but
 * paid to the financier: only the destination breaks the rule, so a refusal is the script's.
 *
 * @param {Bench} bench
 * @param {import("../../src/domain/entities.ts").Escrow} escrow
 * @param {import("../../src/domain/entities.ts").DecisionReceipt} receipt
 */
async function redirectedAdvance(bench, escrow, receipt) {
  const { sdk, client, financier, pause } = bench;
  const { redeemScript, payload } = escrowFacts(bench, receipt, escrow.deadline);
  const spend = {
    escrowUtxo: await awaitEscrowUtxo(client, escrow, pause),
    script: redeemScript,
    toAddress: financier.address,
    amountSompi: escrow.amount,
    payload,
  };
  const transaction = buildAdvanceSpend(sdk, spend, financier.key);
  const planned = {
    label: "wrong destination",
    toAddress: financier.address,
    amountSompi: escrow.amount,
    compliant: false,
    txid: transaction.id,
  };
  return { ...planned, ...(await attempt(() => client.submit(transaction))) };
}

/**
 * The workflow locks and releases in one step, and the proof needs two answers in between: the
 * ledger's to a forged receipt, the node's to a redirected spend. So the workflow is given a
 * ledger that asks for both, then lets the real release through. Its advance calls nothing else.
 *
 * @param {Bench} bench
 * @param {(refusals: { tampered: object, redirected: object }) => void} record
 */
function probingLedger(bench, record) {
  const { ledger } = bench;
  const releaseOn = async (escrow, forged) => (await ledger.releaseAdvance(escrow, forged)).txid;
  return {
    mode: ledger.mode,
    lockFunds: (receipt, deadline) => ledger.lockFunds(receipt, deadline),
    releaseAdvance: async (escrow, receipt) => {
      const tampered = await attempt(() => releaseOn(escrow, tamperOneByte(receipt)));
      record({ tampered, redirected: await redirectedAdvance(bench, escrow, receipt) });
      return ledger.releaseAdvance(escrow, receipt);
    },
  };
}

/**
 * Decision, lock, the two refusals, then the advance, as the application runs them. A refusal of
 * the compliant advance is not caught: the run stops on it, with the node's words.
 *
 * @param {Bench} bench
 */
export async function runAdvance(bench) {
  let refusals;
  const ledger = probingLedger(bench, (recorded) => {
    refusals = recorded;
  });
  const workflow = await demoWorkflow(ledger, bench.now);
  const decided = await decideDemoCase(workflow, ADVANCE_CASE);
  const advanced = await workflow.advance(decided.id);
  const { invoice, receipt, txids } = advanced;
  // Parsed, not assumed: a case is only typed as having an escrow once it is read back.
  const escrow = Escrow.parse(advanced.escrow);
  const advance = {
    label: "compliant advance",
    toAddress: escrow.supplierAddress,
    amountSompi: escrow.amount,
    compliant: true,
    txid: txids.advance,
    accepted: true,
  };
  return {
    demoCase: ADVANCE_CASE,
    invoice,
    receipt,
    escrow,
    ...escrowFacts(bench, receipt, escrow.deadline),
    tampered: refusals.tampered,
    attempts: [refusals.redirected, advance],
  };
}

/**
 * What /verify does: nothing but the published receipt, as text, and the two public terms of its
 * escrow. Whatever the run holds in memory stays out of it.
 *
 * @param {Bench} bench
 * @param {string} receiptText the receipt as JSON
 * @param {string} deadline
 */
function rebuiltFrom({ sdk, financier }, receiptText, deadline) {
  const receipt = DecisionReceipt.parse(JSON.parse(receiptText));
  const terms = { financierAddress: financier.address, deadline, network: NETWORK };
  return {
    receiptHash: receiptHash(receipt),
    address: receiptCovenant(sdk, receipt, terms).p2shAddress,
  };
}

/**
 * The advance as anyone can read it back: the indexer's own record, the anchor the ledger reads
 * in it, the lock, and the address and hash rebuilt from the receipt alone to compare them with.
 *
 * @param {Bench} bench
 * @param {Awaited<ReturnType<typeof runAdvance>>} run
 */
export async function readAdvance(bench, run) {
  const { ledger, web, pause } = bench;
  const { escrow, attempts } = run;
  const advanceTxid = String(attempts.at(-1)?.txid);
  /** @type {import("../proof/verdict.mjs").IndexedTransaction} */
  const indexed = await readAccepted({ fetch: web.fetch, pause }, advanceTxid);
  return {
    indexed,
    anchor: await ledger.readAnchor(advanceTxid),
    lock: await readTransaction(web, escrow.lockTxid),
    rebuilt: rebuiltFrom(bench, JSON.stringify(run.receipt), escrow.deadline),
  };
}

/**
 * The first instant, by steps of ten seconds, whose deadline the script would write at or above
 * the DAA score asked for. The conversion is the ledger's own and is asked, not copied: it counts
 * at a nominal rate while the chain runs a little faster, so "now plus three minutes" could be a
 * score the chain has already passed.
 *
 * @param {bigint} targetDaa
 * @param {number} fromMs
 * @param {(deadline: string) => bigint} daaOf
 */
export function firstDeadlineAt(targetDaa, fromMs, daaOf) {
  const start = Math.ceil(fromMs / MS_PER_SECOND) * MS_PER_SECOND;
  for (let step = 0; step < DEADLINE_STEPS; step += 1) {
    const deadline = new Date(start + step * DEADLINE_STEP_MS).toISOString();
    if (daaOf(deadline) >= targetDaa) {
      return deadline;
    }
  }
  throw new Error(`No deadline within a day reaches DAA score ${targetDaa}.`);
}

/**
 * A lock time is over once the chain is past it. Resolves to the score that was read then.
 *
 * @param {Bench} bench
 * @param {bigint} deadlineDaa
 */
async function chainPast(bench, deadlineDaa) {
  for (let look = 0; look < DEADLINE_LOOKS; look += 1) {
    const score = await bench.daaScore();
    if (score > deadlineDaa) {
      return score;
    }
    await bench.pause();
  }
  throw new Error(`The chain did not pass DAA score ${deadlineDaa}: the refund was not tried.`);
}

/**
 * Funds locked on a receipt and never advanced: the refund is asked once too early, to record
 * the node's refusal, then again once the chain is past the deadline the script holds.
 *
 * @param {Bench} bench
 */
export async function runExpiry(bench) {
  const { ledger } = bench;
  const decided = await decideDemoCase(await demoWorkflow(ledger, bench.now), EXPIRY_CASE);
  const { invoice, receipt } = decided;
  const deadline = firstDeadlineAt(
    (await bench.daaScore()) + REFUND_DELAY_DAA,
    bench.now().getTime(),
    (candidate) => escrowFacts(bench, receipt, candidate).deadlineDaa,
  );
  const escrow = await ledger.lockFunds(receipt, deadline);
  const refund = async () => (await ledger.expire(escrow, receipt)).txid;
  const facts = escrowFacts(bench, receipt, deadline);
  const early = { daaScore: await bench.daaScore(), ...(await attempt(refund)) };
  const late = { daaScore: await chainPast(bench, facts.deadlineDaa), ...(await attempt(refund)) };
  return { demoCase: EXPIRY_CASE, invoice, receipt, escrow, ...facts, early, late };
}

/**
 * The refund as the indexer shows it once accepted, or null when the node never accepted one.
 *
 * @param {Bench} bench
 * @param {{ late: { accepted: boolean, txid?: string } }} run what `runExpiry` returned
 */
export async function readRefund({ web, pause }, run) {
  if (!run.late.accepted) {
    return null;
  }
  await readAccepted({ fetch: web.fetch, pause }, run.late.txid);
  return readTransaction(web, run.late.txid);
}
