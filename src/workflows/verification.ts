/**
 * What /verify answers about a receipt someone hands over: one named check per thing the receipt
 * can be held to, each with what was found, so a reader sees which link holds and which breaks.
 *
 * Nothing is trusted from the receipt but its bytes. Its hash is recomputed, its escrow address
 * is rebuilt from it alone, and both are compared with what the case recorded and with what the
 * ledger shows. Every detail names public things only: hashes, addresses, transaction ids.
 */
import { DecisionReceipt } from "@/domain/entities";
import { receiptHash, verifyReceipt } from "@/financing-ledger/receipt";
import type { Payment } from "@/financing-ledger/spend-rules";
import type { Anchor, FinancingLedger } from "@/financing-ledger/types";
import { chainLink } from "@/workflows/chain-link";
import type { DecidedCase } from "@/workflows/decision";

export interface Check {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

/** What is handed to /verify. The receipt is taken as it comes: it may not be one. */
export interface Claim {
  readonly receipt: unknown;
  /** The hash its holder was given, when they have one. */
  readonly expectedHash?: string | undefined;
  /** The transaction said to anchor it. Without one, the advance on record is read. */
  readonly txid?: string | undefined;
}

export interface Records {
  readonly ledger: Pick<FinancingLedger, "mode" | "readAnchor" | "escrowAddress" | "readPayments">;
  /** The cases kept off chain: the escrow deadline and the transaction ids live there. */
  readonly findCase: (caseId: string) => Promise<DecidedCase | undefined>;
}

const SCHEMA = "receipt-schema";
const HASH = "receipt-hash";
const CHAIN = "chain-link";
const ANCHOR = "anchor";
const DATE = "anchor-date";
const ANCHOR_CHECKS = [ANCHOR, DATE];
const ADDRESS = "escrow-address";
const FUNDED = "escrow-funded";
const PAID = "advance-paid";
const ESCROW_CHECKS = [ADDRESS, FUNDED, PAID];

function check(name: string, ok: boolean, detail: string): Check {
  return { name, ok, detail };
}

/** A check that could not even be run has failed: an unverified link is never shown as sound. */
function allFailed(names: readonly string[], detail: string): Check[] {
  return names.map((name) => check(name, false, detail));
}

/** A hash the receipt has to reproduce, and whether it does. */
interface Reference {
  readonly label: string;
  readonly matches: boolean;
}

function expectedReference(claim: Claim, receipt: DecisionReceipt): Reference[] {
  const { expectedHash } = claim;
  return expectedHash === undefined
    ? []
    : [{ label: "the expected hash", matches: verifyReceipt(receipt, expectedHash) }];
}

/** Every receipt a case issued, oldest first. None for a case that is not on record. */
function chainOf(onRecord?: DecidedCase): DecisionReceipt[] {
  return onRecord === undefined ? [] : [...onRecord.previousReceipts, onRecord.receipt];
}

/** A case on record that holds no receipt under that sequence number does not match either. */
function recordedReference(receipt: DecisionReceipt, onRecord?: DecidedCase): Reference[] {
  if (onRecord === undefined) {
    return [];
  }
  const recorded = chainOf(onRecord).find(({ seq }) => seq === receipt.seq);
  const matches = recorded !== undefined && verifyReceipt(receipt, receiptHash(recorded));
  return [{ label: `the hash of receipt ${receipt.seq} on record for its case`, matches }];
}

/**
 * The recomputed hash has to equal every reference there is: the one the holder was given, and
 * the one of the receipt the case recorded under the same sequence number. With no reference at
 * all the check fails: a hash that matches nothing proves nothing.
 */
function hashCheck(claim: Claim, receipt: DecisionReceipt, onRecord?: DecidedCase): Check {
  const recomputed = `Recomputed ${receiptHash(receipt)}`;
  const references = [
    ...expectedReference(claim, receipt),
    ...recordedReference(receipt, onRecord),
  ];
  const broken = references.filter(({ matches }) => !matches);
  if (references.length === 0) {
    return check(
      HASH,
      false,
      `${recomputed}: no expected hash was given and case ${receipt.caseId} is not on record here, so nothing confirms it.`,
    );
  }
  const labels = (broken.length === 0 ? references : broken).map(({ label }) => label);
  return broken.length === 0
    ? check(HASH, true, `${recomputed}: it is ${labels.join(" and ")}.`)
    : check(HASH, false, `${recomputed}: it is not ${labels.join(" nor ")}.`);
}

function chainCheck(receipt: DecisionReceipt, onRecord?: DecidedCase): Check {
  const { ok, detail } = chainLink(receipt, chainOf(onRecord));
  return check(CHAIN, ok, detail);
}

/**
 * The advance is what a receipt allows, so the ledger cannot date it before the receipt was
 * issued. The date of an anchor that is another receipt's says nothing about this one.
 */
function dateCheck(receipt: DecisionReceipt, anchor: Anchor, anchorsIt: boolean): Check {
  if (!anchorsIt) {
    return check(
      DATE,
      false,
      `Transaction ${anchor.txid} does not anchor this receipt: its date says nothing about it.`,
    );
  }
  const ok = Date.parse(anchor.anchoredAt) >= Date.parse(receipt.timestamp);
  return check(
    DATE,
    ok,
    `Anchored ${anchor.anchoredAt}, ${ok ? "not before" : "before"} the receipt was issued (${receipt.timestamp}).`,
  );
}

/** Null when the ledger refuses to derive one: a refusal, an amount or an address it rejects. */
function addressFrom(
  ledger: Records["ledger"],
  receipt: DecisionReceipt,
  deadline: string,
): string | null {
  try {
    return ledger.escrowAddress(receipt, deadline);
  } catch {
    return null;
  }
}

/**
 * Anyone can write the hash of a receipt in a transaction of their own. Where a script guards the
 * advance, an anchor only counts when its funds came from the escrow rebuilt from this receipt. A
 * payload escrow has no script at its address, so its anchor is held to the hash alone.
 */
function issuerCheck(
  ledger: Records["ledger"],
  receipt: DecisionReceipt,
  anchor: Anchor,
  escrow: DecidedCase["escrow"],
): Pick<Check, "ok" | "detail"> {
  if (escrow?.mode !== "covenant") {
    return { ok: true, detail: "" };
  }
  const ok = anchor.issuerAddress === addressFrom(ledger, receipt, escrow.deadline);
  return {
    ok,
    detail: ` Its funds came from ${anchor.issuerAddress}, ${ok ? "the escrow this receipt gives" : "not the escrow this receipt gives"}.`,
  };
}

async function anchorChecks(
  ledger: Records["ledger"],
  receipt: DecisionReceipt,
  txid: string | undefined,
  escrow: DecidedCase["escrow"],
): Promise<Check[]> {
  if (txid === undefined) {
    return allFailed(ANCHOR_CHECKS, "No transaction was given and no advance is on record.");
  }
  const anchor = await ledger.readAnchor(txid);
  if (anchor === null) {
    return allFailed(
      ANCHOR_CHECKS,
      `Transaction ${txid} anchors no receipt on the ${ledger.mode} ledger.`,
    );
  }
  const hashed = verifyReceipt(receipt, anchor.receiptHash);
  const issuer = issuerCheck(ledger, receipt, anchor, escrow);
  const ok = hashed && issuer.ok;
  return [
    check(
      ANCHOR,
      ok,
      `Transaction ${txid} anchors ${anchor.receiptHash} on the ${ledger.mode} ledger since ${anchor.anchoredAt}: ${hashed ? "the hash of this receipt" : "not the hash of this receipt"}.${issuer.detail}`,
    ),
    dateCheck(receipt, anchor, ok),
  ];
}

/** A payment the ledger has to show. `orMore`: the coin may hold more than what is owed. */
interface ExpectedPayment extends Payment {
  readonly orMore: boolean;
}

function wasPaid(payments: readonly Payment[], expected: ExpectedPayment): boolean {
  return payments.some(
    ({ to, sompi }) =>
      to === expected.to && (expected.orMore ? sompi >= expected.sompi : sompi === expected.sompi),
  );
}

async function paymentCheck(
  ledger: Records["ledger"],
  name: string,
  txid: string | undefined,
  expected: ExpectedPayment,
): Promise<Check> {
  if (txid === undefined) {
    return check(name, false, "No such transaction is on record for this case.");
  }
  const payments = await ledger.readPayments(txid);
  if (payments === null) {
    return check(name, false, `The ${ledger.mode} ledger does not show transaction ${txid}.`);
  }
  const ok = wasPaid(payments, expected);
  const amount = `${expected.orMore ? "at least " : ""}${expected.sompi} sompi`;
  return check(
    name,
    ok,
    `Transaction ${txid} ${ok ? "paid" : "did not pay"} ${amount} to ${expected.to} on the ${ledger.mode} ledger.`,
  );
}

/**
 * The address is rebuilt from the receipt handed over, never read from the record, then held to
 * the record and to the ledger. The lock is checked at that rebuilt address, so a receipt changed
 * by one character finds no funds behind it. The lock may hold more than the advance (on Kaspa, a
 * fee margin); the advance itself is the receipt amount to the sompi.
 */
async function escrowChecks(
  ledger: Records["ledger"],
  receipt: DecisionReceipt,
  onRecord?: DecidedCase,
): Promise<Check[]> {
  const escrow = onRecord?.escrow;
  if (onRecord === undefined || escrow === undefined) {
    const why = onRecord === undefined ? "is not on record here" : "has no funds locked";
    return allFailed(ESCROW_CHECKS, `Case ${receipt.caseId} ${why}.`);
  }
  const address = addressFrom(ledger, receipt, escrow.deadline);
  if (address === null) {
    return allFailed(ESCROW_CHECKS, `This receipt gives no escrow on the ${ledger.mode} ledger.`);
  }
  const sompi = BigInt(receipt.output.advanceSompi);
  const { supplierAddress } = receipt.output;
  return [
    check(
      ADDRESS,
      address === escrow.address,
      `The receipt gives ${address}; the ${escrow.mode} escrow on record is ${escrow.address}.`,
    ),
    await paymentCheck(ledger, FUNDED, escrow.lockTxid, { to: address, sompi, orMore: true }),
    await paymentCheck(ledger, PAID, onRecord.txids.advance, {
      to: supplierAddress,
      sompi,
      orMore: false,
    }),
  ];
}

/**
 * Every check is always answered, in the same order, so a page can show each one as kept or
 * broken. What is not a receipt fails them all: nothing can be said of it.
 */
export async function checkReceipt(records: Records, claim: Claim): Promise<Check[]> {
  const parsed = DecisionReceipt.safeParse(claim.receipt);
  if (!parsed.success) {
    const detail = "This is not a valid decision receipt (nrna/1 or nrna/2).";
    return allFailed([SCHEMA, HASH, CHAIN, ...ANCHOR_CHECKS, ...ESCROW_CHECKS], detail);
  }
  const receipt = parsed.data;
  const onRecord = await records.findCase(receipt.caseId);
  return [
    check(SCHEMA, true, `A valid ${receipt.schema} decision receipt.`),
    hashCheck(claim, receipt, onRecord),
    chainCheck(receipt, onRecord),
    ...(await anchorChecks(
      records.ledger,
      receipt,
      claim.txid ?? onRecord?.txids.advance,
      onRecord?.escrow,
    )),
    ...(await escrowChecks(records.ledger, receipt, onRecord)),
  ];
}
