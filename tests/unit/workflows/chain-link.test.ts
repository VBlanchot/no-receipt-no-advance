import { describe, expect, it } from "vitest";

import { DecisionReceipt } from "@/domain/entities";
import { buildReceipt } from "@/financing-ledger/receipt";
import { chainLink } from "@/workflows/chain-link";

import { receiptJson } from "../../fixtures/batipro";

const OTHER_HASH = "ef".repeat(32);

/** A case a human decided on: the receipt of the model, then the one that replaced it. */
function chain() {
  const first = DecisionReceipt.parse(receiptJson);
  const second = buildReceipt({ ...first, timestamp: "2026-11-28T11:00:00Z" }, first);
  return { first, second };
}

describe("chainLink", () => {
  it("holds for the first receipt of a chain, even of a case that is not on record", () => {
    const { first } = chain();

    expect(chainLink(first, [])).toEqual({
      ok: true,
      detail: "seq 1 with a prevReceiptHash of 32 zero bytes: it opens a chain.",
    });
    expect(chainLink(first, [first]).ok).toBe(true);
  });

  it("holds for a receipt that names the hash of the one on record before it", () => {
    const { first, second } = chain();

    expect(chainLink(second, [first, second])).toEqual({
      ok: true,
      detail: "seq 2 follows receipt 1 on record for its case: prevReceiptHash is its hash.",
    });
  });

  it("refuses a receipt that points to another hash than the receipt before it", () => {
    const { first, second } = chain();

    expect(chainLink({ ...second, prevReceiptHash: OTHER_HASH }, [first, second])).toEqual({
      ok: false,
      detail: "prevReceiptHash is not the hash of receipt 1 on record for its case.",
    });
  });

  it("refuses a first receipt that points to a previous one", () => {
    const { first } = chain();

    expect(chainLink({ ...first, prevReceiptHash: OTHER_HASH }, [first]).ok).toBe(false);
  });

  it("refuses a sequence number the record cannot lead to", () => {
    const { first, second } = chain();

    expect(chainLink({ ...second, seq: 7 }, [first, second])).toEqual({
      ok: false,
      detail:
        "Not the first receipt of a chain (seq 1 after 32 zero bytes), and no receipt 6 of case case-0001 is on record here to follow.",
    });
  });

  it("cannot follow a later receipt of a case that is not on record", () => {
    const { second } = chain();

    expect(chainLink(second, []).ok).toBe(false);
  });
});
