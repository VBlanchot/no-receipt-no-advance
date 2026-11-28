/**
 * The FinancingLedger that writes to Kaspa. Thin on purpose: the script is built in escrow/, the
 * node and the indexer are spoken to by client.ts, and this file only puts the steps in order.
 *
 * What each operation is on chain (docs/adr/0002-kaspa-ledger-on-chain.md):
 * - lockFunds       the financier pays the advance, plus a fee margin, to the receipt's escrow
 * - releaseAdvance  that coin leaves through the covenant: one output, the advance, the supplier
 * - repay           the financier remits the supplier's balance, as an ordinary payment
 * - expire          past the deadline, that coin goes back to the financier by the refund branch
 * - readAnchor      the transaction is read back from the public indexer, like anyone would
 */
import type { DecisionReceipt, Escrow } from "@/domain/entities";
import type { CovenantSdk } from "@/financing-ledger/escrow/covenant-script";
import {
  buildAdvanceSpend,
  buildRefundSpend,
  type EscrowUtxo,
  type SdkPrivateKey,
  type SdkTransaction,
  type SpendSdk,
} from "@/financing-ledger/escrow/covenant-spend";
import { receiptCovenant } from "@/financing-ledger/escrow/receipt-covenant";
import {
  type IndexedTransaction,
  type KaspaClient,
  readTransaction,
  reasonOf,
  type Web,
} from "@/financing-ledger/kaspa/client";
import { decodeAnchorPayload, encodeAnchorPayload } from "@/financing-ledger/protocol";
import { receiptHash } from "@/financing-ledger/receipt";
import type { Payment } from "@/financing-ledger/spend-rules";
import type { Anchor, FinancingLedger, RepaymentSplit, TxRef } from "@/financing-ledger/types";
import type { Env } from "@/infrastructure/config/env";

/**
 * The script fixes the single output of the advance, so its fee can only be what is locked above
 * the advance. This margin paid for the spend proven in docs/proofs.md; anything more would be
 * a gift to the miner. The proof script locks with this very constant.
 */
export const FEE_MARGIN_SOMPI = 300_000n;
/** The wallet's generator works out the fee of an ordinary payment by itself. */
const NO_PRIORITY_FEE = 0n;
/** A testnet-10 block takes a tenth of a second; the node's UTXO index follows within about one. */
const LOCK_READS = 10;
const LOCK_READ_PAUSE_MS = 1_000;
const NO_PAYLOAD = "";

type KaspaLedgerErrorCode =
  /** Funds were asked for a receipt that records a refusal. */
  | "RECEIPT_NOT_GRANTED"
  /** The receipt does not rebuild the address of the escrow: it is not the one that was funded. */
  | "RECEIPT_MISMATCH"
  /** The node shows no coin left by the lock at the escrow address. */
  | "ESCROW_UNFUNDED"
  /** The financier's wallet could not build the payment: not enough funds, or an amount too small. */
  | "PAYMENT_NOT_BUILT";

/**
 * What this ledger refuses by itself, always before anything is submitted. What the network
 * answered, or failed to answer, stays a `KaspaClientError`.
 */
export class KaspaLedgerError extends Error {
  readonly code: KaspaLedgerErrorCode;

  constructor(code: KaspaLedgerErrorCode, message: string) {
    super(message);
    this.name = "KaspaLedgerError";
    this.code = code;
  }
}

// The part of the vendored Kaspa WASM SDK this module calls itself. Each signature is copied
// from vendor/kaspa-wasm/kaspa.d.ts (rusty-kaspa v2.0.1), narrowed to the argument types used.

/** d.ts:6190 `class PrivateKey`, with d.ts:6198 `toAddress(network: NetworkType | NetworkId | string): Address;` */
export interface FinancierKey extends SdkPrivateKey {
  toAddress(network: string): { toString(): string };
}

/** d.ts:6029 `class PendingTransaction` */
interface SdkPendingTransaction<Tx, Key> {
  /** d.ts:6081 `sign(js_value: (PrivateKey | HexString | Uint8Array)[], check_fully_signed?: boolean | null): void;` */
  sign(keys: Key[]): void;
  /** d.ts:6108 `readonly transaction: Transaction;` */
  readonly transaction: Tx;
}

interface WalletSdk<Tx, Utxo, Key> {
  /**
   * d.ts:168 `createTransactions(settings: IGeneratorSettingsObject): Promise<ICreateTransactions>;`
   * with, from d.ts:4765, `outputs: PaymentOutput | IPaymentOutput[]`, `changeAddress: Address |
   * string`, `priorityFee?: IFees | bigint`, `entries: IUtxoEntry[] | UtxoEntryReference[] |
   * UtxoContext`, `networkId?: NetworkId | string` (required when entries is an array), and from
   * d.ts:2462 `{ transactions: PendingTransaction[] }`. The wallet's generator: it picks the
   * coins, adds the change output and the fee, and throws a bare string when it cannot.
   */
  createTransactions(settings: {
    entries: Utxo[];
    outputs: { address: string; amount: bigint }[];
    changeAddress: string;
    priorityFee: bigint;
    networkId: string;
  }): Promise<{ transactions: SdkPendingTransaction<Tx, Key>[] }>;
}

