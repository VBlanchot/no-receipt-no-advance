import { describe, expect, expectTypeOf, it, vi } from "vitest";

import { connectKaspa, KaspaClientError, readTransaction } from "@/financing-ledger/kaspa/client";

type Sdk = typeof import("../../../../vendor/kaspa-wasm/kaspa.js");

const NETWORK = "testnet-10";
const FINANCIER = "kaspatest:qzvq27nekxvjq57ppff4sl0dq4s8y0xc0zcmalalddewurz7v8wcu5rcg6mxn";
const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
const ESCROW = "kaspatest:pqkz8zgere662kl04rp5vmgcgsjvsv5ka4wx847w2gpe9aqc2f267jj9v9k9k";
const LOCK_TXID = "52102d8886ef067bb122d31c811fc7a6d52ba889d4daafabd5f912d0b5e91736";
const ADVANCE_TXID = "4fb726fb3780e878c713f49d455fa39e1b69e148e12adffe827380a6a81b32a0";
const PAYLOAD = "41494131cb35bcd4bd2059c3284dd8876bc7b7b313590448e8bd35a3b444db45045b71a7";

// The words of the SDK and of a testnet-10 node, as observed: a bare string when a socket cannot
// open, an Error once it has dropped, and the refusal recorded in docs/proofs.md.
const CANNOT_CONNECT = "wRPC -> WebSocket -> Unable to connect to wss://node.example";
const SOCKET_DROPPED = new Error("RPC Server (remote error) -> WebSocket is not connected");
const NODE_REFUSAL = `RPC Server (remote error) -> Rejected transaction ${ADVANCE_TXID}: failed to verify the signature script: script ran, but verification failed`;

const synced = {
  networkId: NETWORK,
  isSynced: true,
  hasUtxoIndex: true,
};
const utxo = { outpoint: { transactionId: LOCK_TXID, index: 1 }, amount: 699_598_990_600n };
const transaction = { id: ADVANCE_TXID };

/** Records the pauses instead of taking them: no test waits. */
function napRecorder() {
  const naps: number[] = [];
  return { naps, sleep: async (ms: number) => void naps.push(ms) };
}

const publicResolver = { resolves: "public nodes" };

/** Stands in for the SDK's RPC classes: no test opens a socket. */
function fakeSdk() {
  const rpc = {
    connect: vi.fn(async (_options: { strategy: number; timeoutDuration: number }) => {}),
    getServerInfo: vi.fn(async () => synced),
    getUtxosByAddresses: vi.fn(async (_addresses: string[]) => ({ entries: [utxo] })),
    submitTransaction: vi.fn(
      async (_request: { transaction: typeof transaction; allowOrphan: boolean }) => ({
        transactionId: ADVANCE_TXID,
      }),
    ),
  };
  // Built without arguments, the SDK's resolver is the public, community-run one.
  const Resolver = vi.fn(function () {
    return publicResolver;
  });
  const RpcClient = vi.fn(function (_config: { resolver: object; networkId: string }) {
    return rpc;
  });
  return { rpc, sdk: { RpcClient, Resolver, ConnectStrategy: { Retry: 0, Fallback: 1 } } };
}

async function connected() {
  const node = fakeSdk();
  const pauses = napRecorder();
  const client = await connectKaspa(node.sdk, { network: NETWORK, sleep: pauses.sleep });
  return { ...node, ...pauses, client };
}

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("Expected a refusal.");
    },
    (error: unknown) => error,
  );

