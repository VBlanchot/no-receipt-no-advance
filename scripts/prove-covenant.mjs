// The go / no-go of the project: does a testnet-10 node itself refuse an advance that is not
// exactly the amount, to the supplier? It locks funds in the escrow, hands the node two spends
// that break the rule and one that follows it, and records what the node answered.
//
//   node scripts/prove-covenant.mjs
//     dry run: offline, throwaway keys, everything built and signed, nothing submitted or written
//   node scripts/prove-covenant.mjs --submit --financier-key <file> --supplier <address>
//     real run on testnet-10; writes docs/proofs.md only if the network enforced the rule
//
// Vendored SDK signatures used here, copied from vendor/kaspa-wasm/kaspa.d.ts (rusty-kaspa v2.0.1):
//   export function createTransactions(settings: IGeneratorSettingsObject): Promise<ICreateTransactions>;
//   interface IGeneratorSettingsObject { outputs: PaymentOutput | IPaymentOutput[];
//     changeAddress: Address | string; priorityFee?: IFees | bigint;
//     entries: IUtxoEntry[] | UtxoEntryReference[] | UtxoContext; networkId?: NetworkId | string; ... }
//   export interface ICreateTransactions { transactions: PendingTransaction[]; summary: GeneratorSummary; }
//   export class PendingTransaction {
//     sign(js_value: (PrivateKey | HexString | Uint8Array)[], check_fully_signed?: boolean | null): void;
//     readonly transaction: Transaction;
//   }
//   export function calculateTransactionFee(network_id: NetworkId | string,
//     tx: ITransaction | Transaction, minimum_signatures?: number | null): bigint | undefined;
//   export class Keypair { static random(): Keypair; readonly privateKey: string;
//     toAddress(network: NetworkType | NetworkId | string): Address; }
//   export class PrivateKey { constructor(key: string); }
//   export class Transaction { readonly id: string; }
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import {
  NETWORK,
  awaitEscrowUtxo,
  connectTestnet,
  offlineChain,
  readAccepted,
} from "./proof/chain.mjs";
import {
  assertOutsideRepository,
  loadFinancierKey,
} from "../src/financing-ledger/kaspa/financier-key.ts";
import { withSection } from "./flow/report.mjs";
import { parseProofOptions } from "./proof/inputs.mjs";
import { renderProofs } from "./proof/report.mjs";
import { proofFailures } from "./proof/verdict.mjs";

const REPOSITORY = fileURLToPath(new URL("../", import.meta.url));
const PROOFS_FILE = fileURLToPath(new URL("../docs/proofs.md", import.meta.url));
/** 2 KAS: every output stays above 1 KAS, under which storage mass (KIP-9) gets expensive. */
const ADVANCE_SOMPI = 200_000_000n;
/**
 * The script fixes the single output, so the fee can only be what is locked above the advance.
 * Never more than needed: whatever exceeds the advance goes to the miner.
 */
const FEE_MARGIN_SOMPI = 300_000n;
const LOCKED_SOMPI = ADVANCE_SOMPI + FEE_MARGIN_SOMPI;
/** About one hour at ten blocks per second: if the run fails, the financier gets the funds back. */
const REFUND_DELAY_DAA = 36_000n;
const pause = () => wait(1000);

// Modules of src/ import each other through the "@/" alias of tsconfig.json, which Node does not
// know. Node strips their types on its own; this only tells it where "@/" is.
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/")
      ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
      : specifier;
    return nextResolve(target, context);
  },
});
// The vendored Node.js build is CommonJS, so the whole SDK is its default export.
const { default: sdk } = await import("../vendor/kaspa-wasm/kaspa.js");
const { buildAdvanceCovenant } = await import("../src/financing-ledger/escrow/covenant-script.ts");
const { buildAdvanceSpend } = await import("../src/financing-ledger/escrow/covenant-spend.ts");
const { encodeAnchorPayload } = await import("../src/financing-ledger/protocol.ts");
const { sha256Hex } = await import("../src/financing-ledger/receipt.ts");

/** @typedef {{ address: string, key: import("../vendor/kaspa-wasm/kaspa.js").PrivateKey }} Financier */
/** @typedef {Awaited<ReturnType<typeof connectTestnet>> | ReturnType<typeof offlineChain>} Chain */

/**
 * The rejected spends come first: a refused transaction spends nothing, so one locked output
 * serves the whole proof. They differ from the compliant one by the destination or by one sompi
 * only, and the same key signs all three: if the node refuses them, it is the script speaking.
 *
 * @param {string} financierAddress
 * @param {string} supplierAddress
 */
function plannedSpends(financierAddress, supplierAddress) {
  return [
    {
      label: "wrong destination",
      toAddress: financierAddress,
      amountSompi: ADVANCE_SOMPI,
      compliant: false,
    },
    {
      label: "wrong amount",
      toAddress: supplierAddress,
      amountSompi: ADVANCE_SOMPI - 1n,
      compliant: false,
    },
    {
      label: "compliant advance",
      toAddress: supplierAddress,
      amountSompi: ADVANCE_SOMPI,
      compliant: true,
    },
  ];
}

/**
 * @param {Chain} chain
 * @param {Financier} financier
 * @param {string} escrowAddress
 */
async function lock(chain, financier, escrowAddress) {
  const { transactions } = await sdk.createTransactions({
    entries: await chain.utxosOf(financier.address),
    outputs: [{ address: escrowAddress, amount: LOCKED_SOMPI }],
    changeAddress: financier.address,
    priorityFee: 0n,
    networkId: NETWORK,
  });
  // The generator may first merge small coins: the last transaction is the one that pays.
  let lockTxid = "";
  for (const pending of transactions) {
    pending.sign([financier.key]);
    lockTxid = await chain.submit(pending.transaction);
  }
  return lockTxid;
}

