import { z } from "zod";

import { type DecisionReceipt, Escrow } from "@/domain/entities";
import type { EscrowMode } from "@/domain/enums";
import { decodeAnchorPayload, encodeAnchorPayload } from "@/financing-ledger/protocol";
import {
  canonicalJson,
  receiptCommitment,
  receiptHash,
  sha256Hex,
} from "@/financing-ledger/receipt";
import { checkSpend, type Payment, type Spend } from "@/financing-ledger/spend-rules";
import type { Anchor, FinancingLedger, RepaymentSplit, TxRef } from "@/financing-ledger/types";

/** Mock only: stands for the financier's wallet, which funds every escrow and signs the advance. */
export const MOCK_FINANCIER_ADDRESS = "kaspatest:mockfinancier";

// "payload", never "covenant" (rule 7): no script enforces anything here. The spend rules are
// applied by this application code and the receipt hash is recorded as an AIA1 payload, which is
// exactly what the payload fallback is. The UI shows this next to the ledger mode "mock".
const MOCK_ESCROW_MODE: EscrowMode = "payload";

const NO_PAYLOAD = "";

export const EscrowState = z.enum(["locked", "advanced", "repaid", "expired"]);
type EscrowState = z.infer<typeof EscrowState>;

/** Funds leave an escrow once: what each spend needs the escrow to be, and what it leaves. */
const STEPS: Record<Spend["kind"], { from: EscrowState; to: EscrowState }> = {
  advance: { from: "locked", to: "advanced" },
  repay: { from: "advanced", to: "repaid" },
  expire: { from: "locked", to: "expired" },
};

export interface Account {
  readonly escrow: Escrow;
  readonly state: EscrowState;
}

export interface MockTransaction {
  readonly payments: readonly Payment[];
  /** Hex, as a Kaspa transaction carries it. */
  readonly payload: string;
  readonly at: string;
}

/**
 * Where the mock keeps what a chain would keep: its escrows and its transactions. Kept outside
 * the process, so the offline demo still finds after a restart the funds it locked before.
 */
export interface MockBook {
  /** Records a new escrow with its funding. False, and nothing recorded, if it is already funded. */
  fund(escrow: Escrow, lock: MockTransaction): Promise<boolean>;
  account(address: string): Promise<Account | undefined>;
  /** The escrow moves to its new state with the transaction that spent it, both or neither. */
  settle(address: string, state: EscrowState, txid: string, spent: MockTransaction): Promise<void>;
  transaction(txid: string): Promise<MockTransaction | undefined>;
}

/**
 * Mock only. On Kaspa the supplier script is the scriptPublicKey the SDK derives from the address.
 * The mock loads no SDK and only needs bytes that are stable for an address, so it hashes it.
 */
function mockSupplierScript(address: string): string {
  return sha256Hex(address);
}

/**
 * No receipt, no address: the only way to an escrow address is the commitment of a receipt, as
 * with the covenant script. The "mockescrow" marker keeps it from passing for a P2SH address.
 */
function mockEscrowAddress(receipt: DecisionReceipt): string {
  const script = mockSupplierScript(receipt.output.supplierAddress);
  return `kaspatest:mockescrow${receiptCommitment(receipt, script)}`;
}

/**
 * As on chain, an id is the hash of what the transaction does. The clock stays out of it, so the
 * same flow replays to the same ids; an escrow allows each kind once, so two never collide.
 */
function txidOf(
  kind: string,
  escrowAddress: string,
  payments: readonly Payment[],
  payload: string,
): string {
  const paid = payments.map(({ to, sompi }) => ({ to, sompi: sompi.toString() }));
  return sha256Hex(canonicalJson({ kind, escrow: escrowAddress, payments: paid, payload }));
}

function refused(kind: Spend["kind"], why: string): Error {
  return new Error(`Spend refused (${kind}): ${why}.`);
}

/**
 * Whom and how much a spend pays is judged by checkSpend; this binds every other byte of the
 * receipt. On Kaspa the same holds for both branches of the script: neither can be spent
 * without the script, which only the receipt rebuilds.
 */
function assertCommitsTo(escrow: Escrow, receipt: DecisionReceipt, kind: Spend["kind"]): void {
  if (mockEscrowAddress(receipt) !== escrow.address) {
    throw refused(kind, "the escrow address does not commit to this receipt");
  }
}

/**
 * The ledger of the tests and of the offline demo: no network, no global state, time read from an
 * injected clock and its state kept in the injected book. It has no spend rule of its own: every
 * spend is judged by checkSpend.
 */
