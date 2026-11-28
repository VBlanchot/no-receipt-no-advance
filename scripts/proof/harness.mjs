// What every covenant proof does the same way: fund the covenant from the financier's wallet,
// check that a spend pays its relay fee, hand the node a spend and record its answer word for
// word, hold the testnet connection open for the run only, and write its section of
// docs/proofs.md on a go only.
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
//   export class Transaction { readonly id: string; }
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { withSection } from "../flow/report.mjs";
import { NETWORK, connectTestnet, offlineChain, readAccepted } from "./chain.mjs";
import { parseProofOptions } from "./inputs.mjs";
import "../src-alias.mjs";

const REPOSITORY = fileURLToPath(new URL("../../", import.meta.url));
const PROOFS_FILE = fileURLToPath(new URL("../../docs/proofs.md", import.meta.url));
export const pause = () => wait(1000);

const { reasonOf } = await import("../../src/financing-ledger/kaspa/client.ts");
const { assertOutsideRepository, loadFinancierKey } =
  await import("../../src/financing-ledger/kaspa/financier-key.ts");

/** @typedef {typeof import("../../vendor/kaspa-wasm/kaspa.js")} Sdk */
/** @typedef {{ address: string, key: import("../../vendor/kaspa-wasm/kaspa.js").PrivateKey }} Financier */
/** @typedef {Awaited<ReturnType<typeof connectTestnet>> | ReturnType<typeof offlineChain>} Chain */

/**
 * @param {Sdk} sdk
 * @param {Chain} chain
 * @param {Financier} financier
 * @param {{ address: string, amount: bigint }} output
 */
export async function lock(sdk, chain, financier, output) {
  const { transactions } = await sdk.createTransactions({
    entries: await chain.utxosOf(financier.address),
    outputs: [output],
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
 * @param {Sdk} sdk
 * @param {import("../../vendor/kaspa-wasm/kaspa.js").Transaction} transaction
 * @param {bigint} feeSompi
 */
export function assertFeeCovered(sdk, transaction, feeSompi) {
  const minimum = sdk.calculateTransactionFee(NETWORK, transaction);
  if (minimum === undefined || minimum > feeSompi) {
    throw new Error(`A fee of ${feeSompi} sompi is under the relay minimum (${minimum}).`);
  }
}

/**
 * @template {object} Planned
 * @param {Chain} chain
 * @param {Planned} planned
 * @param {import("../../vendor/kaspa-wasm/kaspa.js").Transaction} transaction
 */
export async function attempt(chain, planned, transaction) {
  try {
    await chain.submit(transaction);
    return { ...planned, txid: transaction.id, accepted: true };
  } catch (refusal) {
    // Observed on testnet-10: an Error whose message is the node's answer (the typings say string).
    return { ...planned, txid: transaction.id, accepted: false, error: reasonOf(refusal) };
  }
}

/** @param {Sdk} sdk */
function throwawayFinancier(sdk) {
  const key = new sdk.PrivateKey(sdk.Keypair.random().privateKey);
  return { address: key.toAddress(NETWORK).toString(), key };
}

/**
 * @param {{ escrowAddress: string, redeemScript: string, attempts: { label: string, txid: string }[] }} run
 */
function printDryRun(run) {
  process.stdout.write(`covenant ${run.escrowAddress}\nredeem script ${run.redeemScript}\n`);
  for (const built of run.attempts) {
    process.stdout.write(`built, not submitted: ${built.label} ${built.txid}\n`);
  }
  process.stdout.write("Dry run: nothing was submitted, docs/proofs.md was not written.\n");
}

/**
 * @template {{ escrowAddress: string, redeemScript: string, lockTxid: string, attempts: import("./verdict.mjs").Outcome[] }} Run
 * @typedef {object} Proof one proof script's own parts
 * @property {(chain: Chain, financier: Financier, supplierAddress: string) => Promise<Run>} run
 * @property {(run: Run, indexed: import("./verdict.mjs").IndexedTransaction | null) => string[]} failures
 * @property {(run: Run, indexed: import("./verdict.mjs").IndexedTransaction) => string} render
 */

/**
 * Prints what the node answered, reads the compliant spend back from the indexer, and writes the
 * section only if the verdict is empty. The file holds one section per proof script: only this
 * run's section is redone.
 *
 * @template {{ escrowAddress: string, redeemScript: string, lockTxid: string, attempts: import("./verdict.mjs").Outcome[] }} Run
 * @param {Run} run
 * @param {Proof<Run>} proof
 */
async function publishVerdict(run, proof) {
  process.stdout.write(`lock ${run.lockTxid}\n`);
  for (const made of run.attempts) {
    const outcome = made.accepted ? "ACCEPTED" : `REFUSED ${made.error}`;
    process.stdout.write(`${made.label} ${made.txid}: ${outcome}\n`);
  }
  const compliant = run.attempts.find((made) => made.compliant && made.accepted);
  const indexed =
    compliant === undefined ? null : await readAccepted({ fetch, pause }, compliant.txid);
  const failures = proof.failures(run, indexed);
  if (indexed === null || failures.length > 0) {
    throw new Error(`NO-GO, docs/proofs.md was not written:\n- ${failures.join("\n- ")}`);
  }
  mkdirSync(dirname(PROOFS_FILE), { recursive: true });
  const written = existsSync(PROOFS_FILE) ? readFileSync(PROOFS_FILE, "utf8") : "";
  writeFileSync(PROOFS_FILE, withSection(written, proof.render(run, indexed)));
  process.stdout.write(`GO: the network enforced the covenant. Written to ${PROOFS_FILE}\n`);
}

/**
 * A real run. The key file is read here and nowhere else, and only from outside the repository.
 *
 * @template {{ escrowAddress: string, redeemScript: string, lockTxid: string, attempts: import("./verdict.mjs").Outcome[] }} Run
 * @param {Sdk} sdk
 * @param {{ financierKeyFile: string, supplierAddress: string }} options
 * @param {Proof<Run>} proof
 */
async function proveOnTestnet(sdk, options, proof) {
  assertOutsideRepository(options.financierKeyFile, REPOSITORY);
  const financier = loadFinancierKey(sdk, readFileSync(options.financierKeyFile, "utf8"), NETWORK);
  const chain = await connectTestnet(sdk);
  try {
    await publishVerdict(await proof.run(chain, financier, options.supplierAddress), proof);
  } finally {
    await chain.close();
  }
}

/**
 * The whole command line of a proof script: a dry run on throwaway keys, where nothing leaves the
 * machine, unless `--submit` is given.
 *
 * @template {{ escrowAddress: string, redeemScript: string, lockTxid: string, attempts: import("./verdict.mjs").Outcome[] }} Run
 * @param {Sdk} sdk
 * @param {string[]} argv
 * @param {Proof<Run>} proof
 */
export async function runProof(sdk, argv, proof) {
  const options = parseProofOptions(argv);
  if (options.submit) {
    await proveOnTestnet(sdk, options, proof);
    return;
  }
  const financier = throwawayFinancier(sdk);
  const chain = offlineChain(sdk, financier.address);
  printDryRun(await proof.run(chain, financier, throwawayFinancier(sdk).address));
}
