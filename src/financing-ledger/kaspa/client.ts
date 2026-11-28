/**
 * The two ways this application talks to Kaspa, and nothing else: no script, no key, no rule.
 *
 * - Writes go to a node over wRPC, found through the public resolver (`connectKaspa`).
 * - What was written is read back from the public indexer (`readTransaction`), the way anyone
 *   else would check it: a verification that asked our own node would prove little.
 *
 * Every effect is a parameter (the SDK, the pause between attempts, fetch), so the tests run
 * without a socket and without waiting.
 */
import { z } from "zod";

import { Hash32 } from "@/domain/entities";
import type { Env } from "@/infrastructure/config/env";

/** The indexer of testnet-10, the only network this project writes to (docs/proofs.md). */
export const INDEXER = "https://api-tn10.kaspa.org";
const NOT_FOUND = 404;
const ATTEMPTS = 4;
/** Doubled after each failure: 0.5 s, 1 s, 2 s, so giving up adds 3.5 s of waiting at most. */
const FIRST_PAUSE_MS = 500;
const CONNECT_TIMEOUT_MS = 5_000;
/** How a node words a refusal (rpc/core/src/error.rs in rusty-kaspa, and docs/proofs.md). */
const NODE_REFUSAL = "Rejected transaction";
/** Past this, `Date` holds no instant, and `toISOString` throws. */
const LAST_INSTANT_MS = 8_640_000_000_000_000;

type KaspaClientErrorCode =
  /** The node or the indexer could not be reached. Nothing is known about what was sent. */
  | "UNAVAILABLE"
  /** The node answered, but writing to it would be writing blind. */
  | "NODE_NOT_READY"
  /** The node checked the transaction and refused it: for an escrow, the covenant spoke. */
  | "REJECTED"
  /** The indexer answered something that is not the transaction asked for. */
  | "MALFORMED_RESPONSE";

/** One error class for the whole client, so a caller branches on `code`, never on a sentence. */
export class KaspaClientError extends Error {
  readonly code: KaspaClientErrorCode;

  constructor(code: KaspaClientErrorCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "KaspaClientError";
    this.code = code;
  }
}

/** The SDK throws bare strings as often as errors (`@throws string` all over kaspa.d.ts). */
export function reasonOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

type Sleep = (ms: number) => Promise<unknown>;

/**
 * For everything but a submission. The SDK does not say whether a failure is passing or final,
 * but connecting or asking the same question twice is harmless, so it is done again, a little
 * later each time.
 */
async function withRetries<Answer>(
  what: string,
  ask: () => Promise<Answer>,
  sleep: Sleep,
): Promise<Answer> {
  let failure: unknown;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    if (attempt > 0) {
      await sleep(FIRST_PAUSE_MS * 2 ** (attempt - 1));
    }
    try {
      return await ask();
    } catch (error) {
      failure = error;
    }
  }
  throw new KaspaClientError(
    "UNAVAILABLE",
    `${what} failed ${ATTEMPTS} times. Last answer: ${reasonOf(failure)}`,
    failure,
  );
}

// The part of the vendored Kaspa WASM SDK this module calls. Each signature is copied from
// vendor/kaspa-wasm/kaspa.d.ts (rusty-kaspa v2.0.1), narrowed to the argument types used here.
// The transaction and UTXO types stay those of the caller: this client only carries them.

/** d.ts:1399 `interface IGetServerInfoResponse`, the fields read here. */
interface NodeInfo {
  readonly networkId: string;
  readonly isSynced: boolean;
  readonly hasUtxoIndex: boolean;
}