describe("connectKaspa", () => {
  it("fits the vendored SDK as it is typed, with its own transactions and UTXOs", () => {
    type Tx = Sdk["Transaction"]["prototype"];
    type Utxo = Sdk["UtxoEntryReference"]["prototype"];

    type Resolver = Sdk["Resolver"]["prototype"];

    expectTypeOf<Sdk>().toExtend<Parameters<typeof connectKaspa<Tx, Utxo, Resolver>>[0]>();
  });

  it("asks the public resolver for a node of the configured network", async () => {
    const { sdk, rpc } = await connected();

    expect(sdk.Resolver).toHaveBeenCalledExactlyOnceWith();
    expect(sdk.RpcClient).toHaveBeenCalledExactlyOnceWith({
      resolver: publicResolver,
      networkId: NETWORK,
    });
    // Fallback: a failed first connection comes back as an error instead of blocking for ever.
    expect(rpc.connect).toHaveBeenCalledExactlyOnceWith({
      strategy: sdk.ConnectStrategy.Fallback,
      timeoutDuration: expect.any(Number),
    });
  });

  it("tries again after a failed connection, waiting longer each time", async () => {
    const { sdk, rpc } = fakeSdk();
    const { naps, sleep } = napRecorder();
    rpc.connect.mockRejectedValueOnce(CANNOT_CONNECT).mockRejectedValueOnce(CANNOT_CONNECT);

    const client = await connectKaspa(sdk, { network: NETWORK, sleep });

    expect(rpc.connect).toHaveBeenCalledTimes(3);
    expect(naps).toEqual([500, 1000]);
    await expect(client.utxosOf(FINANCIER)).resolves.toEqual([utxo]);
  });

  it("gives up after four attempts and says why", async () => {
    const { sdk, rpc } = fakeSdk();
    const { naps, sleep } = napRecorder();
    rpc.connect.mockRejectedValue(CANNOT_CONNECT);

    const error = await failure(connectKaspa(sdk, { network: NETWORK, sleep }));

    expect(error).toBeInstanceOf(KaspaClientError);
    expect(error).toMatchObject({ code: "UNAVAILABLE", cause: CANNOT_CONNECT });
    expect(String(error)).toContain(CANNOT_CONNECT);
    expect(rpc.connect).toHaveBeenCalledTimes(4);
    expect(naps).toEqual([500, 1000, 2000]);
  });
});

describe("reading the UTXOs of an address", () => {
  it("returns what the node holds for that address", async () => {
    const { client, rpc } = await connected();

    await expect(client.utxosOf(FINANCIER)).resolves.toEqual([utxo]);
    expect(rpc.getUtxosByAddresses).toHaveBeenCalledExactlyOnceWith([FINANCIER]);
  });

  it("reads again when the socket had dropped", async () => {
    const { client, rpc, naps } = await connected();
    rpc.getUtxosByAddresses.mockRejectedValueOnce(SOCKET_DROPPED);

    await expect(client.utxosOf(FINANCIER)).resolves.toEqual([utxo]);
    expect(naps).toEqual([500]);
  });

  it("gives up on a node that stays silent", async () => {
    const { client, rpc } = await connected();
    rpc.getUtxosByAddresses.mockRejectedValue(SOCKET_DROPPED);

    const error = await failure(client.utxosOf(FINANCIER));

    expect(error).toMatchObject({ code: "UNAVAILABLE", cause: SOCKET_DROPPED });
    expect(rpc.getUtxosByAddresses).toHaveBeenCalledTimes(4);
  });
});

