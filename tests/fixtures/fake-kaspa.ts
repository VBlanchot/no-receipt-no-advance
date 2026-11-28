// A Kaspa network that fits in memory, for the tests of the Kaspa ledger: the real vendored SDK
// builds and signs every transaction, and nothing ever opens a socket.
import { createRequire } from "node:module";

import { vi } from "vitest";

import { DecisionReceipt } from "@/domain/entities";
import { KaspaClientError } from "@/financing-ledger/kaspa/client";

import { receiptJson } from "./batipro";

/** The real SDK, offline: only it builds scripts and signs the way a Kaspa node verifies. */
export const sdk: typeof import("../../vendor/kaspa-wasm/kaspa.js") = createRequire(
  import.meta.url,
)("../../vendor/kaspa-wasm/kaspa.js");

export const NETWORK = "testnet-10";
/** A key that guards nothing: fixed, so addresses and scripts are the same on every run. */
export const financierKey = new sdk.PrivateKey("01".repeat(32));
export const FINANCIER = financierKey.toAddress(NETWORK).toString();
/** The throwaway supplier of docs/proofs.md: the SDK refuses the made-up address of the story. */
export const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";
/** Where the fake chain starts, months before the deadline of the story; a test moves it on. */
const DAA_SCORE = 635_000_000n;
/** u64::MAX, rusty-kaspa's MAX_TX_IN_SEQUENCE_NUM: an input with it waives the lock time. */
const MAX_SEQUENCE = 2n ** 64n - 1n;

type Output = typeof receiptJson.output;

/** BatiPro's receipt, paying an address the SDK accepts. */
export function receiptWith(output: Partial<Output> = {}): DecisionReceipt {
  return DecisionReceipt.parse({
    ...receiptJson,
    output: { ...receiptJson.output, supplierAddress: SUPPLIER, ...output },
  });
}

type Transaction = InstanceType<typeof sdk.Transaction>;

interface Coin {
  readonly outpoint: { readonly transactionId: string; readonly index: number };
  readonly amount: bigint;
  readonly scriptPublicKey: InstanceType<typeof sdk.ScriptPublicKey>;
  readonly blockDaaScore: bigint;
  readonly isCoinbase: boolean;
}

const outpointKey = (outpoint: Coin["outpoint"]) => `${outpoint.transactionId}:${outpoint.index}`;

/**
 * The one consensus rule the fake applies, because expiry rests on it and it needs no script
 * engine: the finality check of rusty-kaspa (tx_validation_in_header_context.rs). A lock time is
 * over once the chain is PAST it, unless every input waives it. Every lock time used here is a
 * DAA score, far below the threshold from which it would be a timestamp. The refusal is worded
 * as client.ts hands a node's answer over.
 */
function assertFinalized(transaction: Transaction, daaScore: bigint): void {
  if (transaction.lockTime === 0n || transaction.lockTime < daaScore) {
    return;
  }
  const waiting = transaction.inputs.findIndex((input) => input.sequence !== MAX_SEQUENCE);
  if (waiting !== -1) {
    throw new KaspaClientError(
      "REJECTED",
      `Rejected transaction ${transaction.id}: transaction input #${waiting} is not finalized`,
    );
  }
}

/**
 * Stands in for a node: the financier starts with one coin, and every submitted transaction that
 * is final at `node.daaScore` is "accepted", so the coins it spends disappear and its outputs can
 * be spent by the next one. It checks no script and no signature: what a node refuses for those
 * is proven on chain, not here.
 */
export function fakeChain(financierSompi: bigint) {
  let coins: Coin[] = [
    {
      outpoint: { transactionId: "11".repeat(32), index: 0 },
      amount: financierSompi,
      scriptPublicKey: sdk.payToAddressScript(FINANCIER),
      blockDaaScore: DAA_SCORE,
      isCoinbase: false,
    },
  ];
  const submitted: Transaction[] = [];
  const node = { daaScore: DAA_SCORE };
  const client = {
    utxosOf: vi.fn(async (address: string) => {
      const { script } = sdk.payToAddressScript(address);
      return coins.filter((coin) => coin.scriptPublicKey.script === script);
    }),
    submit: vi.fn(async (transaction: Transaction) => {
      assertFinalized(transaction, node.daaScore);
      const spent = new Set(transaction.inputs.map((input) => outpointKey(input.previousOutpoint)));
      const created = transaction.outputs.map((output, index) => ({
        outpoint: { transactionId: transaction.id, index },
        amount: output.value,
        scriptPublicKey: output.scriptPublicKey,
        blockDaaScore: DAA_SCORE,
        isCoinbase: false,
      }));
      coins = [...coins.filter((coin) => !spent.has(outpointKey(coin.outpoint))), ...created];
      submitted.push(transaction);
      return transaction.id;
    }),
  };
  return { client, submitted, node };
}

const addressOf = (scriptPublicKey: Coin["scriptPublicKey"]) =>
  sdk.addressFromScriptPublicKey(scriptPublicKey, NETWORK)?.toString() ?? null;

/** A submitted transaction as api-tn10.kaspa.org would show it once a block has accepted it. */
export function indexed(transaction: Transaction, spentFrom: string | null) {
  return {
    transaction_id: transaction.id,
    is_accepted: true,
    payload: transaction.payload === "" ? null : transaction.payload,
    block_time: Date.parse("2026-11-28T12:00:00Z"),
    inputs: [{ previous_outpoint_address: spentFrom, previous_outpoint_amount: null }],
    outputs: transaction.outputs.map((output) => ({
      script_public_key_address: addressOf(output.scriptPublicKey),
      amount: Number(output.value),
    })),
  };
}

/** Stands in for the indexer: one prepared answer per transaction id, 404 for any other. */
export function fakeWeb(known: Record<string, unknown> = {}) {
  const naps: number[] = [];
  const fetch = vi.fn(async (url: string) => {
    const txid = new URL(url).pathname.split("/").at(-1) ?? "";
    const found = Object.hasOwn(known, txid);
    return { status: found ? 200 : 404, ok: found, json: async () => known[txid] };
  });
  return { fetch, naps, sleep: async (ms: number) => void naps.push(ms) };
}
