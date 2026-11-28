import { z } from "zod";

import { CaseStatus, Decision, DecisionSource, EscrowMode } from "@/domain/enums";

const Text = z.string().min(1);

/** SHA-256 digests and Kaspa transaction ids share one shape: 32 bytes in lower-case hex. */
export const Hash32 = z.string().regex(/^[0-9a-f]{64}$/, "Expected 32 bytes in lower-case hex.");

/** A SIREN names a legal entity and is public, so it may travel in clear (rule 4). */
export const Siren = z.string().regex(/^\d{9}$/, "A SIREN is exactly 9 digits.");

/** Rule 5 applied to data: no mainnet address can enter a case. The SDK checks the checksum. */
export const TestnetAddress = z
  .string()
  .regex(/^kaspatest:[a-z0-9]+$/, "Kaspa testnet addresses only.");

/** JSON and JCS (RFC 8785) cannot carry a bigint, so sompi travel as a canonical decimal string. */
const SompiString = z.string().regex(/^(0|[1-9]\d*)$/, "Sompi are a canonical decimal string.");

// Not z.coerce.bigint(): it would read "" as 0n, true as 1n, hex, and JS numbers that have already
// lost sompi above 2^53. Only a bigint in memory or a decimal string is accepted.
const SompiValue = z.union([z.bigint(), SompiString.transform((digits) => BigInt(digits))]);

export const Sompi = SompiValue.refine((sompi) => sompi > 0n, "An amount is strictly positive.");

/** What is left to pay someone, which may be nothing: the supplier's balance of a repayment. */
export const Balance = SompiValue.refine((sompi) => sompi >= 0n, "A balance is never negative.");

export const Score = z.int().min(0).max(100);

/** Rates and fees are whole basis points (1 bp = 0.01 %), so no ratio is ever a float. */
export const Bps = z.int().min(0).max(10_000);

/** (supplierSiren, number, debtorSiren) identifies an invoice: no second id to keep in sync. */
export const Invoice = z.object({
  number: Text,
  supplierSiren: Siren,
  debtorSiren: Siren,
  supplierAddress: TestnetAddress,
  amount: Sompi,
  dueDate: z.iso.date(),
});
export type Invoice = z.infer<typeof Invoice>;

/**
 * The model's sentences, bounded: they go into an anchored receipt, so an answer padded with a
 * page of injected text is refused as invalid output instead of being carried there.
 */
const ModelReasons = z.array(Text.max(400)).max(10);

/** The model output, a proposal only: governance caps the rate and sets the advance (rule 1). */
export const RiskAssessment = z.object({
  decision: Decision,
  score: Score,
  advanceRateBps: Bps,
  reasons: ModelReasons,
  findings: z.array(
    z.object({
      fact: Text,
      sourceUrl: z.httpUrl(),
      date: z.iso.date(),
      severity: z.enum(["low", "medium", "high"]),
    }),
  ),
  suspiciousContent: z.boolean(),
});
export type RiskAssessment = z.infer<typeof RiskAssessment>;

/**
 * What a research source gives the risk agent: a statement, where it can be checked, and its date.
 * It has the shape of a finding without its severity, so the model can cite it as it is. A
 * schema, because cached facts are read back from a file. It sits next to the finding it is
 * derived from: it is an input of every case, whichever source produced it.
 */
export const ResearchFact = RiskAssessment.shape.findings.element.omit({ severity: true });
export type ResearchFact = z.infer<typeof ResearchFact>;

/**
 * Part of the hashed inputs of a receipt (inputHash), not of the receipt: it pins the facts the
 * model read, and their sources.
 */
export const ResearchTrace = z.object({
  engine: z.literal("vane"),
  mode: z.enum(["live", "cache"]),
  sourcesHash: Hash32,
  queriedAt: z.iso.datetime(),
});
export type ResearchTrace = z.infer<typeof ResearchTrace>;

/** What every version of a receipt holds the same way: who decided, on what, when, at what cost. */
const receiptHead = {
  caseId: Text,
  seq: z.int().min(0),
  prevReceiptHash: Hash32,
  timestamp: z.iso.datetime(),
  clientRef: z.string().regex(/^hmac:[0-9a-f]{64}$/, "The client is referenced by HMAC only."),
  inputHash: Hash32,
  model: z.strictObject({ provider: Text, name: Text, promptHash: Hash32, policyHash: Hash32 }),
  source: DecisionSource,
  usage: z.strictObject({
    inputTokens: z.int().min(0),
    outputTokens: z.int().min(0),
    costMicroUsd: z.int().min(0),
  }),
};

