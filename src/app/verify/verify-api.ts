/**
 * What the verification page asks of the API, and how it words what comes back. No check lives
 * here: the page sends the receipt as it was handed over and shows every check the API answers.
 */
import type { ApiRequest } from "@/app/api-client";
import type { CaseJson } from "@/app/demo/demo-api";
import type { Check } from "@/workflows/verification";

/** What POST /api/verify answers: the ledger it read, and one verdict per check. */
export interface Verification {
  readonly ledger: CaseJson["ledger"];
  readonly verified: boolean;
  readonly checks: readonly Check[];
}

/** Each check of the API in plain words, in the order the API answers them. */
export const CHECK_TITLES: Readonly<Record<string, string>> = {
  "receipt-schema": "Schema valid (nrna/1 or nrna/2)",
  "receipt-hash": "Receipt hash recomputed",
  "chain-link": "Chain link (seq / prevReceiptHash)",
  anchor: "Anchor payload read back from the ledger (AIA1 + receipt hash)",
  "anchor-date": "Anchor date consistent with the receipt",
  "escrow-address": "Escrow address recomputed from the receipt",
  "escrow-funded": "Funds locked at the recomputed address",
  "advance-paid": "Advance paid to the supplier, exactly the receipt amount",
};

/** A check this page has no words for is still shown, under the name the API gave it. */
export function titleOf(name: string): string {
  return CHECK_TITLES[name] ?? name;
}

/**
 * Null for a text that is not JSON: there is no receipt to send. Anything else goes as it is,
 * a transaction id that is not one included: refusing it, with the reason, is the API's job.
 */
export function verifyRequest(receiptText: string, txid: string): ApiRequest | null {
  let receipt: unknown;
  try {
    receipt = JSON.parse(receiptText);
  } catch {
    return null;
  }
  const given = txid.trim();
  return { path: "/api/verify", body: { receipt, ...(given === "" ? {} : { txid: given }) } };
}
