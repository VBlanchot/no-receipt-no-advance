/**
 * The transactions that take funds out of a covenant: from the advance escrow, one per branch of
 * its redeem script (the advance, and the refund once the deadline has passed); from the
 * repayment covenant, the split.
 *
 * They build what they are asked for and do not judge it: paying exactly the advance to the
 * supplier, or waiting for the deadline, is the node's rule, written in the redeem script. That
 * is what lets the on-chain proof hand a node a redirected spend, correctly signed, and record
 * that the node refuses it.
 */
import type { SdkScriptPublicKey } from "@/financing-ledger/escrow/covenant-script";

/** The escrow is the only input, so the signature and the checked output both sit at index 0. */
const ESCROW_INPUT = 0;
/** Either branch checks one signature; a version 0 input must declare it to afford it. */
const BRANCH_SIG_OPS = 1;
/** The repayment covenant checks none: its outputs are fixed, whoever submits them. */
const NO_SIG_OPS = 0;
/** What precedes the redeem script in a repayment unlock: nothing to sign, no branch to pick. */
const NO_SIGNATURE = "";
/** Nothing is added on top: the fee is what the escrow holds above the single output. */
const NO_PRIORITY_FEE = 0n;
/** An anchor is the mark of an advance: nothing else carries one, or it would read back as one. */
const NO_PAYLOAD = "";
const HEX = 16;
const HEX_DIGITS_PER_BYTE = 2;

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
  /** d.ts:7212 `lockTime: bigint;` */
  lockTime: bigint;
  /** d.ts:7204 `finalize(): Hash;` recomputes the id, which the setters leave as it was. */
  finalize(): unknown;
}

/** d.ts:6190 `class PrivateKey { toPublicKey(): PublicKey; }`, only ever handed back to the SDK. */
export interface SdkPrivateKey {
  toPublicKey(): unknown;
}

