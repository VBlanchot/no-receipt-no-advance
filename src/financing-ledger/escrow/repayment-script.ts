/**
 * The repayment covenant: the address the debtor pays the invoice to. Its redeem script lets the
 * funds leave in one way only, the split that governance computes (src/governance/repayment.ts).
 *
 *   <commitment> OpDrop
 *   OpTxInputCount 1 OpNumEqualVerify
 *   OpTxOutputCount 2 OpNumEqualVerify
 *   0 OpTxOutputSpk <financier scriptPublicKey> OpEqualVerify
 *   0 OpTxOutputAmount <financier share> OpNumEqualVerify
 *   1 OpTxOutputSpk <supplier scriptPublicKey> OpEqualVerify
 *   1 OpTxOutputAmount  0 OpTxInputAmount <financier share + miner fee> OpSub  OpNumEqual
 *
 * Choices and limits, for the decision record (docs/adr/0004-repayment-covenant.md):
 * - No signature. Every byte that moves money is fixed by the script, so whoever triggers the
 *   spend (debtor, supplier, financier, a stranger) can only pay the split. Nobody has to sign,
 *   so nobody can hold the balance hostage by refusing to.
 * - The supplier's balance is what the input holds less the financier's share and a fixed miner
 *   fee (OpTxInputAmount, OpSub). The debtor pays the invoice and nothing more; an overpayment
 *   goes to the supplier, never to a miner. The fee is in the script, so a third party cannot
 *   inflate it either.
 * - Exactly one input. With two locks of the same terms in one transaction, both would check the
 *   same two outputs and one payment would settle both, the second one going to the miner.
 * - A payment below the financier's share and the fee can never be spent: the balance would be
 *   negative. The debtor's page must pay the invoice amount, and only it.
 * - Arithmetic is on signed 64-bit numbers, checked (OpSub `checked_sub`, data_stack.rs decodes
 *   at most 8 bytes, rusty-kaspa crypto/txscript). The ungated opcodes are listed in
 *   covenant-script.ts; acceptance by a node is the on-chain proof's business.
 */
import {
  assertWithin,
  type CovenantSdk,
  MAX_SCRIPT_NUMBER,
  scriptHashCovenant,
  type SdkScriptBuilder,
  testnetOutputScript,
} from "@/financing-ledger/escrow/covenant-script";
import { Hash32 } from "@/domain/entities";

/** The lock being spent: the only input, hence index 0. */
const LOCK_INPUT = 0n;
const FINANCIER_OUTPUT = 0n;
const SUPPLIER_OUTPUT = 1n;
const SINGLE_INPUT = 1n;
const TWO_OUTPUTS = 2n;

interface RepaymentCovenantTerms {
  /** Any testnet address: the script checks no signature. */
  readonly financierAddress: string;
  /** `splitRepayment(...).financierSompi`: the advance plus the fee on the invoice. */
  readonly financierSompi: bigint;
  readonly supplierAddress: string;
  /** Taken out of the supplier's balance, and fixed: nobody can raise it at spend time. */
  readonly minerFeeSompi: bigint;
  /** 32 bytes that make each case's address its own, e.g. a receipt commitment. */
  readonly commitment: string;
}

/** Leaves the output's amount on the stack, once its scriptPublicKey has been checked. */
function payingTo(
  sdk: CovenantSdk,
  builder: SdkScriptBuilder,
  index: bigint,
  address: string,
): SdkScriptBuilder {
  const op = sdk.Opcodes;
  return builder
    .addI64(index)
    .addOp(op.OpTxOutputSpk)
    .addData(testnetOutputScript(sdk, address))
    .addOp(op.OpEqualVerify)
    .addI64(index)
    .addOp(op.OpTxOutputAmount);
}

function assertTerms(terms: RepaymentCovenantTerms): void {
  assertWithin("financierSompi", terms.financierSompi, MAX_SCRIPT_NUMBER);
  assertWithin("minerFeeSompi", terms.minerFeeSompi, MAX_SCRIPT_NUMBER);
  assertWithin(
    "financierSompi + minerFeeSompi",
    terms.financierSompi + terms.minerFeeSompi,
    MAX_SCRIPT_NUMBER,
  );
  if (terms.financierAddress === terms.supplierAddress) {
    throw new Error("The financier and the supplier have the same address: nothing to split.");
  }
}

/** Pure: the same terms always give the same script, hence the same address. */
export function buildRepaymentCovenant(sdk: CovenantSdk, terms: RepaymentCovenantTerms) {
  const commitment = Hash32.parse(terms.commitment);
  assertTerms(terms);
  const op = sdk.Opcodes;

  const builder = new sdk.ScriptBuilder()
    .addData(commitment)
    .addOp(op.OpDrop)
    .addOp(op.OpTxInputCount)
    .addI64(SINGLE_INPUT)
    .addOp(op.OpNumEqualVerify)
    .addOp(op.OpTxOutputCount)
    .addI64(TWO_OUTPUTS)
    .addOp(op.OpNumEqualVerify);
  payingTo(sdk, builder, FINANCIER_OUTPUT, terms.financierAddress)
    .addI64(terms.financierSompi)
    .addOp(op.OpNumEqualVerify);
  payingTo(sdk, builder, SUPPLIER_OUTPUT, terms.supplierAddress)
    .addI64(LOCK_INPUT)
    .addOp(op.OpTxInputAmount)
    .addI64(terms.financierSompi + terms.minerFeeSompi)
    .addOp(op.OpSub)
    .addOp(op.OpNumEqual);
  return scriptHashCovenant(sdk, builder);
}
