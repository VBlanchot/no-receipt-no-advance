/**
 * The escrow of one decision receipt: a pay-to-script-hash address whose redeem script lets the
 * locked funds leave in two ways only.
 *
 *   <commitment> OpDrop
 *   OpIf                                              advance: <financier signature> OpTrue
 *     <financier key> OpCheckSigVerify
 *     OpTxOutputCount 1 OpNumEqualVerify
 *     OpTxInputIndex OpTxOutputSpk <supplier scriptPublicKey> OpEqualVerify
 *     OpTxInputIndex OpTxOutputAmount <advance> OpNumEqual
 *   OpElse                                            refund: <financier signature> OpFalse
 *     <deadline> OpCheckLockTimeVerify
 *     <financier key> OpCheckSig
 *   OpEndIf
 *
 * The commitment is pushed and dropped: it never runs, but it is part of the bytes that are
 * hashed into the address. No receipt, no address, so nothing to lock and nothing to advance.
 * The node itself then refuses any spend that does not pay exactly the advance to the supplier.
 *
 * Choices and limits, for the decision record:
 * - The advance needs the financier's signature. Without it, anyone who knows the script could
 *   trigger the payment as soon as the funds are locked. The price: the supplier cannot claim
 *   the advance alone; if the financier never signs, the funds wait for the deadline.
 * - Exactly one output. Without it a second output could carry away whatever is locked above
 *   the advance. The price: no change output, so that surplus is the miner fee. Lock the
 *   advance plus a fee margin, never more.
 * - The script cannot read a receipt. It guarantees the address derives from the commitment;
 *   that the commitment is the one of a valid receipt is checked by the application.
 * - Every opcode is ungated in rusty-kaspa v2.0.1 (crypto/txscript/src/opcodes/mod.rs), and
 *   the script was built, addressed and signed offline with the SDK. Acceptance and rejection
 *   by a testnet node are a matter for the on-chain proof, not for this file.
 */
import { Hash32 } from "@/domain/entities";

const TESTNET_PREFIX = "kaspatest:";
/** Schnorr pay-to-pubkey: OpData32, the x-only key, OpCheckSig (crypto/txscript/src/standard.rs). */
const PAY_TO_PUBKEY = /^20([0-9a-f]{64})ac$/;
/**
 * Script numbers are signed 64-bit integers. Above 64 bits `addI64` and `addLockTime` keep the
 * low bits without a word, so an unchecked amount could lock a script that pays something else.
 */
export const MAX_SCRIPT_NUMBER = 2n ** 63n - 1n;
/**
 * From 500 000 000 000 on, a lock time is a timestamp in milliseconds and no longer a DAA score
 * (LOCK_TIME_THRESHOLD, crypto/txscript/src/lib.rs). A deadline passed in the wrong unit would
 * still build, and silently mean another date.
 */
const MAX_DAA_LOCK_TIME = 499_999_999_999n;
const SINGLE_OUTPUT = 1n;

// The part of the vendored Kaspa WASM SDK this module calls. Each signature is copied from
// vendor/kaspa-wasm/kaspa.d.ts (rusty-kaspa v2.0.1), narrowed to the argument types used here.
// The SDK is a parameter so that hashing a receipt or reading a case never loads the WASM.

/** d.ts:7099 `class ScriptPublicKey { readonly script: string; version: number; }` */
export interface SdkScriptPublicKey {
  readonly version: number;
  /** Hex, without the version. */
  readonly script: string;
}

/** d.ts:7031 `class ScriptBuilder` */
export interface SdkScriptBuilder {
  /** d.ts:7092 `addData(data: HexString | Uint8Array): ScriptBuilder;` */
  addData(data: string): SdkScriptBuilder;
  /** d.ts:7074 `addOp(op: number): ScriptBuilder;` */
  addOp(op: number): SdkScriptBuilder;
  /** d.ts:7075 `addI64(value: bigint): ScriptBuilder;` */
  addI64(value: bigint): SdkScriptBuilder;
  /** d.ts:7051 `addLockTime(lock_time: bigint): ScriptBuilder;` */
  addLockTime(lockTime: bigint): SdkScriptBuilder;
  /** d.ts:7058 `createPayToScriptHashScript(): ScriptPublicKey;` */
  createPayToScriptHashScript(): SdkScriptPublicKey;
  /** d.ts:7050 `toString(): HexString;` the script bytes, the builder is left untouched. */
  toString(): string;
}

/** d.ts:451 `enum Opcodes`, the members used here. */
type OpcodeName =
  | "OpIf"
  | "OpElse"
  | "OpEndIf"
  | "OpDrop"
  | "OpEqualVerify"
  | "OpNumEqual"
  | "OpNumEqualVerify"
  | "OpCheckSig"
  | "OpCheckSigVerify"
  | "OpCheckLockTimeVerify"
  | "OpTxOutputCount"
  | "OpTxInputCount"
  | "OpTxInputIndex"
  | "OpTxInputAmount"
  | "OpSub"
  | "OpTxOutputAmount"
  | "OpTxOutputSpk";

export interface CovenantSdk {
  /** d.ts:7063 `constructor(options?: ScriptBuilderOptions | null);` */
  readonly ScriptBuilder: new () => SdkScriptBuilder;
  readonly Opcodes: Readonly<Record<OpcodeName, number>>;
  /** d.ts:430 `enum NetworkType { Mainnet = 0, Testnet = 1, Devnet = 2, Simnet = 3 }` */
  readonly NetworkType: { readonly Testnet: number };
  /** d.ts:5312 `static validate(address: string): boolean;` */
  readonly Address: { validate(address: string): boolean };
  /** d.ts:13 `payToAddressScript(address: Address | string): ScriptPublicKey;` */
  payToAddressScript(address: string): SdkScriptPublicKey;
  /**
   * d.ts:38 `addressFromScriptPublicKey(script_public_key: ScriptPublicKey | HexString,
   * network: NetworkType | NetworkId | string): Address | undefined;`
   */
  addressFromScriptPublicKey(
    scriptPublicKey: string,
    network: number,
  ): { toString(): string } | undefined;
}