export interface SpendSdk<Tx extends SdkTransaction> {
  /** d.ts:451 `enum Opcodes { OpFalse = 0, OpTrue = 81 }` */
  readonly Opcodes: { readonly OpFalse: number; readonly OpTrue: number };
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

interface Locked {
  readonly escrowUtxo: EscrowUtxo;
  /** The redeem script it was locked with, as hex: `build...Covenant(...).script`. */
  readonly script: string;
}

/** d.ts:173 `IPaymentOutput`. */
interface Payment {
  readonly address: string;
  readonly amount: bigint;
}

/** What leaves the escrow, whatever the branch: one output, and no change. */
interface EscrowSpend extends Locked {
  readonly toAddress: string;
  readonly amountSompi: bigint;
}

interface AdvanceSpend extends EscrowSpend {
  /**
   * `encodeAnchorPayload(receiptHash(receipt))`: the spend is also the anchor of the receipt. The
   * script does not check it (docs/adr/0002-kaspa-ledger-on-chain.md).
   */
  readonly payload: string;
}

interface RefundSpend extends EscrowSpend {
  /** The deadline written in the script: the `deadlineDaa` given to `buildAdvanceCovenant`. */
  readonly deadlineDaa: bigint;
}

/**
 * Not signed yet. A script rebuilt from another receipt hashes to another address: it is refused
 * here, before a node is asked, so "no receipt, no advance" fails with a sentence and not with a
 * script error.
 */
function draftSpend<Tx extends SdkTransaction>(
  sdk: SpendSdk<Tx>,
  locked: Locked,
  outputs: readonly Payment[],
  unlock: { readonly payload: string; readonly sigOps: number },
): Tx {
  if (
    sdk.payToScriptHashScript(locked.script).script !== locked.escrowUtxo.scriptPublicKey.script
  ) {
    throw new Error("The redeem script is not the one this escrow was locked with.");
  }
  return sdk.createTransaction(
    [locked.escrowUtxo],
    outputs.map(({ address, amount }) => ({ address, amount })),
    NO_PRIORITY_FEE,
    unlock.payload,
    unlock.sigOps,
  );
}

/** A branch spend: the escrow into one output, which the financier signs. */
function draftBranchSpend<Tx extends SdkTransaction>(
  sdk: SpendSdk<Tx>,
  spend: EscrowSpend,
  payload: string,
): Tx {
  const output = { address: spend.toAddress, amount: spend.amountSompi };
  return draftSpend(sdk, spend, [output], { payload, sigOps: BRANCH_SIG_OPS });
}

function escrowInput(tx: SdkTransaction): SdkTransactionInput {
  const input = tx.inputs[ESCROW_INPUT];
  if (input === undefined) {
    throw new Error("The SDK built a transaction that does not spend the escrow.");
  }
  return input;
}

interface Unlock {
  /** The redeem script to reveal. */
  readonly script: string;
  /** The opcode whose value OpIf pops: OpTrue takes the advance branch, OpFalse the refund. */
  readonly branch: number;
}

/** The last step: nothing of the transaction may change once the financier has signed it. */
function signSpend<Tx extends SdkTransaction>(
  sdk: SpendSdk<Tx>,
  tx: Tx,
  unlock: Unlock,
  financierKey: SdkPrivateKey,
): Tx {
  const input = escrowInput(tx);
  // SighashType.All: the signature covers the output and the lock time, so it cannot be moved
  // to another spend.
  const signature = sdk.createInputSignature(tx, ESCROW_INPUT, financierKey, sdk.SighashType.All);
  // The signature first, then the branch opcode on top, where OpIf finds it.
  const selector = unlock.branch.toString(HEX).padStart(HEX_DIGITS_PER_BYTE, "0");
  input.signatureScript = sdk.payToScriptHashSignatureScript(unlock.script, signature + selector);
  return tx;
}

/** Signed by the financier and ready to submit. */
export function buildAdvanceSpend<Tx extends SdkTransaction>(
  sdk: SpendSdk<Tx>,
  spend: AdvanceSpend,
  financierKey: SdkPrivateKey,
): Tx {
  const tx = draftBranchSpend(sdk, spend, spend.payload);
  return signSpend(sdk, tx, { script: spend.script, branch: sdk.Opcodes.OpTrue }, financierKey);
}

/**
 * Signed by the financier, and only worth submitting once the chain is past the deadline. The
 * refund branch runs OpCheckLockTimeVerify: the lock time of the transaction must reach the
 * deadline of the script, and a node holds such a transaction back until its DAA score is past
 * that lock time. The sequence `createTransaction` gives the input is its index, never the
 * maximum that would waive the lock.
 */
export function buildRefundSpend<Tx extends SdkTransaction>(
  sdk: SpendSdk<Tx>,
  spend: RefundSpend,
  financierKey: SdkPrivateKey,
): Tx {
  const tx = draftBranchSpend(sdk, spend, NO_PAYLOAD);
  tx.lockTime = spend.deadlineDaa;
  // The id was computed before the lock time was set, and a node hashes the lock time too.
  tx.finalize();
  return signSpend(sdk, tx, { script: spend.script, branch: sdk.Opcodes.OpFalse }, financierKey);
}

/**
 * Unsigned, and ready to submit by anyone: the outputs are whatever the caller asks for, in that
 * order, and the repayment covenant alone decides whether they are the split
 * (`buildRepaymentCovenant`). Output 0 is the financier's, output 1 the supplier's; the miner fee
 * is what the lock holds above the two.
 */
export function buildRepaymentSpend<Tx extends SdkTransaction>(
  sdk: SpendSdk<Tx>,
  spend: Locked & { readonly outputs: readonly Payment[] },
): Tx {
  const tx = draftSpend(sdk, spend, spend.outputs, { payload: NO_PAYLOAD, sigOps: NO_SIG_OPS });
  escrowInput(tx).signatureScript = sdk.payToScriptHashSignatureScript(spend.script, NO_SIGNATURE);
  return tx;
}