/** d.ts:6520 `class RpcClient` */
interface KaspaRpc<Tx, Utxo> {
  /**
   * d.ts:6946 `connect(args?: IConnectOptions | undefined | null): Promise<void>;` with, from
   * d.ts:5220, `strategy?: ConnectStrategy | string` and `timeoutDuration?: number`. Once
   * connected, the SDK reconnects by itself when the socket drops.
   */
  connect(options: { strategy: number; timeoutDuration: number }): Promise<void>;
  /** d.ts:6617 `getServerInfo(request?: ...): Promise<IGetServerInfoResponse>;` */
  getServerInfo(): Promise<NodeInfo>;
  /**
   * d.ts:6750 `getUtxosByAddresses(request: IGetUtxosByAddressesRequest | Address[] | string[]):
   * Promise<IGetUtxosByAddressesResponse>;` and d.ts:1379 `{ entries: UtxoEntryReference[] }`.
   */
  getUtxosByAddresses(addresses: string[]): Promise<{ entries: Utxo[] }>;
  /**
   * d.ts:6670 `submitTransaction(request: ISubmitTransactionRequest):
   * Promise<ISubmitTransactionResponse>;` with d.ts:1254 `{ transaction: Transaction,
   * allowOrphan?: boolean }` and d.ts:1621 `{ transactionId: HexString }`.
   */
  submitTransaction(request: {
    transaction: Tx;
    allowOrphan: boolean;
  }): Promise<{ transactionId: string }>;
}

export interface RpcSdk<Tx, Utxo, Resolver> {
  /**
   * d.ts:6915 `constructor(config?: IRpcConfig | null);` with, from d.ts:5157,
   * `resolver?: Resolver` and `networkId?: NetworkId | string` (required with a resolver).
   */
  readonly RpcClient: new (config: { resolver: Resolver; networkId: string }) => KaspaRpc<Tx, Utxo>;
  /**
   * d.ts:6412 `constructor(args?: IResolverConfig | string[] | null);` Without arguments: the
   * community-run resolvers, which pick a public node of the network asked for.
   */
  readonly Resolver: new () => Resolver;
  /** d.ts:382 `enum ConnectStrategy { Retry = 0, Fallback = 1 }` */
  readonly ConnectStrategy: { readonly Fallback: number };
}

interface NodeLink {
  /** Validated by `loadEnv`, which refuses anything that is not a testnet (rule 5). */
  readonly network: Env["KASPA_NETWORK"];
  readonly sleep: Sleep;
}

export interface KaspaClient<Tx, Utxo> {
  utxosOf(address: string): Promise<Utxo[]>;
  /** Resolves to the transaction id the node returned. */
  submit(transaction: Tx): Promise<string>;
}

/** Why a transaction built against this node would be built on sand, if it would. */
function nodeFault(info: NodeInfo, network: string): string | undefined {
  if (info.networkId !== network) {
    return `is on ${info.networkId}, not on ${network}`;
  }
  if (!info.isSynced) {
    return "is still syncing";
  }
  return info.hasUtxoIndex ? undefined : "has no UTXO index";
}

/**
 * A refusal is the node's verdict on the transaction, and for an escrow spend it is the proof
 * that the covenant holds. Anything else leaves the outcome unknown.
 */
function submitFailure(failure: unknown): KaspaClientError {
  const reason = reasonOf(failure);
  const code = reason.includes(NODE_REFUSAL) ? "REJECTED" : "UNAVAILABLE";
  return new KaspaClientError(code, reason, failure);
}

export async function connectKaspa<Tx, Utxo, Resolver>(
  sdk: RpcSdk<Tx, Utxo, Resolver>,
  { network, sleep }: NodeLink,
): Promise<KaspaClient<Tx, Utxo>> {
  const rpc = new sdk.RpcClient({ resolver: new sdk.Resolver(), networkId: network });
  // The SDK's default strategy retries for ever inside connect(), which would hang a request.
  // Fallback hands the failure back, so the wait is bounded here like any other.
  const connecting = {
    strategy: sdk.ConnectStrategy.Fallback,
    timeoutDuration: CONNECT_TIMEOUT_MS,
  };
  await withRetries(`Connecting to a ${network} node`, () => rpc.connect(connecting), sleep);

  /** Asked before every write: the resolver may have moved us to another node since the last. */
  async function assertWritable(): Promise<void> {
    const info = await withRetries("Reading the node status", () => rpc.getServerInfo(), sleep);
    const fault = nodeFault(info, network);
    if (fault !== undefined) {
      throw new KaspaClientError("NODE_NOT_READY", `Refused to write: the node ${fault}.`);
    }
  }

  return {
    async utxosOf(address) {
      const read = () => rpc.getUtxosByAddresses([address]);
      return (await withRetries(`Reading the UTXOs of ${address}`, read, sleep)).entries;
    },
    async submit(transaction) {
      await assertWritable();
      try {
        // Sent once. If the answer is lost the transaction may still have gone through, and a
        // second copy would come back refused as a duplicate: a success reported as a failure.
        // Never as an orphan: a spend the node cannot check must fail, not wait in a pool.
        const sent = await rpc.submitTransaction({ transaction, allowOrphan: false });
        return sent.transactionId;
      } catch (failure) {
        throw submitFailure(failure);
      }
    },
  };
}

