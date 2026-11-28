// The first flow bound to a real decision receipt on testnet-10, through the application's own
// workflow and Kaspa ledger: a demo invoice is decided, its advance is locked at the address
// derived from the receipt, a forged receipt and a redirected spend are refused, the advance is
// paid and read back. A second escrow is locked and never advanced, to take its funds back after
// its deadline, and to be refused before.
//
//   node scripts/run-tn10-flow.mjs
//     dry run: offline, throwaway key, everything built and signed, nothing submitted or written
//   node scripts/run-tn10-flow.mjs --submit --financier-key <file>
//     real run on testnet-10; writes the receipts and its section of docs/proofs.md only if
//     every refusal and every acceptance is the expected one
//
// Vendored SDK signatures used here, copied from vendor/kaspa-wasm/kaspa.d.ts (rusty-kaspa v2.0.1):
//   export class RpcClient { constructor(config?: IRpcConfig | null); disconnect(): Promise<void>;
//     getServerInfo(request?: IGetServerInfoRequest | null): Promise<IGetServerInfoResponse>;
//     readonly url: string | undefined; }
//   export interface IGetServerInfoResponse { serverVersion: string; virtualDaaScore: bigint; ... }
//   export class Keypair { static random(): Keypair; readonly privateKey: string; }
//   export class PrivateKey { constructor(key: string);
//     toAddress(network: NetworkType | NetworkId | string): Address; }
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { parseFlowOptions } from "./flow/options.mjs";
import { NETWORK, offlineChain } from "./proof/chain.mjs";

const REPOSITORY = fileURLToPath(new URL("../", import.meta.url));
const DOCS = new URL("../docs/", import.meta.url);
const PROOFS_FILE = fileURLToPath(new URL("proofs.md", DOCS));
/** Where the receipts are published, relative to docs/: the links of proofs.md point there. */
const RECEIPT_FILES = {
  advance: "proofs/tn10-advance-receipt.json",
  expiry: "proofs/tn10-expiry-receipt.json",
};
const PAUSE_MS = 1_000;
const pause = () => sleep(PAUSE_MS);

// Read first: a wrong command line must stop the script before the SDK is even loaded.
const options = parseFlowOptions(process.argv.slice(2));
/** A dry run's chain takes everything, so it must not be read as a node's acceptance. */
const TAKEN = options.submit ? "ACCEPTED" : "BUILT, NOT SUBMITTED";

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
const { connectKaspa } = await import("../src/financing-ledger/kaspa/client.ts");
const { assertOutsideRepository, loadFinancierKey } =
  await import("../src/financing-ledger/kaspa/financier-key.ts");
const { KaspaLedger } = await import("../src/financing-ledger/kaspa/kaspa-ledger.ts");
const { readAdvance, readRefund, runAdvance, runExpiry } = await import("./flow/onchain.mjs");
const { receiptJson, renderFlow, withSection } = await import("./flow/report.mjs");
const { advanceFailures, expiryFailures } = await import("./flow/verdict.mjs");

/** @typedef {import("./flow/onchain.mjs").Bench} Bench */

/**
 * @param {Pick<Bench, "client" | "web" | "financier" | "pause" | "daaScore">} parts
 * @returns {Bench}
 */
function benchOf(parts) {
  const { client, web, financier } = parts;
  const ledger = new KaspaLedger({
    sdk,
    client,
    web,
    financierKey: financier.key,
    network: NETWORK,
  });
  return { ...parts, sdk, ledger, now: () => new Date() };
}

/**
 * A dry run has no node and no clock: the made-up score doubles at each pause, so the wait for a
 * deadline ends at once, and the indexer is never asked since nothing was submitted.
 */
function offlineBench() {
  const key = new sdk.PrivateKey(sdk.Keypair.random().privateKey);
  const financier = { address: key.toAddress(NETWORK).toString(), key };
  const chain = offlineChain(sdk, financier.address);
  let score = chain.daaScore;
  const offline = () => Promise.reject(new Error("A dry run reads nothing from the network."));
  return benchOf({
    client: chain,
    web: { fetch: offline, sleep: async () => {} },
    financier,
    pause: async () => {
      score *= 2n;
    },
    daaScore: async () => score,
  });
}

/**
 * The application's own client, on one node. `connectKaspa` builds its RpcClient and keeps it;
 * the run also needs that same node's name and clock, and to hang up at the end, so the client
 * is handed back by the constructor it is given.
 *
 * @param {Bench["financier"]} financier
 */
