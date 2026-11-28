/**
 * From a decision receipt to its escrow. The ledger (to lock, then to spend) and /verify (to
 * check) must share this one derivation: two of them could drift, and a receipt would then verify
 * against another address than the one that was funded.
 */
import { type DecisionReceipt, Escrow } from "@/domain/entities";
import {
  buildAdvanceCovenant,
  type CovenantSdk,
  testnetAddressScript,
} from "@/financing-ledger/escrow/covenant-script";
import { receiptCommitment } from "@/financing-ledger/receipt";

/**
 * The refund branch of the script counts in DAA score, the chain's own clock, which testnet-10
 * advances ten times per second by design. A calendar deadline is converted at that nominal rate
 * from one point read on chain: the run recorded in docs/proofs.md started at this instant and
 * read this score (its refund deadline, less the 36 000 it added).
 *
 * The conversion must be a pure function of the deadline, or nobody could rebuild the address
 * from the receipt later. The price is precision: the network ran 1.7 % fast on the day of the
 * proof, so the refund opens around the deadline, not at it to the second.
 */
const DAA_CLOCK = {
  network: "testnet-10",
  score: 635_294_034n,
  atMs: BigInt(Date.parse("2026-11-28T11:26:13Z")),
};
const DAA_PER_SECOND = 10n;
const MS_PER_SECOND = 1000n;

interface EscrowTerms {
  /** A Schnorr pay-to-pubkey address: its key signs the advance and the refund. */
  readonly financierAddress: string;
  /** A UTC ISO instant, as in `Escrow.deadline`. */
  readonly deadline: string;
  /** `KASPA_NETWORK`: a network whose clock is unknown gets no deadline, hence no escrow. */
  readonly network: string;
}

/**
 * Another testnet has another DAA score for the same instant: converting with this clock would
 * build a valid script that means another date, so it is refused.
 */
function deadlineDaaScore(deadline: string, network: string): bigint {
  if (network !== DAA_CLOCK.network) {
    throw new Error(
      `No DAA clock is recorded for ${network}: an escrow deadline can only be set on ${DAA_CLOCK.network}.`,
    );
  }
  const atMs = BigInt(Date.parse(Escrow.shape.deadline.parse(deadline)));
  return DAA_CLOCK.score + ((atMs - DAA_CLOCK.atMs) * DAA_PER_SECOND) / MS_PER_SECOND;
}

/**
 * The escrow script and address of a receipt. Everything the script enforces comes from the
 * receipt (the supplier, the amount, and every other byte through the commitment); the terms only
 * add who may sign and until when. Pure: the same receipt and terms always give the same address.
 *
 * The deadline comes back as the DAA score written in the script: a refund must set its lock time
 * to that very number, and converting the instant a second time elsewhere could give another.
 */
export function receiptCovenant(sdk: CovenantSdk, receipt: DecisionReceipt, terms: EscrowTerms) {
  const { supplierAddress, advanceSompi } = receipt.output;
  const deadlineDaa = deadlineDaaScore(terms.deadline, terms.network);
  const covenant = buildAdvanceCovenant(sdk, {
    supplierAddress,
    advanceSompi: BigInt(advanceSompi),
    financierAddress: terms.financierAddress,
    deadlineDaa,
    commitment: receiptCommitment(receipt, testnetAddressScript(sdk, supplierAddress)),
  });
  return { ...covenant, deadlineDaa };
}