/**
 * The transaction, UTXO and key types stay those of the SDK handed in: they are only carried.
 * `NoInfer`: the key type is the one of `financierKey`, not the wider union `sign` accepts.
 */
export interface KaspaLedgerDeps<
  Tx extends SdkTransaction,
  Utxo extends EscrowUtxo,
  Key extends FinancierKey,
> {
  readonly sdk: CovenantSdk & SpendSdk<Tx> & WalletSdk<Tx, Utxo, NoInfer<Key>>;
  /** `connectKaspa(...)`: the node, to read coins and to submit. */
  readonly client: KaspaClient<Tx, Utxo>;
  /** The indexer, to read a transaction back, and the pause while a lock confirms. */
  readonly web: Web;
  /** Funds every escrow, signs every advance and refund. Its address is derived from it. */
  readonly financierKey: Key;
  readonly network: Env["KASPA_NETWORK"];
}

/**
 * What an indexed transaction proves about a receipt, or null when it proves nothing: a payload
 * that is not an anchor, a transaction no block has accepted yet, or funds of unknown origin.
 * The issuer is whose funds were spent. For an advance that is the escrow itself, so comparing
 * it with the address rebuilt from a receipt shows the anchor left the covenant of that receipt.
 */
function anchorOf(transaction: IndexedTransaction): Anchor | null {
  const anchored = decodeAnchorPayload(transaction.payload ?? NO_PAYLOAD);
  const issuerAddress = transaction.inputs[0]?.address ?? null;
  if (!transaction.accepted || anchored === null || issuerAddress === null) {
    return null;
  }
  return {
    txid: transaction.txid,
    receiptHash: anchored,
    issuerAddress,
    anchoredAt: transaction.blockTime,
  };
}

/**
 * Whom an indexed transaction paid, or null while no block has accepted it: until then nobody
 * was paid. An output that no address stands for is left out: it is no payment to anyone named.
 */
function paymentsOf(transaction: IndexedTransaction): Payment[] | null {
  if (!transaction.accepted) {
    return null;
  }
  return transaction.outputs.flatMap(({ address, amountSompi }) =>
    address === null ? [] : [{ to: address, sompi: amountSompi }],
  );
}

export class KaspaLedger<
  Tx extends SdkTransaction,
  Utxo extends EscrowUtxo,
  Key extends FinancierKey,