/** What was decided: the only part of a receipt a covenant and a ledger read. */
const decided = {
  decision: Decision,
  score: Score,
  advanceSompi: SompiString,
  supplierAddress: TestnetAddress,
};

/**
 * The first version, with the model's sentences and governance's in one list: a reader could not
 * tell a document's words from a rule. It is no longer issued, and still read, so that the
 * receipts already anchored on testnet keep verifying.
 */
const DecisionReceiptV1 = z.strictObject({
  schema: z.literal("nrna/1"),
  ...receiptHead,
  output: z.strictObject({ ...decided, reasons: z.array(Text) }),
});

/**
 * The receipt this code issues. The model's reasons are claims, kept as it wrote them, which may
 * quote whatever the document or a web page made it say; governance's reasons are the rules that
 * decided, and there is always one.
 */
export const CurrentReceipt = z.strictObject({
  schema: z.literal("nrna/2"),
  ...receiptHead,
  output: z.strictObject({
    ...decided,
    modelReasons: ModelReasons,
    governanceReasons: z.array(Text).min(1),
  }),
});
export type CurrentReceipt = z.infer<typeof CurrentReceipt>;

/**
 * Any receipt that can be verified, whatever its version. Strict at every level: an unknown field
 * would be dropped before hashing, so a padded receipt would still verify. Every value is
 * JSON-native, so the receipt can be canonicalised as it is. The first receipt of a case points
 * to 32 zero bytes, so the binary commitment stays fixed-width.
 */
export const DecisionReceipt = z.discriminatedUnion("schema", [DecisionReceiptV1, CurrentReceipt]);
export type DecisionReceipt = z.infer<typeof DecisionReceipt>;

/**
 * Carries the amount, the destination and the deadline so a ledger can rebuild the spending
 * conditions from the escrow alone. The deadline is a UTC instant: each ledger maps it to its own
 * lock-time unit.
 */
export const Escrow = z.object({
  mode: EscrowMode,
  address: TestnetAddress,
  lockTxid: Hash32,
  amount: Sompi,
  supplierAddress: TestnetAddress,
  deadline: z.iso.datetime(),
});
export type Escrow = z.infer<typeof Escrow>;

/** 16 random bytes: what keeps an inputHash over public data from being guessed. */
export const Salt = z.string().regex(/^[0-9a-f]{32}$/, "A salt is 16 bytes in lower-case hex.");

/**
 * What inputHash covers besides the invoice. It stays off chain, with the case: the hash can be
 * rebuilt from a stored case, and /verify does not recompute it. The document is kept as its hash
 * only: its text may name people (rule 4).
 */
export const CaseInputs = z.object({
  documentHash: Hash32,
  research: ResearchTrace,
  salt: Salt,
});
export type CaseInputs = z.infer<typeof CaseInputs>;

export const FinancingCase = z.object({
  id: Text,
  invoice: Invoice,
  status: CaseStatus,
  /** The decision in force: the only receipt funds may be locked or released on. */
  receipt: CurrentReceipt.optional(),
  /**
   * The receipts it replaced, oldest first. A human decision chains a new receipt and never edits
   * one, so with `receipt` this is the whole chain of the case.
   */
  previousReceipts: z.array(CurrentReceipt).default([]),
  inputs: CaseInputs.optional(),
  /**
   * What the model proposed, as it came, before governance: the receipt only holds what was
   * decided. Kept off chain so a case can show the proposal next to the cap, and what it cited.
   */
  proposal: RiskAssessment.optional(),
  escrow: Escrow.optional(),
  /**
   * How governance split what the debtor paid. The repayment transaction need not show it (on
   * Kaspa only the supplier's balance moves), so a repaid case keeps it to say who received what.
   * The supplier's balance is zero when the debtor paid exactly what the financier was owed.
   */
  repayment: z
    .object({
      financierSompi: Sompi,
      supplierSompi: Balance,
    })
    .optional(),
  txids: z.object({
    advance: Hash32.optional(),
    repayment: Hash32.optional(),
    expiry: Hash32.optional(),
  }),
});
export type FinancingCase = z.infer<typeof FinancingCase>;
