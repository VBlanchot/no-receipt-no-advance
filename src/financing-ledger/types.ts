import type { DecisionReceipt, Escrow } from "@/domain/entities";
import type { EscrowMode } from "@/domain/enums";
import type { Env } from "@/infrastructure/config/env";

export interface TxRef {
  readonly txid: string;
}

/** The application decides the split (stake and fee, then the balance); the ledger only pays it. */
export interface RepaymentSplit {
  readonly financierSompi: bigint;
  readonly supplierSompi: bigint;
}

/** What a transaction proves on chain about a receipt, read back to verify it. */
export interface Anchor {
  readonly txid: string;
  readonly receiptHash: string;
  readonly issuerAddress: string;
  readonly anchoredAt: string;
}

export interface FinancingLedger {
  /** The backend selected by LEDGER, so the UI can always show which one is active (rule 7). */
  readonly mode: Env["LEDGER"];
  /**
   * How this ledger guards an advance, known before any fund is locked: a case shows it from its
   * first answer, and it is the mode of every escrow the ledger returns (rule 7).
   */
  readonly escrowMode: EscrowMode;
  /**
   * No receipt, no address: the escrow is a commitment to the receipt, which already holds the
   * case, the capped amount and the supplier. Taking (caseId, amount) instead would let funds be
   * locked with no decision behind them. The deadline is a UTC ISO instant.
   */
  lockFunds(receipt: DecisionReceipt, deadline: string): Promise<Escrow>;
  releaseAdvance(escrow: Escrow, receipt: DecisionReceipt): Promise<TxRef>;
  repay(escrow: Escrow, split: RepaymentSplit): Promise<TxRef>;
  expire(escrow: Escrow): Promise<TxRef>;
  readAnchor(txid: string): Promise<Anchor | null>;
}
