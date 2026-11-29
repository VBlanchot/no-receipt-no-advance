import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { loadKaspaSdk, selectLedger } from "@/financing-ledger/index";
import { KaspaLedger } from "@/financing-ledger/kaspa/kaspa-ledger";
import { MockLedger } from "@/financing-ledger/mock/mock-ledger";
import { loadEnv } from "@/infrastructure/config/env";

import { DEADLINE } from "../../fixtures/batipro";
import {
  fakeChain,
  fakeWeb,
  FINANCIER,
  NETWORK,
  receiptWith,
  sdk,
  SUPPLIER,
} from "../../fixtures/fake-kaspa";
import { memoryMockBook } from "../../fixtures/database";

/** The mock ledger is the default: it is handed a book, the Kaspa ledger ignores it. */
const mockBook = await memoryMockBook();

const now = () => new Date("2026-11-28T10:00:00Z");
const WALLET = 2_000_000_000_000n;
/** The key of the fixture's financier: it guards nothing. */
const PRIVATE_KEY = "01".repeat(32);

type Transaction = InstanceType<typeof sdk.Transaction>;

/**
 * The SDK as the loader hands it over, with a node that lives in memory: the real SDK still
 * builds and signs, and nothing opens a socket.
 */
function offlineSdk() {
  const chain = fakeChain(WALLET);
  const connections: { networkId: string }[] = [];
  class Resolver {
    readonly resolves = "no node: the chain is in memory";
  }
  class RpcClient {
    constructor(config: { resolver: Resolver; networkId: string }) {
      connections.push({ networkId: config.networkId });
    }
    async connect(_options: { strategy: number; timeoutDuration: number }) {}
    async getServerInfo() {
      return { networkId: NETWORK, isSynced: true, hasUtxoIndex: true };
    }
    async getUtxosByAddresses([address = ""]: string[]) {
      return { entries: await chain.client.utxosOf(address) };
    }
    async submitTransaction(request: { transaction: Transaction; allowOrphan: boolean }) {
      return { transactionId: await chain.client.submit(request.transaction) };
    }
  }
  const loadSdk = vi.fn(async () => ({ ...sdk, RpcClient, Resolver }));
  return { loadSdk, chain, connections };
}

let keyDirectory = "";
const keyFileHolding = async (name: string, content: Record<string, string>) => {
  const file = join(keyDirectory, name);
  await writeFile(file, JSON.stringify(content));
  return file;
};

beforeAll(async () => {
  // Outside the repository, where a key file belongs.
  keyDirectory = await mkdtemp(join(tmpdir(), "nrna-financier-"));
});

afterAll(async () => {
  await rm(keyDirectory, { recursive: true });
});

describe("selectLedger on the default environment", () => {
  it("returns the offline mock ledger, without loading the Kaspa SDK", async () => {
    const { loadSdk } = offlineSdk();

    const ledger = await selectLedger({ env: loadEnv({}), now, web: fakeWeb(), mockBook, loadSdk });

    expect(ledger).toBeInstanceOf(MockLedger);
    expect(ledger.mode).toBe("mock");
    expect(loadSdk).not.toHaveBeenCalled();
  });

  it("gives the mock ledger the clock it was handed", async () => {
    const { loadSdk } = offlineSdk();
    const ledger = await selectLedger({ env: loadEnv({}), now, web: fakeWeb(), mockBook, loadSdk });
    const receipt = receiptWith();

    const escrow = await ledger.lockFunds(receipt, DEADLINE);
    const { txid } = await ledger.releaseAdvance(escrow, receipt);

    expect(await ledger.readAnchor(txid)).toMatchObject({ anchoredAt: now().toISOString() });
  });

  it("builds a new ledger at every call: no instance is kept in the module", async () => {
    const wiring = {
      env: loadEnv({}),
      now,
      web: fakeWeb(),
      mockBook,
      loadSdk: offlineSdk().loadSdk,
    };

    expect(await selectLedger(wiring)).not.toBe(await selectLedger(wiring));
  });
});

describe("selectLedger with LEDGER=kaspa", () => {
  const kaspaEnv = (keyFile?: string) =>
    loadEnv({ LEDGER: "kaspa", KASPA_FINANCIER_KEY_FILE: keyFile });

  it("refuses to start without the financier's key file, and says which variable is missing", async () => {
    const { loadSdk } = offlineSdk();

    const starting = selectLedger({ env: kaspaEnv(), now, web: fakeWeb(), mockBook, loadSdk });

    await expect(starting).rejects.toThrow(/LEDGER=kaspa needs KASPA_FINANCIER_KEY_FILE/);
    expect(loadSdk).not.toHaveBeenCalled();
  });

  it("refuses a key file kept inside the repository, before reading it", async () => {
    const { loadSdk } = offlineSdk();
    const env = kaspaEnv(join("keys", "financier.json"));

    const starting = selectLedger({ env, now, web: fakeWeb(), mockBook, loadSdk });

    await expect(starting).rejects.toThrow(/inside the repository/);
    expect(loadSdk).not.toHaveBeenCalled();
  });

  it("refuses a key file whose key is not the key of its address, and connects to nothing", async () => {
    const { loadSdk, connections } = offlineSdk();
    const keyFile = await keyFileHolding("stolen.json", {
      network: NETWORK,
      address: SUPPLIER,
      privateKey: PRIVATE_KEY,
    });

    const starting = selectLedger({
      env: kaspaEnv(keyFile),
      now,
      web: fakeWeb(),
      mockBook,
      loadSdk,
    });

    await expect(starting).rejects.toThrow(/not the key of its address/);
    expect(connections).toEqual([]);
  });

  it("loads the SDK once and returns a Kaspa ledger that locks funds in a covenant", async () => {
    const { loadSdk, chain, connections } = offlineSdk();
    const keyFile = await keyFileHolding("financier.json", {
      network: NETWORK,
      address: FINANCIER,
      privateKey: PRIVATE_KEY,
    });

    const ledger = await selectLedger({
      env: kaspaEnv(keyFile),
      now,
      web: fakeWeb(),
      mockBook,
      loadSdk,
    });
    const escrow = await ledger.lockFunds(receiptWith(), DEADLINE);

    expect(ledger).toBeInstanceOf(KaspaLedger);
    expect(ledger.mode).toBe("kaspa");
    expect(loadSdk).toHaveBeenCalledTimes(1);
    expect(connections).toEqual([{ networkId: NETWORK }]);
    expect(escrow.mode).toBe("covenant");
    expect(chain.submitted.map((transaction) => transaction.id)).toEqual([escrow.lockTxid]);
  });
});

describe("loadKaspaSdk", () => {
  it("is a loader selectLedger accepts: the vendored SDK has everything the Kaspa ledger calls", async () => {
    const wiring = { env: loadEnv({}), now, web: fakeWeb(), mockBook, loadSdk: loadKaspaSdk };

    // Compiled against the SDK's own typings; on the mock ledger nothing is loaded.
    expect((await selectLedger(wiring)).mode).toBe("mock");
  });

  it("loads the vendored SDK of the repository, the one that derives the financier's address", async () => {
    const loaded = await loadKaspaSdk();

    expect(new loaded.PrivateKey(PRIVATE_KEY).toAddress(NETWORK).toString()).toBe(FINANCIER);
  });
});
