// Prints a throwaway keypair as JSON, to be funded from the testnet faucet only.
//
// Vendored SDK signatures used here, copied from vendor/kaspa-wasm/kaspa.d.ts (rusty-kaspa v2.0.1):
//   export class Keypair {
//     static random(): Keypair;
//     toAddress(network: NetworkType | NetworkId | string): Address;
//     readonly privateKey: string;
//   }
//   export class Address {
//     toString(): string;
//   }
import { pathToFileURL } from "node:url";

import { loadEnv } from "../src/infrastructure/config/env.ts";

/**
 * @typedef {object} KeypairSdk the part of the vendored SDK this script calls
 * @property {{ random(): { privateKey: string, toAddress(network: string): { toString(): string } } }} Keypair
 */

/**
 * @param {KeypairSdk} sdk
 * @param {Record<string, string | undefined>} rawEnv
 */
export function generateKeypair(sdk, rawEnv) {
  // The SDK itself would happily derive a mainnet address: `loadEnv` is the single place that
  // refuses any network that is not a testnet, and it runs before a key exists.
  const network = loadEnv(rawEnv).KASPA_NETWORK;
  const keypair = sdk.Keypair.random();
  return {
    network,
    address: keypair.toAddress(network).toString(),
    privateKey: keypair.privateKey,
  };
}

async function main() {
  // The vendored Node.js build is CommonJS, so the whole SDK is its default export.
  const { default: sdk } = await import("../vendor/kaspa-wasm/kaspa.js");
  process.stdout.write(`${JSON.stringify(generateKeypair(sdk, process.env), null, 2)}\n`);
}

// Tests import this module for its function: only a direct run may print a private key.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