describe("submitting a transaction", () => {
  it("returns the id the node gave it, and never submits an orphan", async () => {
    const { client, rpc } = await connected();

    await expect(client.submit(transaction)).resolves.toBe(ADVANCE_TXID);
    expect(rpc.submitTransaction).toHaveBeenCalledExactlyOnceWith({
      transaction,
      allowOrphan: false,
    });
  });

  it.each([
    ["is still syncing", { ...synced, isSynced: false }],
    ["has no UTXO index", { ...synced, hasUtxoIndex: false }],
    ["is on testnet-11", { ...synced, networkId: "testnet-11" }],
  ])("refuses to write to a node that %s", async (reason, info) => {
    const { client, rpc } = await connected();
    rpc.getServerInfo.mockResolvedValue(info);

    const error = await failure(client.submit(transaction));

    expect(error).toBeInstanceOf(KaspaClientError);
    expect(error).toMatchObject({ code: "NODE_NOT_READY" });
    expect(String(error)).toContain(reason);
    expect(rpc.submitTransaction).not.toHaveBeenCalled();
  });

  it("submits nothing when the node cannot even say whether it is synced", async () => {
    const { client, rpc } = await connected();
    rpc.getServerInfo.mockRejectedValue(SOCKET_DROPPED);

    const error = await failure(client.submit(transaction));

    expect(error).toMatchObject({ code: "UNAVAILABLE" });
    expect(rpc.submitTransaction).not.toHaveBeenCalled();
  });

  it("reports the node's refusal in the node's words, without insisting", async () => {
    const { client, rpc, naps } = await connected();
    rpc.submitTransaction.mockRejectedValue(NODE_REFUSAL);

    const error = await failure(client.submit(transaction));

    expect(error).toBeInstanceOf(KaspaClientError);
    expect(error).toMatchObject({ code: "REJECTED", message: NODE_REFUSAL });
    expect(rpc.submitTransaction).toHaveBeenCalledTimes(1);
    expect(naps).toEqual([]);
  });

  it("does not resend a transaction that may already have gone through", async () => {
    const { client, rpc } = await connected();
    rpc.submitTransaction.mockRejectedValue(SOCKET_DROPPED);

    const error = await failure(client.submit(transaction));

    expect(error).toMatchObject({ code: "UNAVAILABLE", cause: SOCKET_DROPPED });
    expect(rpc.submitTransaction).toHaveBeenCalledTimes(1);
  });
});

/** The advance of docs/proofs.md as api-tn10.kaspa.org returns it, less the fields nobody reads. */
const indexedAdvance = {
  transaction_id: ADVANCE_TXID,
  payload: PAYLOAD,
  block_time: 1795865174369,
  version: 0,
  is_accepted: true,
  inputs: [
    {
      previous_outpoint_hash: LOCK_TXID,
      previous_outpoint_index: "0",
      previous_outpoint_address: ESCROW,
      previous_outpoint_amount: 200300000,
    },
  ],
  outputs: [{ index: 0, amount: 200000000, script_public_key_address: SUPPLIER }],
};

const answer = (status: number, body: unknown) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});
const found = (body: unknown) => answer(200, body);

/** Stands in for the indexer: answers in order, then keeps giving the last one. */
function fakeWeb(...answers: (ReturnType<typeof answer> | Error)[]) {
  const fetch = vi.fn(async (_url: string) => {
    const next = answers.length > 1 ? answers.shift() : answers[0];
    if (next === undefined || next instanceof Error) {
      throw next ?? new Error("No answer was prepared.");
    }
    return next;
  });
  return { fetch, ...napRecorder() };
}

