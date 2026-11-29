/**
 * The choice of the ledger, from the environment: `LEDGER=mock` (the default) runs offline and
 * deterministic, `LEDGER=kaspa` writes to the testnet.
 *
 * Nothing is kept here: every call builds a new ledger, and whoever composes the application
 * holds it. The Kaspa SDK is 11 MB of WASM, so it is a function to call, never an import of this
 * module: the mock ledger, the tests and a page that only shows the mode never load it.
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import type { EscrowUtxo, SdkTransaction } from "@/financing-ledger/escrow/covenant-spend";
import { connectKaspa, type RpcSdk, type Web } from "@/financing-ledger/kaspa/client";
import {
  assertOutsideRepository,
  type KeySdk,
  loadFinancierKey,
} from "@/financing-ledger/kaspa/financier-key";
import {
  type FinancierKey,
  KaspaLedger,
  type KaspaLedgerDeps,
} from "@/financing-ledger/kaspa/kaspa-ledger";
import { type MockBook, MockLedger } from "@/financing-ledger/mock/mock-ledger";
import type { FinancingLedger } from "@/financing-ledger/types";
import type { Env } from "@/infrastructure/config/env";

type VendoredSdk = typeof import("../../vendor/kaspa-wasm/kaspa.js");

/** Fetched by `npm run sdk:fetch`, from the directory the application is started in. */
const SDK_FILE = "vendor/kaspa-wasm/kaspa.js";

/**
 * The production loader. The file is named at run time and the import is left to Node
 * (`webpackIgnore`): bundled, the SDK would look for its `.wasm` next to a chunk, where it is not.
 */
export async function loadKaspaSdk(): Promise<VendoredSdk> {
  const file = pathToFileURL(resolve(process.cwd(), SDK_FILE)).href;
  // The vendored Node.js build is CommonJS, so the whole SDK is its default export.
  const loaded: { default: VendoredSdk } = await import(/* webpackIgnore: true */ file);
  return loaded.default;
}

/**
 * Everything of the SDK that the Kaspa ledger, its client and the key loader call. `NoInfer`: a
 * coin is what the node returns (the RPC part), not the wider union the wallet accepts.
 */
type KaspaSdk<
  Tx extends SdkTransaction,
  Utxo extends EscrowUtxo,
  Key extends FinancierKey,
  Resolver,
> = RpcSdk<Tx, Utxo, Resolver> & KeySdk<Key> & KaspaLedgerDeps<Tx, NoInfer<Utxo>, Key>["sdk"];

interface LedgerWiring<Sdk> {
  readonly env: Pick<Env, "LEDGER" | "KASPA_NETWORK" | "KASPA_FINANCIER_KEY_FILE">;
  /** The clock of the mock ledger. On Kaspa, time is the network's. */
  readonly now: () => Date;
  /** Where the mock ledger keeps its escrows and transactions. On Kaspa, the chain keeps them. */
  readonly mockBook: MockBook;
  /** The indexer and the pauses of the Kaspa ledger. */
  readonly web: Web;
  /** Called for `LEDGER=kaspa` only, and once: `loadKaspaSdk` in production. */
  readonly loadSdk: () => Promise<Sdk>;
}

/**
 * The key is checked before anything is loaded or connected: a ledger that cannot sign would
 * only fail later, in the middle of a case, with funds already promised.
 */
async function kaspaLedger<
  Tx extends SdkTransaction,
  Utxo extends EscrowUtxo,
  Key extends FinancierKey,
  Resolver,
>({ env, web, loadSdk }: LedgerWiring<KaspaSdk<Tx, Utxo, Key, Resolver>>) {
  const keyFile = env.KASPA_FINANCIER_KEY_FILE;
  if (keyFile === undefined) {
    throw new Error(
      "LEDGER=kaspa needs KASPA_FINANCIER_KEY_FILE: the path of the financier's key file, as `npm run keygen` prints it, kept outside the repository.",
    );
  }
  assertOutsideRepository(keyFile, process.cwd());
  const keyFileText = await readFile(keyFile, "utf8");
  const sdk = await loadSdk();
  const network = env.KASPA_NETWORK;
  const { key } = loadFinancierKey(sdk, keyFileText, network);
  const client = await connectKaspa(sdk, { network, sleep: web.sleep });
  return new KaspaLedger({ sdk, client, web, financierKey: key, network });
}

export async function selectLedger<
  Tx extends SdkTransaction,
  Utxo extends EscrowUtxo,
  Key extends FinancierKey,
  Resolver,
>(wiring: LedgerWiring<KaspaSdk<Tx, Utxo, Key, Resolver>>): Promise<FinancingLedger> {
  return wiring.env.LEDGER === "kaspa"
    ? kaspaLedger(wiring)
    : new MockLedger(wiring.now, wiring.mockBook);
}