/**
 * A spend refused for its fee would look like a spend refused by the covenant.
 *
 * @param {import("../vendor/kaspa-wasm/kaspa.js").Transaction} transaction
 * @param {bigint} feeSompi
 */
function assertFeeCovered(transaction, feeSompi) {
  const minimum = sdk.calculateTransactionFee(NETWORK, transaction);
  if (minimum === undefined || minimum > feeSompi) {
    throw new Error(`A fee of ${feeSompi} sompi is under the relay minimum (${minimum}).`);
  }
}

/**
 * @param {Chain} chain
 * @param {ReturnType<typeof plannedSpends>[number]} planned
 * @param {import("../vendor/kaspa-wasm/kaspa.js").Transaction} transaction
 */
async function attempt(chain, planned, transaction) {
  try {
    await chain.submit(transaction);
    return { ...planned, txid: transaction.id, accepted: true };
  } catch (refusal) {
    // Observed on testnet-10: an Error whose message is the node's answer (the typings say string).
    const error = refusal instanceof Error ? refusal.message : String(refusal);
    return { ...planned, txid: transaction.id, accepted: false, error };
  }
}

/**
 * @param {Chain} chain
 * @param {Financier} financier
 * @param {string} supplierAddress
 */
async function prove(chain, financier, supplierAddress) {
  const startedAt = new Date().toISOString();
  // A new commitment for every run, hence a new escrow address: no run can reuse an old lock.
  const commitmentText = `nrna covenant proof ${startedAt}`;
  const commitment = sha256Hex(commitmentText);
  const deadlineDaa = chain.daaScore + REFUND_DELAY_DAA;
  const covenant = buildAdvanceCovenant(sdk, {
    supplierAddress,
    advanceSompi: ADVANCE_SOMPI,
    financierAddress: financier.address,
    deadlineDaa,
    commitment,
  });
  const escrow = { address: covenant.p2shAddress, lockTxid: "" };
  escrow.lockTxid = await lock(chain, financier, escrow.address);
  const escrowUtxo = await awaitEscrowUtxo(chain, escrow, pause);
  const payload = encodeAnchorPayload(commitment);
  const attempts = [];
  for (const planned of plannedSpends(financier.address, supplierAddress)) {
    const { toAddress, amountSompi } = planned;
    const spend = { escrowUtxo, script: covenant.script, toAddress, amountSompi, payload };
    const transaction = buildAdvanceSpend(sdk, spend, financier.key);
    assertFeeCovered(transaction, LOCKED_SOMPI - amountSompi);
    attempts.push(await attempt(chain, planned, transaction));
  }
  return {
    network: NETWORK,
    startedAt,
    node: chain.node,
    financierAddress: financier.address,
    supplierAddress,
    advanceSompi: ADVANCE_SOMPI,
    lockedSompi: LOCKED_SOMPI,
    deadlineDaa,
    commitmentText,
    commitment,
    payload,
    escrowAddress: escrow.address,
    redeemScript: covenant.script,
    lockTxid: escrow.lockTxid,
    attempts,
  };
}

async function dryRun() {
  const key = new sdk.PrivateKey(sdk.Keypair.random().privateKey);
  const financier = { address: key.toAddress(NETWORK).toString(), key };
  const supplierAddress = sdk.Keypair.random().toAddress(NETWORK).toString();
  const run = await prove(offlineChain(sdk, financier.address), financier, supplierAddress);
  process.stdout.write(`escrow ${run.escrowAddress}\nredeem script ${run.redeemScript}\n`);
  for (const built of run.attempts) {
    process.stdout.write(`built and signed, not submitted: ${built.label} ${built.txid}\n`);
  }
  process.stdout.write("Dry run: nothing was submitted, docs/proofs.md was not written.\n");
}

/** @param {{ financierKeyFile: string, supplierAddress: string }} options */
async function realRun(options) {
  assertOutsideRepository(options.financierKeyFile, REPOSITORY);
  const keyFileText = readFileSync(options.financierKeyFile, "utf8");
  const financier = loadFinancierKey(sdk, keyFileText, NETWORK);
  const chain = await connectTestnet(sdk);
  try {
    const run = await prove(chain, financier, options.supplierAddress);
    for (const made of run.attempts) {
      const outcome = made.accepted ? "ACCEPTED" : `REFUSED ${made.error}`;
      process.stdout.write(`${made.label} ${made.txid}: ${outcome}\n`);
    }
    const advance = run.attempts.find((made) => made.compliant && made.accepted);
    const web = { fetch, pause };
    const indexed = advance === undefined ? null : await readAccepted(web, advance.txid);
    const failures = proofFailures(run, run.attempts, indexed);
    if (failures.length > 0) {
      throw new Error(`NO-GO, docs/proofs.md was not written:\n- ${failures.join("\n- ")}`);
    }
    mkdirSync(dirname(PROOFS_FILE), { recursive: true });
    // The file also holds the receipt-bound flow of run-tn10-flow.mjs: only this section is redone.
    const written = existsSync(PROOFS_FILE) ? readFileSync(PROOFS_FILE, "utf8") : "";
    writeFileSync(PROOFS_FILE, withSection(written, renderProofs({ ...run, indexed })));
    process.stdout.write(`GO: the network enforced the covenant. Written to ${PROOFS_FILE}\n`);
  } finally {
    await chain.close();
  }
}

const options = parseProofOptions(process.argv.slice(2));
await (options.submit ? realRun(options) : dryRun());