// The indexer's `GET /transactions/{id}` (OpenAPI "TxModel", REST server v3.0.0). Every field is
// optional there; the ones below are those a verification cannot do without.

/**
 * Amounts are JSON numbers in this endpoint. `z.int()` refuses what a number cannot hold exactly
 * (2^53 sompi and above, about 90 million KAS), so a rounded amount never becomes a bigint.
 */
const IndexedSompi = z
  .int()
  .min(0)
  .transform((sompi) => BigInt(sompi));

const IndexedTransaction = z
  .object({
    transaction_id: Hash32,
    is_accepted: z.boolean(),
    /** Hex, or null when the transaction carries none. */
    payload: z.string().nullable(),
    block_time: z.int().min(0).max(LAST_INSTANT_MS),
    /** Null for a coinbase. Address and amount are null when the indexer could not resolve them. */
    inputs: z
      .array(
        z.object({
          previous_outpoint_address: z.string().nullable(),
          previous_outpoint_amount: IndexedSompi.nullable(),
        }),
      )
      .nullable(),
    /** The address is null for a script no address stands for. */
    outputs: z.array(
      z.object({ script_public_key_address: z.string().nullable(), amount: IndexedSompi }),
    ),
  })
  .transform((indexed) => ({
    txid: indexed.transaction_id,
    accepted: indexed.is_accepted,
    payload: indexed.payload,
    /** When the block that holds it was made, as a UTC ISO instant. */
    blockTime: new Date(indexed.block_time).toISOString(),
    inputs: (indexed.inputs ?? []).map((input) => ({
      address: input.previous_outpoint_address,
      amountSompi: input.previous_outpoint_amount,
    })),
    outputs: indexed.outputs.map((output) => ({
      address: output.script_public_key_address,
      amountSompi: output.amount,
    })),
  }));
export type IndexedTransaction = z.infer<typeof IndexedTransaction>;

/** What `globalThis.fetch` returns, as far as it is used here. */
interface HttpResponse {
  readonly status: number;
  readonly ok: boolean;
  json(): Promise<unknown>;
}

export interface Web {
  fetch(url: string): Promise<HttpResponse>;
  readonly sleep: Sleep;
}

/** Null when the indexer does not know the transaction, which is an answer, not a failure. */
async function fetchKnown(web: Web, url: string): Promise<HttpResponse | null> {
  const response = await web.fetch(url);
  if (response.status === NOT_FOUND) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response;
}

/**
 * Where anyone can read a transaction: what a page links a txid to, and what `readTransaction`
 * asks. The id is validated first, because it may come from a user (/verify) and goes into a URL.
 */
export function transactionUrl(txid: string): string {
  return `${INDEXER}/transactions/${Hash32.parse(txid)}`;
}

/**
 * A transaction as the public indexer shows it, with the address and amount of what it spends
 * ("light" resolution): enough to check that an advance left the escrow for the supplier.
 *
 * Null for an unknown id, which a fresh transaction is for about a second: the caller decides
 * whether to ask again.
 */
export async function readTransaction(web: Web, txid: string): Promise<IndexedTransaction | null> {
  const url = `${transactionUrl(txid)}?inputs=true&outputs=true&resolve_previous_outpoints=light`;
  const response = await withRetries(
    `Reading ${txid} from ${INDEXER}`,
    () => fetchKnown(web, url),
    web.sleep,
  );
  if (response === null) {
    return null;
  }
  // A body that is not JSON is one more shape of malformed answer: it fails the schema below.
  const body: unknown = await response.json().catch(() => undefined);
  const indexed = IndexedTransaction.safeParse(body);
  if (!indexed.success || indexed.data.txid !== txid) {
    throw new KaspaClientError(
      "MALFORMED_RESPONSE",
      `${INDEXER} did not answer with transaction ${txid}.`,
      indexed.error,
    );
  }
  return indexed.data;
}
