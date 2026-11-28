// Where the covenant proof runs: against a synced testnet-10 node, or against nothing at all.
// Both give the proof the same four things (a DAA score, UTXOs, a way to submit, a way to
// leave), so a dry run walks through exactly the code a real run does. The go / no-go proof speaks
// to the node with the raw SDK on purpose: it does not rest on the application's Kaspa client.
//
// Vendored SDK signatures used here, copied from vendor/kaspa-wasm/kaspa.d.ts (rusty-kaspa v2.0.1):
//   export class Resolver { constructor(args?: IResolverConfig | string[] | null); }
//   export interface IRpcConfig { resolver?: Resolver, url?: string; encoding?: Encoding;
//     networkId?: NetworkId | string; }
//   export class RpcClient {
//     constructor(config?: IRpcConfig | null);
//     connect(args?: IConnectOptions | undefined | null): Promise<void>;
//     disconnect(): Promise<void>;
//     getServerInfo(request?: IGetServerInfoRequest | null): Promise<IGetServerInfoResponse>;
//     getUtxosByAddresses(request: IGetUtxosByAddressesRequest | Address[] | string[]):
//       Promise<IGetUtxosByAddressesResponse>;
//     submitTransaction(request: ISubmitTransactionRequest): Promise<ISubmitTransactionResponse>;
//     readonly url: string | undefined;
//   }
//   export interface IGetServerInfoResponse { rpcApiVersion: number[]; serverVersion: string;
//     networkId: string; hasUtxoIndex: boolean; isSynced: boolean; virtualDaaScore: bigint; }
//   export interface IGetUtxosByAddressesResponse { entries: UtxoEntryReference[]; }
//   export interface ISubmitTransactionRequest { transaction: Transaction, allowOrphan?: boolean }
//   export interface ISubmitTransactionResponse { transactionId: HexString; }
//   export function payToAddressScript(address: Address | string): ScriptPublicKey;
//   export class Transaction { get outputs(): TransactionOutput[]; readonly id: string; }
//   export class TransactionOutput { scriptPublicKey: ScriptPublicKey; value: bigint; }

/**
 * A constant and not KASPA_NETWORK: the proof is recorded against this one network and read back
 * through the indexer of this one network.
 */
export const NETWORK = "testnet-10";
const REST_API = "https://api-tn10.kaspa.org";
/** One try per second: a testnet-10 block takes a tenth of that, the indexer a little more. */
const POLL_TRIES = 60;
/** A dry run needs a plausible DAA score for the refund deadline, not a current one. */
const OFFLINE_DAA_SCORE = 635_000_000n;
const OFFLINE_FUNDS_SOMPI = 10_000_000_000n;

/**
 * Where anyone can read a transaction back, with the address and amount of what it spends.
 *
 * @param {string} txid
 */
export function transactionUrl(txid) {
  return `${REST_API}/transactions/${txid}?inputs=true&outputs=true&resolve_previous_outpoints=light`;
}

/**
 * @template Found
 * @param {() => Promise<Found | undefined>} read
 * @param {() => Promise<unknown>} pause
 * @param {string} failure
 * @returns {Promise<Found>}
 */
async function poll(read, pause, failure) {
  for (let tries = 0; tries < POLL_TRIES; tries += 1) {
    const found = await read();
    if (found !== undefined) {
      return found;
    }
    await pause();
  }
  throw new Error(failure);
}

/**
 * @typedef {object} Rpc the part of the SDK's `RpcClient` the proof calls
 * @property {string | undefined} url
 * @property {() => Promise<void>} connect
 * @property {() => Promise<void>} disconnect
 * @property {() => Promise<{ networkId: string, isSynced: boolean, hasUtxoIndex: boolean, serverVersion: string, virtualDaaScore: bigint }>} getServerInfo
 * @property {(addresses: string[]) => Promise<{ entries: unknown[] }>} getUtxosByAddresses
 * @property {(request: { transaction: unknown, allowOrphan: boolean }) => Promise<{ transactionId: string }>} submitTransaction
 */

