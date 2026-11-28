import { createRequire } from "node:module";

import { describe, expect, it, vi } from "vitest";

import {
  NETWORK,
  awaitEscrowUtxo,
  connectTestnet,
  offlineChain,
  readAccepted,
  transactionUrl,
} from "../../../../scripts/proof/chain.mjs";

// The real vendored SDK, offline: the dry run builds real transactions on its made-up coin.
const sdk: typeof import("../../../../vendor/kaspa-wasm/kaspa.js") = createRequire(import.meta.url)(
  "../../../../vendor/kaspa-wasm/kaspa.js",
);

const TXID = "ab".repeat(32);
const OTHER_TXID = "cd".repeat(32);
const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const pause = () => Promise.resolve();

const syncedTestnet = {
  networkId: "testnet-10",
  isSynced: true,
  hasUtxoIndex: true,
  serverVersion: "2.1.0",
  virtualDaaScore: 635_000_000n,
};

/** Stands in for the SDK's RPC classes: no test opens a socket. */
function fakeSdk(info: typeof syncedTestnet) {
  const rpc = {
    url: "wss://node.example/testnet-10",
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
    getServerInfo: async () => info,
    getUtxosByAddresses: vi.fn(async (addresses: string[]) => ({ entries: addresses })),
    submitTransaction: vi.fn(async () => ({ transactionId: TXID })),
  };
  const RpcClient = vi.fn(function () {
    return rpc;
  });
  // The resolver is only handed to the client: any constructor will do.
  return { rpc, sdk: { RpcClient, Resolver: Object } };
}

describe("the network of the proof", () => {
  it("is a testnet, and the read-back goes through the indexer of that testnet", () => {
    expect(NETWORK).toBe("testnet-10");
    expect(transactionUrl(TXID)).toBe(
      `https://api-tn10.kaspa.org/transactions/${TXID}?inputs=true&outputs=true&resolve_previous_outpoints=light`,
    );
  });
});

describe("connectTestnet", () => {
  it("asks for a testnet-10 node and describes the one it got", async () => {
    const fake = fakeSdk(syncedTestnet);

    const chain = await connectTestnet(fake.sdk);

    expect(fake.sdk.RpcClient).toHaveBeenCalledWith(
      expect.objectContaining({ networkId: "testnet-10" }),
    );
    expect(chain.node).toBe("wss://node.example/testnet-10 (kaspad 2.1.0)");
    expect(chain.daaScore).toBe(635_000_000n);
  });

  it("reads the UTXOs of one address and submits without ever allowing an orphan", async () => {
    const fake = fakeSdk(syncedTestnet);
    const chain = await connectTestnet(fake.sdk);
    const transaction = { id: TXID };

    await expect(chain.utxosOf(SUPPLIER)).resolves.toEqual([SUPPLIER]);
    await expect(chain.submit(transaction)).resolves.toBe(TXID);
    expect(fake.rpc.submitTransaction).toHaveBeenCalledWith({ transaction, allowOrphan: false });
  });

  it.each([
    ["on mainnet", { networkId: "mainnet" }],
    ["on another testnet", { networkId: "testnet-11" }],
    ["still syncing", { isSynced: false }],
    ["without a UTXO index", { hasUtxoIndex: false }],
  ])("refuses a node %s and hangs up", async (_case, patch) => {
    const fake = fakeSdk({ ...syncedTestnet, ...patch });

    await expect(connectTestnet(fake.sdk)).rejects.toThrow(/Refused/);
    expect(fake.rpc.disconnect).toHaveBeenCalledOnce();
  });

  it("hangs up when asked to", async () => {
    const fake = fakeSdk(syncedTestnet);

    await (await connectTestnet(fake.sdk)).close();

    expect(fake.rpc.disconnect).toHaveBeenCalledOnce();
  });
});

describe("offlineChain", () => {
  const financier = sdk.Keypair.random().toAddress(NETWORK).toString();

  it("gives the financier one made-up coin and nobody else anything", async () => {
    const chain = offlineChain(sdk, financier);

    await expect(chain.utxosOf(financier)).resolves.toHaveLength(1);
    await expect(chain.utxosOf(SUPPLIER)).resolves.toEqual([]);
    expect(chain.node).toMatch(/dry run/);
    await expect(chain.close()).resolves.toBeUndefined();
  });

  it("lets the next transaction spend what a submitted one pays, without sending anything", async () => {
    const chain = offlineChain(sdk, financier);
    const payment = sdk.createTransaction(
      await chain.utxosOf(financier),
      [{ address: SUPPLIER, amount: 200_000_000n }],
      0n,
    );

    await expect(chain.submit(payment)).resolves.toBe(payment.id);

    const [received] = await chain.utxosOf(SUPPLIER);
    expect(received?.outpoint).toEqual({ transactionId: payment.id, index: 0 });
    expect(received?.amount).toBe(200_000_000n);
  });
});

describe("awaitEscrowUtxo", () => {
  const escrow = { address: "kaspatest:escrow", lockTxid: TXID };
  const locked = { outpoint: { transactionId: TXID } };
  const stale = { outpoint: { transactionId: OTHER_TXID } };

  it("waits until the output of this very lock shows up at the escrow address", async () => {
    const utxosOf = vi
      .fn<(address: string) => Promise<(typeof locked)[]>>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([stale])
      .mockResolvedValue([stale, locked]);

    await expect(awaitEscrowUtxo({ utxosOf }, escrow, pause)).resolves.toBe(locked);
    expect(utxosOf).toHaveBeenCalledTimes(3);
    expect(utxosOf).toHaveBeenCalledWith(escrow.address);
  });

  it("gives up, naming the lock, when its output never shows up", async () => {
    const utxosOf = async () => [stale];

    await expect(awaitEscrowUtxo({ utxosOf }, escrow, pause)).rejects.toThrow(TXID);
  });
});

describe("readAccepted", () => {
  const response = (ok: boolean, body: unknown) => ({ ok, json: async () => body });
  const accepted = { transaction_id: TXID, is_accepted: true };

  it("polls the indexer past the 404 and the not-yet-accepted answers", async () => {
    const fetch = vi
      .fn<(url: string) => Promise<ReturnType<typeof response>>>()
      .mockResolvedValueOnce(response(false, { detail: "Transaction not found" }))
      .mockResolvedValueOnce(response(true, { transaction_id: TXID, is_accepted: false }))
      .mockResolvedValue(response(true, accepted));

    await expect(readAccepted({ fetch, pause }, TXID)).resolves.toBe(accepted);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch).toHaveBeenCalledWith(transactionUrl(TXID));
  });

  it("gives up when the transaction is never reported as accepted", async () => {
    const fetch = async () => response(false, {});

    await expect(readAccepted({ fetch, pause }, TXID)).rejects.toThrow(/not reported as accepted/);
  });
});
