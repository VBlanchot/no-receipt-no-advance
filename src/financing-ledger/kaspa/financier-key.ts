/**
 * The financier's key, read from the file `npm run keygen` prints. The file lives outside the
 * repository and its content never appears in a message: it holds a private key.
 *
 * No "@/" import here: the proof script loads this file with plain Node, which does not know the
 * alias.
 */
import { isAbsolute, relative, resolve, sep } from "node:path";

import { z } from "zod";

/** What `npm run keygen` prints. */
const KeyFile = z.object({
  network: z.string(),
  address: z.string(),
  privateKey: z.string().regex(/^[0-9a-f]{64}$/),
});

/** Rule 6 in code: a key file inside the working copy is one `git add` away from being published. */
export function assertOutsideRepository(keyFile: string, repositoryRoot: string): void {
  const fromRoot = relative(repositoryRoot, resolve(keyFile));
  // Another drive gives an absolute path; anywhere else outside starts by climbing out.
  const outside = isAbsolute(fromRoot) || fromRoot.split(sep)[0] === "..";
  if (!outside) {
    throw new Error("The key file is inside the repository: keep keys outside the working copy.");
  }
}

function jsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // The parser quotes what it failed on, and what it failed on here may be a key.
    return null;
  }
}

/** vendor/kaspa-wasm/kaspa.d.ts:6198 `toAddress(network: NetworkType | NetworkId | string): Address;` */
interface DerivesAddress {
  toAddress(network: string): { toString(): string };
}

/** d.ts:6190 `class PrivateKey`, with `constructor(key: string);` The part of the SDK called here. */
export interface KeySdk<Key extends DerivesAddress> {
  readonly PrivateKey: new (key: string) => Key;
}

/** The messages name what is expected, never what was read: the file holds a private key. */
export function loadFinancierKey<Key extends DerivesAddress>(
  sdk: KeySdk<Key>,
  keyFileText: string,
  network: string,
): { address: string; key: Key } {
  const parsed = KeyFile.safeParse(jsonOrNull(keyFileText));
  if (!parsed.success || parsed.data.network !== network) {
    throw new Error(`The key file must hold { network: "${network}", address, privateKey }.`);
  }
  const key = new sdk.PrivateKey(parsed.data.privateKey);
  if (key.toAddress(network).toString() !== parsed.data.address) {
    throw new Error("The private key of the key file is not the key of its address.");
  }
  return { address: parsed.data.address, key };
}
