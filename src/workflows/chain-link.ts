/**
 * Where a receipt stands in the chain of its case. A human decision never edits a receipt, it
 * chains a new one: a receipt that neither opens a chain nor names the hash of the receipt before
 * it was not issued in sequence.
 */
import type { DecisionReceipt } from "@/domain/entities";
import { assertChained } from "@/financing-ledger/receipt";

export interface ChainLink {
  readonly ok: boolean;
  readonly detail: string;
}

function follows(receipt: DecisionReceipt, previous: DecisionReceipt | null): boolean {
  try {
    assertChained(receipt, previous);
    return true;
  } catch {
    return false;
  }
}

/**
 * `recorded` is the chain the case keeps, empty for a case that is not on record. The receipt
 * before this one is looked up there, never taken from the holder: with none on record, only a
 * receipt that opens a chain holds.
 */
export function chainLink(
  receipt: DecisionReceipt,
  recorded: readonly DecisionReceipt[],
): ChainLink {
  const previous = recorded.find(({ seq }) => seq === receipt.seq - 1) ?? null;
  const ok = follows(receipt, previous);
  if (previous === null) {
    return {
      ok,
      detail: ok
        ? "seq 1 with a prevReceiptHash of 32 zero bytes: it opens a chain."
        : `Not the first receipt of a chain (seq 1 after 32 zero bytes), and no receipt ${receipt.seq - 1} of case ${receipt.caseId} is on record here to follow.`,
    };
  }
  return {
    ok,
    detail: ok
      ? `seq ${receipt.seq} follows receipt ${previous.seq} on record for its case: prevReceiptHash is its hash.`
      : `prevReceiptHash is not the hash of receipt ${previous.seq} on record for its case.`,
  };
}