export class MockLedger implements FinancingLedger {
  readonly mode = "mock";
  readonly escrowMode = MOCK_ESCROW_MODE;
  private readonly now: () => Date;
  private readonly book: MockBook;

  constructor(now: () => Date, book: MockBook) {
    this.now = now;
    this.book = book;
  }

  async lockFunds(receipt: DecisionReceipt, deadline: string): Promise<Escrow> {
    if (receipt.output.decision !== "grant") {
      throw new Error("Lock refused: the receipt records a refusal.");
    }
    const address = mockEscrowAddress(receipt);
    const funding = [{ to: address, sompi: BigInt(receipt.output.advanceSompi) }];
    const lockTxid = txidOf("lock", address, funding, NO_PAYLOAD);
    // Parsed before anything is recorded: a zero amount or a malformed deadline locks nothing.
    const escrow = Escrow.parse({
      mode: this.escrowMode,
      address,
      lockTxid,
      amount: receipt.output.advanceSompi,
      supplierAddress: receipt.output.supplierAddress,
      deadline,
    });
    const lock = { payments: funding, payload: NO_PAYLOAD, at: this.now().toISOString() };
    if (!(await this.book.fund(escrow, lock))) {
      throw new Error(`Lock refused: escrow ${address} is already funded.`);
    }
    return escrow;
  }

  async releaseAdvance(escrow: Escrow, receipt: DecisionReceipt): Promise<TxRef> {
    const paid = { to: receipt.output.supplierAddress, sompi: BigInt(receipt.output.advanceSompi) };
    const spend: Spend = { kind: "advance", payments: [paid], now: this.now() };
    const account = await this.judge(escrow.address, spend);
    assertCommitsTo(escrow, receipt, spend.kind);
    return this.settle(account, spend, encodeAnchorPayload(receiptHash(receipt)));
  }

  async repay(escrow: Escrow, split: RepaymentSplit): Promise<TxRef> {
    const payments = [
      { to: MOCK_FINANCIER_ADDRESS, sompi: split.financierSompi },
      { to: escrow.supplierAddress, sompi: split.supplierSompi },
    ];
    const spend: Spend = { kind: "repay", payments, now: this.now() };
    return this.settle(await this.judge(escrow.address, spend), spend, NO_PAYLOAD);
  }

  async expire(escrow: Escrow, receipt: DecisionReceipt): Promise<TxRef> {
    const refund = { to: MOCK_FINANCIER_ADDRESS, sompi: escrow.amount };
    const spend: Spend = { kind: "expire", payments: [refund], now: this.now() };
    const account = await this.judge(escrow.address, spend);
    assertCommitsTo(escrow, receipt, spend.kind);
    return this.settle(account, spend, NO_PAYLOAD);
  }

  async readAnchor(txid: string): Promise<Anchor | null> {
    const transaction = await this.book.transaction(txid);
    const receiptHash = decodeAnchorPayload(transaction?.payload ?? NO_PAYLOAD);
    if (transaction === undefined || receiptHash === null) {
      return null;
    }
    return { txid, receiptHash, issuerAddress: MOCK_FINANCIER_ADDRESS, anchoredAt: transaction.at };
  }

  /** The mock has no clock in its script, so the deadline plays no part in the address. */
  escrowAddress(receipt: DecisionReceipt): string {
    return mockEscrowAddress(receipt);
  }

  async readPayments(txid: string): Promise<readonly Payment[] | null> {
    return (await this.book.transaction(txid))?.payments ?? null;
  }

  /**
   * A spend is what the caller proposes; it is judged against the terms recorded at lock, as a
   * script fixes them on chain. An escrow object edited by the caller therefore changes nothing.
   */
  private async judge(address: string, spend: Spend): Promise<Account> {
    const account = await this.book.account(address);
    if (account === undefined) {
      throw refused(spend.kind, `no funds are locked at ${address}`);
    }
    const verdict = checkSpend(account.escrow, MOCK_FINANCIER_ADDRESS, spend);
    if (!verdict.accepted) {
      throw refused(spend.kind, verdict.reason);
    }
    const { from } = STEPS[spend.kind];
    if (account.state !== from) {
      throw refused(spend.kind, `the escrow is ${account.state}, not ${from}`);
    }
    return account;
  }

  private async settle(account: Account, spend: Spend, payload: string): Promise<TxRef> {
    const { address } = account.escrow;
    const txid = txidOf(spend.kind, address, spend.payments, payload);
    const spent = { payments: spend.payments, payload, at: spend.now.toISOString() };
    await this.book.settle(address, STEPS[spend.kind].to, txid, spent);
    return { txid };
  }
}