interface AdvanceCovenantTerms {
  readonly supplierAddress: string;
  readonly advanceSompi: bigint;
  /** A Schnorr pay-to-pubkey address: its key signs the advance and the refund. */
  readonly financierAddress: string;
  /** The DAA score after which the financier may take the funds back. */
  readonly deadlineDaa: bigint;
  /** `receiptCommitment(receipt, testnetAddressScript(sdk, supplierAddress))`. */
  readonly commitment: string;
}

interface ScriptHashCovenant {
  /** The redeem script, as hex: a spend must reveal it. */
  readonly script: string;
  readonly p2shAddress: string;
}

/**
 * `payToAddressScript` ignores the prefix, so a mainnet address would give the very same script
 * (rule 5), and it throws a bare string on a bad checksum: both are refused here, as errors.
 */
function testnetScriptPublicKey(sdk: CovenantSdk, address: string): SdkScriptPublicKey {
  if (!address.startsWith(TESTNET_PREFIX) || !sdk.Address.validate(address)) {
    throw new Error("Testnet only: expected a valid kaspatest address.");
  }
  return sdk.payToAddressScript(address);
}

/**
 * The script an address pays to, as hex and WITHOUT the scriptPublicKey version: the supplier
 * script `receiptCommitment` expects. Every address kind encodes a version 0 script.
 */
export function testnetAddressScript(sdk: CovenantSdk, address: string): string {
  return testnetScriptPublicKey(sdk, address).script;
}

/**
 * A scriptPublicKey as bytes: the version as 2 big-endian bytes, THEN the script. It is what
 * OpTxOutputSpk pushes for an output, so what the script must compare it with (KIP-10,
 * crypto/txscript/src/lib.rs), and the hex form in which the SDK reads a scriptPublicKey back.
 */
function scriptPublicKeyBytes(scriptPublicKey: SdkScriptPublicKey): string {
  return scriptPublicKey.version.toString(16).padStart(4, "0") + scriptPublicKey.script;
}

/** What OpTxOutputSpk must find for an output paying this testnet address. */
export function testnetOutputScript(sdk: CovenantSdk, address: string): string {
  return scriptPublicKeyBytes(testnetScriptPublicKey(sdk, address));
}

/** OpCheckSig needs the 32-byte key itself, which only a Schnorr pay-to-pubkey address holds. */
function schnorrKey(sdk: CovenantSdk, address: string): string {
  const key = PAY_TO_PUBKEY.exec(testnetAddressScript(sdk, address))?.[1];
  if (key === undefined) {
    throw new Error(
      "The financier must be a Schnorr pay-to-pubkey address: the script checks its signature.",
    );
  }
  return key;
}

export function assertWithin(name: string, value: bigint, max: bigint): void {
  if (value <= 0n || value > max) {
    throw new Error(`${name} must be between 1 and ${max}, got ${value}.`);
  }
}

/**
 * Pure: the same terms always give the same script, hence the same address, so anyone holding
 * the receipt can recompute where its funds must be.
 */
export function buildAdvanceCovenant(
  sdk: CovenantSdk,
  terms: AdvanceCovenantTerms,
): ScriptHashCovenant {
  const commitment = Hash32.parse(terms.commitment);
  assertWithin("advanceSompi", terms.advanceSompi, MAX_SCRIPT_NUMBER);
  assertWithin("deadlineDaa", terms.deadlineDaa, MAX_DAA_LOCK_TIME);
  const supplier = testnetOutputScript(sdk, terms.supplierAddress);
  const financierKey = schnorrKey(sdk, terms.financierAddress);
  const op = sdk.Opcodes;

  const builder = new sdk.ScriptBuilder()
    .addData(commitment)
    .addOp(op.OpDrop)
    .addOp(op.OpIf)
    .addData(financierKey)
    .addOp(op.OpCheckSigVerify)
    .addOp(op.OpTxOutputCount)
    .addI64(SINGLE_OUTPUT)
    .addOp(op.OpNumEqualVerify)
    // The output checked is the one at this input's own index. With a single output that index
    // is 0: one escrow per transaction, so one payment can never satisfy two of them.
    .addOp(op.OpTxInputIndex)
    .addOp(op.OpTxOutputSpk)
    .addData(supplier)
    .addOp(op.OpEqualVerify)
    .addOp(op.OpTxInputIndex)
    .addOp(op.OpTxOutputAmount)
    .addI64(terms.advanceSompi)
    .addOp(op.OpNumEqual)
    .addOp(op.OpElse)
    .addLockTime(terms.deadlineDaa)
    .addOp(op.OpCheckLockTimeVerify)
    .addData(financierKey)
    .addOp(op.OpCheckSig)
    .addOp(op.OpEndIf);
  return scriptHashCovenant(sdk, builder);
}

/** A finished redeem script and the testnet pay-to-script-hash address that locks funds to it. */
export function scriptHashCovenant(
  sdk: CovenantSdk,
  builder: SdkScriptBuilder,
): ScriptHashCovenant {
  // Every testnet shares one address prefix, so the escrow address does not depend on testnet-N.
  const address = sdk.addressFromScriptPublicKey(
    scriptPublicKeyBytes(builder.createPayToScriptHashScript()),
    sdk.NetworkType.Testnet,
  );
  if (address === undefined) {
    throw new Error("The SDK derived no address for the escrow script.");
  }
  return { script: builder.toString(), p2shAddress: address.toString() };
}
