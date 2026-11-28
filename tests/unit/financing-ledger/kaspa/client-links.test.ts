// client.test.ts is at the size limit: the link a page shows for a transaction is tested here.
import { describe, expect, it } from "vitest";

import { transactionUrl } from "@/financing-ledger/kaspa/client";

/** The advance of docs/proofs.md. */
const ADVANCE_TXID = "4fb726fb3780e878c713f49d455fa39e1b69e148e12adffe827380a6a81b32a0";

describe("transactionUrl", () => {
  it("is the public page of a transaction on the testnet-10 indexer", () => {
    expect(transactionUrl(ADVANCE_TXID)).toBe(
      `https://api-tn10.kaspa.org/transactions/${ADVANCE_TXID}`,
    );
  });

  it.each(["", ADVANCE_TXID.toUpperCase(), `${ADVANCE_TXID}/../../addresses`])(
    "builds no link from %j, which is not a transaction id",
    (txid) => {
      expect(() => transactionUrl(txid)).toThrow(/32 bytes/);
    },
  );
});