describe("readTransaction", () => {
  it("reads a transaction back from the testnet-10 indexer, with what it spends", async () => {
    const web = fakeWeb(found(indexedAdvance));

    await expect(readTransaction(web, ADVANCE_TXID)).resolves.toEqual({
      txid: ADVANCE_TXID,
      accepted: true,
      payload: PAYLOAD,
      blockTime: "2026-11-28T11:26:14.369Z",
      inputs: [{ address: ESCROW, amountSompi: 200_300_000n }],
      outputs: [{ address: SUPPLIER, amountSompi: 200_000_000n }],
    });
    expect(web.fetch).toHaveBeenCalledExactlyOnceWith(
      `https://api-tn10.kaspa.org/transactions/${ADVANCE_TXID}?inputs=true&outputs=true&resolve_previous_outpoints=light`,
    );
  });

  it("answers null for a transaction the indexer does not know, without insisting", async () => {
    const web = fakeWeb(answer(404, { detail: "Transaction not found" }));

    await expect(readTransaction(web, ADVANCE_TXID)).resolves.toBeNull();
    expect(web.fetch).toHaveBeenCalledTimes(1);
  });

  it("reads a transaction that spends nothing and carries no payload", async () => {
    const coinbase = { ...indexedAdvance, is_accepted: false, payload: null, inputs: null };

    await expect(readTransaction(fakeWeb(found(coinbase)), ADVANCE_TXID)).resolves.toMatchObject({
      accepted: false,
      payload: null,
      inputs: [],
    });
  });

  it("keeps an input the indexer could not resolve, as unknown", async () => {
    const unresolved = {
      ...indexedAdvance,
      inputs: [{ previous_outpoint_address: null, previous_outpoint_amount: null }],
    };

    await expect(readTransaction(fakeWeb(found(unresolved)), ADVANCE_TXID)).resolves.toMatchObject({
      inputs: [{ address: null, amountSompi: null }],
    });
  });

  it.each([
    ["is not an object", "<html>Bad gateway</html>"],
    ["lacks its outputs", { ...indexedAdvance, outputs: undefined }],
    ["does not say whether it was accepted", { ...indexedAdvance, is_accepted: null }],
    [
      "gives an amount as text",
      {
        ...indexedAdvance,
        outputs: [{ amount: "200000000", script_public_key_address: SUPPLIER }],
      },
    ],
    [
      "gives an amount with a fraction",
      { ...indexedAdvance, outputs: [{ amount: 0.5, script_public_key_address: SUPPLIER }] },
    ],
    [
      "gives an amount too large for a JSON number to hold exactly",
      { ...indexedAdvance, outputs: [{ amount: 2 ** 53, script_public_key_address: SUPPLIER }] },
    ],
    ["gives a block time no calendar holds", { ...indexedAdvance, block_time: 8.64e15 + 1 }],
    ["describes another transaction", { ...indexedAdvance, transaction_id: LOCK_TXID }],
  ])("refuses a body that %s", async (_what, body) => {
    const web = fakeWeb(found(body));

    const error = await failure(readTransaction(web, ADVANCE_TXID));

    expect(error).toBeInstanceOf(KaspaClientError);
    expect(error).toMatchObject({ code: "MALFORMED_RESPONSE" });
    expect(web.fetch).toHaveBeenCalledTimes(1);
  });

  it("refuses a body that is not JSON at all", async () => {
    const notJson = {
      ...found(null),
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    };

    const error = await failure(readTransaction(fakeWeb(notJson), ADVANCE_TXID));

    expect(error).toMatchObject({ code: "MALFORMED_RESPONSE" });
  });

  it("asks again when the indexer is down or unreachable, waiting longer each time", async () => {
    const web = fakeWeb(answer(503, null), new TypeError("fetch failed"), found(indexedAdvance));

    await expect(readTransaction(web, ADVANCE_TXID)).resolves.toMatchObject({ accepted: true });
    expect(web.fetch).toHaveBeenCalledTimes(3);
    expect(web.naps).toEqual([500, 1000]);
  });

  it("gives up on an indexer that stays down", async () => {
    const web = fakeWeb(answer(503, null));

    const error = await failure(readTransaction(web, ADVANCE_TXID));

    expect(error).toBeInstanceOf(KaspaClientError);
    expect(error).toMatchObject({ code: "UNAVAILABLE" });
    expect(String(error)).toContain("503");
    expect(web.fetch).toHaveBeenCalledTimes(4);
  });

  it.each(["", "zz", ADVANCE_TXID.toUpperCase(), `${ADVANCE_TXID}/../../addresses`])(
    "asks the indexer nothing about %j, which is not a transaction id",
    async (txid) => {
      const web = fakeWeb(found(indexedAdvance));

      await expect(readTransaction(web, txid)).rejects.toThrow(/32 bytes/);
      expect(web.fetch).not.toHaveBeenCalled();
    },
  );
});