async function testnetBench(financier) {
  /** @type {InstanceType<typeof sdk.RpcClient>[]} */
  const opened = [];
  const RpcClient = function (config) {
    opened.push(new sdk.RpcClient(config));
    return opened[0];
  };
  const client = await connectKaspa({ ...sdk, RpcClient }, { network: NETWORK, sleep });
  const [rpc] = opened;
  const { serverVersion } = await rpc.getServerInfo();
  const bench = benchOf({
    client,
    web: { fetch: (url) => fetch(url), sleep },
    financier,
    pause,
    daaScore: async () => (await rpc.getServerInfo()).virtualDaaScore,
  });
  return { bench, node: `${rpc.url} (kaspad ${serverVersion})`, close: () => rpc.disconnect() };
}

/** @param {string} line */
const say = (line) => process.stdout.write(`${line}\n`);

/** @param {{ accepted: boolean, txid?: string, error?: string }} outcome */
const told = (outcome) =>
  outcome.accepted ? `${TAKEN} ${outcome.txid}` : `REFUSED ${outcome.error}`;

/**
 * Told as soon as it is known: if a later step fails, the ids of what did happen are not lost.
 *
 * @param {Awaited<ReturnType<typeof runAdvance>>} advance
 */
function tellAdvance(advance) {
  say(`advance escrow ${advance.escrow.address}, locked by ${advance.escrow.lockTxid}`);
  say(`forged receipt: ${told(advance.tampered)}`);
  advance.attempts.forEach((made) => say(`${made.label}: ${told(made)}`));
  return advance;
}

/** @param {Awaited<ReturnType<typeof runExpiry>>} expiry */
function tellExpiry(expiry) {
  say(`expiry escrow ${expiry.escrow.address}, locked by ${expiry.escrow.lockTxid}`);
  say(`refund before the deadline (DAA ${expiry.early.daaScore}): ${told(expiry.early)}`);
  say(`refund after the deadline (DAA ${expiry.late.daaScore}): ${told(expiry.late)}`);
  return expiry;
}

async function dryRun() {
  const bench = offlineBench();
  tellAdvance(await runAdvance(bench));
  tellExpiry(await runExpiry(bench));
  say("Dry run: everything above was built and signed against a chain that checks nothing.");
  say("Nothing was submitted, and nothing was written.");
}

/** @param {{ startedAt: string, node: string, financierAddress: string, ledgerMode: string, advance: object, expiry: object }} flow */
async function record(flow) {
  mkdirSync(new URL("proofs/", DOCS), { recursive: true });
  for (const { run, receiptFile } of [flow.advance, flow.expiry]) {
    const file = fileURLToPath(new URL(receiptFile, DOCS));
    writeFileSync(file, await receiptJson(run.receipt, file));
  }
  writeFileSync(PROOFS_FILE, withSection(readFileSync(PROOFS_FILE, "utf8"), renderFlow(flow)));
}

/** @param {string} financierKeyFile */
async function realRun(financierKeyFile) {
  assertOutsideRepository(financierKeyFile, REPOSITORY);
  const financier = loadFinancierKey(sdk, readFileSync(financierKeyFile, "utf8"), NETWORK);
  const startedAt = new Date().toISOString();
  const { bench, node, close } = await testnetBench(financier);
  try {
    const advance = tellAdvance(await runAdvance(bench));
    const expiry = tellExpiry(await runExpiry(bench));
    const read = await readAdvance(bench, advance);
    const refund = await readRefund(bench, expiry);
    const failures = [
      ...advanceFailures(advance, read),
      ...expiryFailures(expiry, refund, financier.address),
    ];
    if (failures.length > 0) {
      throw new Error(`The flow is not recorded:\n- ${failures.join("\n- ")}`);
    }
    await record({
      startedAt,
      node,
      ledgerMode: bench.ledger.mode,
      financierAddress: financier.address,
      advance: { run: advance, read, receiptFile: RECEIPT_FILES.advance },
      expiry: { run: expiry, refund, receiptFile: RECEIPT_FILES.expiry },
    });
    say(`Recorded in ${PROOFS_FILE}`);
  } finally {
    await close();
  }
}

await (options.submit ? realRun(options.financierKeyFile) : dryRun());
