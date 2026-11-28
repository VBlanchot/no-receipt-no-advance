/**
 * The transaction that takes funds out of an escrow through its advance branch.
 *
 * It builds what it is asked for and does not judge it: paying exactly the advance to the
 * supplier is the node's rule, written in the redeem script. That is what lets the on-chain proof
 * hand a node a redirected spend, correctly signed, and record that the node refuses it.
 */
import type { SdkScriptPublicKey } from "@/financing-ledger/escrow/covenant-script";

/** The escrow is the only input, so the signature and the checked output both sit at index 0. */
const ESCROW_INPUT = 0;
/** The advance branch runs one OpCheckSigVerify; a version 0 input must declare it to afford it. */
const ADVANCE_SIG_OPS = 1;
/** Nothing is added on top: the fee is what the escrow holds above the single output. */
const NO_PRIORITY_FEE = 0n;

// The part of the vendored Kaspa WASM SDK this module calls. Each signature is copied from
// vendor/kaspa-wasm/kaspa.d.ts (rusty-kaspa v2.0.1), narrowed to the argument types used here.

/** d.ts:811 `interface IUtxoEntry`, which a `UtxoEntryReference` read from a node also satisfies. */
export interface EscrowUtxo {
  readonly outpoint: { readonly transactionId: string; readonly index: number };
  readonly amount: bigint;
  readonly scriptPublicKey: SdkScriptPublicKey;
  readonly blockDaaScore: bigint;
  readonly isCoinbase: boolean;
}

/** d.ts:7236 `class TransactionInput { get signatureScript(): string | undefined; set ... }` */
interface SdkTransactionInput {
  signatureScript: string | undefined;
}

/** d.ts:7155 `class Transaction { get inputs(): TransactionInput[]; }` */
export interface SdkTransaction {
  readonly inputs: SdkTransactionInput[];
}

/** d.ts:6190 `class PrivateKey { toPublicKey(): PublicKey; }`, only ever handed back to the SDK. */
export interface SdkPrivateKey {
  toPublicKey(): unknown;
}

export interface SpendSdk<Tx extends SdkTransaction> {
  /** d.ts:451 `enum Opcodes { OpTrue = 81 }` */
  readonly Opcodes: { readonly OpTrue: number };
  /** d.ts:731 `enum SighashType { All = 0 }` */
  readonly SighashType: { readonly All: number };
  /** d.ts:25 `payToScriptHashScript(redeem_script: HexString | Uint8Array): ScriptPublicKey;` */
  payToScriptHashScript(redeemScript: string): SdkScriptPublicKey;
  /**
   * d.ts:45 `payToScriptHashSignatureScript(redeem_script: HexString | Uint8Array,
   * signature: HexString | Uint8Array): HexString;` The "signature" is copied as raw script bytes
   * in front of the push of the redeem script.
   */
  payToScriptHashSignatureScript(redeemScript: string, signature: string): string;
  /**
   * d.ts:173 `createTransaction(utxo_entry_source: IUtxoEntry[], outputs: IPaymentOutput[],
   * priority_fee: bigint, payload?: HexString | Uint8Array | null, sig_op_count?: number | null):
   * Transaction;` A version 0 transaction with exactly these outputs and no change.
   */
  createTransaction(
    utxos: EscrowUtxo[],
    outputs: { address: string; amount: bigint }[],
    priorityFee: bigint,
    payload: string,
    sigOpCount: number,
  ): Tx;
  /**
   * d.ts:274 `createInputSignature(tx: Transaction, input_index: number, private_key: PrivateKey,
   * sighash_type?: SighashType | null): HexString;` Already a script push: 65 bytes, the Schnorr
   * signature then the sighash type.
   */
  createInputSignature(
    tx: Tx,
    inputIndex: number,
    privateKey: SdkPrivateKey,
    sighashType: number,
  ): string;
}

interface AdvanceSpend {
  readonly escrowUtxo: EscrowUtxo;
  /** The redeem script of the escrow, as hex: `buildAdvanceCovenant(...).script`. */
  readonly script: string;
  readonly toAddress: string;
  readonly amountSompi: bigint;
  /**
   * `encodeAnchorPayload(receiptHash(receipt))`: the spend is also the anchor of the receipt. The
   * script does not check it (docs/adr/0002-kaspa-ledger-on-chain.md).
   */
  readonly payload: string;
}

/**
 * Signed by the financier and ready to submit. A script rebuilt from another receipt hashes to
 * another address: it is refused here, before a node is asked, so "no receipt, no advance" fails
 * with a sentence and not with a script error.
 */
export function buildAdvanceSpend<Tx extends SdkTransaction>(
  sdk: SpendSdk<Tx>,
  spend: AdvanceSpend,
  financierKey: SdkPrivateKey,
): Tx {
  if (sdk.payToScriptHashScript(spend.script).script !== spend.escrowUtxo.scriptPublicKey.script) {
    throw new Error("The redeem script is not the one this escrow was locked with.");
  }
  const tx = sdk.createTransaction(
    [spend.escrowUtxo],
    [{ address: spend.toAddress, amount: spend.amountSompi }],
    NO_PRIORITY_FEE,
    spend.payload,
    ADVANCE_SIG_OPS,
  );
  const input = tx.inputs[ESCROW_INPUT];
  if (input === undefined) {
    throw new Error("The SDK built a transaction that does not spend the escrow.");
  }
  // SighashType.All: the signature covers the output, so it cannot be moved to another spend.
  const signature = sdk.createInputSignature(tx, ESCROW_INPUT, financierKey, sdk.SighashType.All);
  // The signature first, then OpTrue on top: OpIf pops it and takes the advance branch.
  const unlock = signature + sdk.Opcodes.OpTrue.toString(16);
  input.signatureScript = sdk.payToScriptHashSignatureScript(spend.script, unlock);
  return tx;
}