> implements FinancingLedger {
  readonly mode = "kaspa";
  /** "covenant" because it is one: the funds sit at the hash of a script, nowhere else (rule 7). */
  readonly escrowMode = "covenant";
  private readonly deps: KaspaLedgerDeps<Tx, Utxo, Key>;
  private readonly financierAddress: string;

  constructor(deps: KaspaLedgerDeps<Tx, Utxo, Key>) {
    this.deps = deps;
    this.financierAddress = deps.financierKey.toAddress(deps.network).toString();
  }

  /**
   * The escrow is "covenant" because it is one: the address is the hash of the script, and the
   * funds are sent to it and nowhere else (rule 7). `amount` is the advance the script pays; the
   * coin itself holds the fee margin on top.
   */
  async lockFunds(receipt: DecisionReceipt, deadline: string): Promise<Escrow> {
    if (receipt.output.decision !== "grant") {
      throw new KaspaLedgerError("RECEIPT_NOT_GRANTED", "The receipt records a refusal.");
    }
    const { p2shAddress } = this.covenantOf(receipt, deadline);
    const advance = BigInt(receipt.output.advanceSompi);
    return {
      mode: this.escrowMode,
      address: p2shAddress,
      lockTxid: await this.pay(p2shAddress, advance + FEE_MARGIN_SOMPI),
      amount: advance,
      supplierAddress: receipt.output.supplierAddress,
      deadline,
    };
  }

  /**
   * The payload carries the receipt hash, not the commitment: the commitment is already on chain,
   * in the script this spend reveals, and the hash is what /verify recomputes from the receipt
   * alone. The node would refuse another destination or amount.
   */
  async releaseAdvance(escrow: Escrow, receipt: DecisionReceipt): Promise<TxRef> {
    const { sdk, client, financierKey } = this.deps;
    const spend = {
      ...(await this.escrowSpend(escrow, receipt)),
      toAddress: receipt.output.supplierAddress,
      payload: encodeAnchorPayload(receiptHash(receipt)),
    };
    return { txid: await client.submit(buildAdvanceSpend(sdk, spend, financierKey)) };
  }

  /**
   * The debtor is not on chain in this version: it pays the financier as it pays any factor, and
   * the financier remits the balance. So only the supplier's part moves, and the financier's part
   * is what its wallet keeps. No script enforces the split, and no anchor payload is written: the
   * call is given no receipt, and "AIA1" followed by anything else would read back as one.
   */
  async repay(escrow: Escrow, split: RepaymentSplit): Promise<TxRef> {
    return { txid: await this.pay(escrow.supplierAddress, split.supplierSompi) };
  }

  /**
   * The refund branch of the script. This ledger does not read the clock: the transaction is
   * locked on the deadline the script holds, and the node refuses it until the chain is past that
   * score, in its own words (a `KaspaClientError`, code REJECTED). The advance comes back; the
   * margin locked above it pays the fee, as it would have for the advance.
   */
  async expire(escrow: Escrow, receipt: DecisionReceipt): Promise<TxRef> {
    const { sdk, client, financierKey } = this.deps;
    const spend = {
      ...(await this.escrowSpend(escrow, receipt)),
      toAddress: this.financierAddress,
    };
    return { txid: await client.submit(buildRefundSpend(sdk, spend, financierKey)) };
  }

  async readAnchor(txid: string): Promise<Anchor | null> {
    const transaction = await readTransaction(this.deps.web, txid);
    return transaction === null ? null : anchorOf(transaction);
  }

  escrowAddress(receipt: DecisionReceipt, deadline: string): string {
    return this.covenantOf(receipt, deadline).p2shAddress;
  }

  async readPayments(txid: string): Promise<readonly Payment[] | null> {
    const transaction = await readTransaction(this.deps.web, txid);
    return transaction === null ? null : paymentsOf(transaction);
  }

  /**
   * What either branch needs to take the coin out of an escrow: a pay-to-script-hash coin is
   * spent by revealing its script, and only the receipt rebuilds it. A receipt that is not the
   * one of this escrow is refused here, before the node is asked anything, with a sentence
   * instead of a script error.
   */
  private async escrowSpend(escrow: Escrow, receipt: DecisionReceipt) {
    const { p2shAddress, script, deadlineDaa } = this.covenantOf(receipt, escrow.deadline);
    if (p2shAddress !== escrow.address) {
      throw new KaspaLedgerError(
        "RECEIPT_MISMATCH",
        `The receipt does not rebuild the escrow address ${escrow.address}.`,
      );
    }
    const amountSompi = BigInt(receipt.output.advanceSompi);
    return { escrowUtxo: await this.lockedCoin(escrow), script, amountSompi, deadlineDaa };
  }

  private covenantOf(receipt: DecisionReceipt, deadline: string) {
    const { sdk, network } = this.deps;
    return receiptCovenant(sdk, receipt, {
      financierAddress: this.financierAddress,
      deadline,
      network,
    });
  }

  /** An ordinary payment from the financier's wallet; the change comes back to it. */
  private async pay(address: string, sompi: bigint): Promise<string> {
    const { sdk, client, financierKey, network } = this.deps;
    const settings = {
      entries: await client.utxosOf(this.financierAddress),
      outputs: [{ address, amount: sompi }],
      changeAddress: this.financierAddress,
      priorityFee: NO_PRIORITY_FEE,
      networkId: network,
    };
    const built = await sdk.createTransactions(settings).catch((failure: unknown) => {
      throw new KaspaLedgerError(
        "PAYMENT_NOT_BUILT",
        `The financier's wallet cannot pay ${sompi} sompi to ${address}: ${reasonOf(failure)}.`,
      );
    });
    // The generator may first merge small coins: the last transaction is the one that pays.
    let txid = "";
    for (const pending of built.transactions) {
      pending.sign([financierKey]);
      txid = await client.submit(pending.transaction);
    }
    return txid;
  }

  /**
   * The coin the lock left at the escrow. The advance is asked for right after the lock, which a
   * node only shows once a block holds it, so the question is asked again for a few seconds.
   */
  private async lockedCoin(escrow: Escrow): Promise<Utxo> {
    const { client, web } = this.deps;
    for (let read = 0; read < LOCK_READS; read += 1) {
      if (read > 0) {
        await web.sleep(LOCK_READ_PAUSE_MS);
      }
      const coins = await client.utxosOf(escrow.address);
      const coin = coins.find((utxo) => utxo.outpoint.transactionId === escrow.lockTxid);
      if (coin !== undefined) {
        return coin;
      }
    }
    throw new KaspaLedgerError(
      "ESCROW_UNFUNDED",
      `The node shows no coin left by ${escrow.lockTxid} at ${escrow.address}: the lock is not confirmed, or it is already spent.`,
    );
  }
}
