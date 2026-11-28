// What the covenant proof is given: its command line and, for a real run, the financier's key.
// The key comes from a file outside the repository and never appears in a message.
//
// Vendored SDK signatures used here, copied from vendor/kaspa-wasm/kaspa.d.ts (rusty-kaspa v2.0.1):
//   export class PrivateKey {
//     constructor(key: string);
//     toAddress(network: NetworkType | NetworkId | string): Address;
//   }
import { isAbsolute, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";

import { z } from "zod";

const USAGE =
  "Usage: node scripts/prove-covenant.mjs [--submit --financier-key <file> --supplier <address>]";

/** What `npm run keygen` prints. */
const KeyFile = z.object({
  network: z.string(),
  address: z.string(),
  privateKey: z.string().regex(/^[0-9a-f]{64}$/),
});

/**
 * Without `--submit` nothing leaves the machine, so a real key has no business there: the dry
 * run refuses it instead of ignoring it.
 *
 * @param {string[]} argv
 * @returns {{ submit: false } | { submit: true, financierKeyFile: string, supplierAddress: string }}
 */
export function parseProofOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    strict: true,
    allowPositionals: false,
    options: {
      submit: { type: "boolean", default: false },
      "financier-key": { type: "string" },
      supplier: { type: "string" },
    },
  });
  const given = [values["financier-key"], values.supplier];
  if (!values.submit) {
    if (given.some((value) => value !== undefined)) {
      throw new Error(`A dry run draws its own throwaway keys and takes no argument. ${USAGE}`);
    }
    return { submit: false };
  }
  const [financierKeyFile, supplierAddress] = given;
  if (financierKeyFile === undefined || supplierAddress === undefined) {
    throw new Error(`--submit needs the financier's key file and the supplier's address. ${USAGE}`);
  }
  return { submit: true, financierKeyFile, supplierAddress };
}

/**
 * Rule 6 in code: a key file inside the working copy is one `git add` away from being published.
 *
 * @param {string} keyFile
 * @param {string} repositoryRoot
 */
export function assertOutsideRepository(keyFile, repositoryRoot) {
  const fromRoot = relative(repositoryRoot, resolve(keyFile));
  // Another drive gives an absolute path; anywhere else outside starts by climbing out.
  const outside = isAbsolute(fromRoot) || fromRoot.split(sep)[0] === "..";
  if (!outside) {
    throw new Error("The key file is inside the repository: keep keys outside the working copy.");
  }
}

/** @param {string} text */
function jsonOrNull(text) {
  try {
    return JSON.parse(text);
  } catch {
    // The parser quotes what it failed on, and what it failed on here may be a key.
    return null;
  }
}

/**
 * @typedef {object} KeySdk the part of the vendored SDK this module calls
 * @property {new (key: string) => { toAddress(network: string): { toString(): string } }} PrivateKey
 */

/**
 * The messages name what is expected, never what was read: the file holds a private key.
 *
 * @template {KeySdk} Sdk
 * @param {Sdk} sdk
 * @param {string} keyFileText
 * @param {string} network
 * @returns {{ address: string, key: InstanceType<Sdk["PrivateKey"]> }}
 */
export function loadFinancierKey(sdk, keyFileText, network) {
  const parsed = KeyFile.safeParse(jsonOrNull(keyFileText));
  if (!parsed.success || parsed.data.network !== network) {
    throw new Error(`The key file must hold { network: "${network}", address, privateKey }.`);
  }
  const key = /** @type {InstanceType<Sdk["PrivateKey"]>} */ (
    new sdk.PrivateKey(parsed.data.privateKey)
  );
  if (key.toAddress(network).toString() !== parsed.data.address) {
    throw new Error("The private key of the key file is not the key of its address.");
  }
  return { address: parsed.data.address, key };
}