/**
 * A node on another network, or one still syncing, would answer "rejected" for reasons that have
 * nothing to do with the covenant: it is refused before anything is signed.
 *
 * @param {{ RpcClient: new (config: { resolver: object, networkId: string }) => Rpc, Resolver: new () => object }} sdk
 */
export async function connectTestnet(sdk) {
  const rpc = new sdk.RpcClient({ resolver: new sdk.Resolver(), networkId: NETWORK });
  await rpc.connect();
  const info = await rpc.getServerInfo();
  if (info.networkId !== NETWORK || !info.isSynced || !info.hasUtxoIndex) {
    await rpc.disconnect();
    throw new Error(`Refused: the proof needs a synced ${NETWORK} node with a UTXO index.`);
  }
  return {
    node: `${rpc.url} (kaspad ${info.serverVersion})`,
    daaScore: info.virtualDaaScore,
    /** @param {string} address */
    utxosOf: async (address) => (await rpc.getUtxosByAddresses([address])).entries,
    /**
     * Never as an orphan: a spend the node cannot check must fail, not wait in a pool.
     * @param {unknown} transaction
     */
    submit: async (transaction) =>
      (await rpc.submitTransaction({ transaction, allowOrphan: false })).transactionId,
    close: () => rpc.disconnect(),
  };
}

/**
 * The dry run: no socket, one made-up coin for the financier, and every transaction "accepted"
 * so that its outputs can be spent by the next one. It checks no script, so it proves nothing.
 *
 * @param {typeof import("../../vendor/kaspa-wasm/kaspa.js")} sdk
 * @param {string} financierAddress
 */
export function offlineChain(sdk, financierAddress) {
  const utxos = [
    {
      outpoint: { transactionId: "00".repeat(32), index: 0 },
      amount: OFFLINE_FUNDS_SOMPI,
      scriptPublicKey: sdk.payToAddressScript(financierAddress),
      blockDaaScore: OFFLINE_DAA_SCORE,
      isCoinbase: false,
    },
  ];
  return {
    node: "none (dry run)",
    daaScore: OFFLINE_DAA_SCORE,
    /** @param {string} address */
    utxosOf: async (address) => {
      const { script } = sdk.payToAddressScript(address);
      return utxos.filter((utxo) => utxo.scriptPublicKey.script === script);
    },
    /** @param {import("../../vendor/kaspa-wasm/kaspa.js").Transaction} transaction */
    submit: async (transaction) => {
      transaction.outputs.forEach((output, index) => {
        utxos.push({
          outpoint: { transactionId: transaction.id, index },
          amount: output.value,
          scriptPublicKey: output.scriptPublicKey,
          blockDaaScore: OFFLINE_DAA_SCORE,
          isCoinbase: false,
        });
      });
      return transaction.id;
    },
    close: async () => {},
  };
}

/**
 * @template {{ outpoint: { transactionId: string } }} Utxo
 * @param {{ utxosOf(address: string): Promise<Utxo[]> }} chain
 * @param {{ address: string, lockTxid: string }} escrow
 * @param {() => Promise<unknown>} pause
 */
export function awaitEscrowUtxo(chain, escrow, pause) {
  return poll(
    async () =>
      (await chain.utxosOf(escrow.address)).find(
        (utxo) => utxo.outpoint.transactionId === escrow.lockTxid,
      ),
    pause,
    `The lock ${escrow.lockTxid} left nothing to spend at ${escrow.address}.`,
  );
}

/**
 * The indexer answers 404 until it has seen the transaction, then `is_accepted` turns true.
 *
 * @param {{ fetch(url: string): Promise<{ ok: boolean, json(): Promise<unknown> }>, pause(): Promise<unknown> }} web
 * @param {string} txid
 */
export function readAccepted(web, txid) {
  return poll(
    async () => {
      const response = await web.fetch(transactionUrl(txid));
      const transaction = response.ok ? await response.json() : undefined;
      return transaction?.is_accepted === true ? transaction : undefined;
    },
    web.pause,
    `${txid} was not reported as accepted by ${REST_API}.`,
  );
}
