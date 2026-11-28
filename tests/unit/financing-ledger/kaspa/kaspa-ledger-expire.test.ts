// Expiry on the Kaspa ledger: the refund branch of the escrow script, against the in-memory node
// and its one rule, the finality of a lock time.
import { describe, expect, it } from "vitest";

import { KaspaClientError } from "@/financing-ledger/kaspa/client";
import { KaspaLedgerError } from "@/financing-ledger/kaspa/kaspa-ledger";

import { FINANCIER, NETWORK, sdk } from "../../../fixtures/fake-kaspa";
import {
  ADVANCE,
  covenant,
  failure,
  FEE_MARGIN,
  funded,
  MISMATCHES,
  receipt,
  scriptOf,
} from "../../../fixtures/kaspa-ledger";

/** The sequence that would waive a lock time: a refund must not carry it. */
const MAX_SEQUENCE = 2n ** 64n - 1n;

/** A world where BatiPro's escrow is funded and the chain is one score past its deadline. */
async function pastDeadline() {
  const made = await funded();
  made.node.daaScore = covenant.deadlineDaa + 1n;
  return made;
}

describe("KaspaLedger.expire", () => {
  it.each([
    ["months before the deadline", 635_000_000n],
    ["at the deadline score itself", covenant.deadlineDaa],
  ])("is refused by the node %s, and the funds stay locked", async (_when, daaScore) => {
    const { ledger, escrow, node, client, submitted } = await funded();
    node.daaScore = daaScore;

    const error = await failure(ledger.expire(escrow, receipt));

    expect(error).toBeInstanceOf(KaspaClientError);
    expect(error).toMatchObject({ code: "REJECTED" });
    expect(String(error)).toContain("is not finalized");
    expect(submitted).toHaveLength(1);
    await expect(client.utxosOf(escrow.address)).resolves.toHaveLength(1);
  });

  it("takes the escrow back past the deadline: one output, the advance, to the financier", async () => {
    const { ledger, escrow, submitted } = await pastDeadline();

    const { txid } = await ledger.expire(escrow, receipt);

    const refund = submitted[1];
    expect(txid).toBe(refund?.id);
    expect(refund?.inputs).toHaveLength(1);
    expect(refund?.inputs[0]?.previousOutpoint.transactionId).toBe(escrow.lockTxid);
    expect(refund?.outputs).toHaveLength(1);
    expect(refund?.outputs[0]?.value).toBe(ADVANCE);
    expect(refund?.outputs[0]?.scriptPublicKey.script).toBe(scriptOf(FINANCIER));
  });

  it("locks the refund on the deadline its script holds, and keeps that lock in force", async () => {
    const { ledger, escrow, submitted } = await pastDeadline();

    await ledger.expire(escrow, receipt);

    expect(submitted[1]?.lockTime).toBe(covenant.deadlineDaa);
    expect(submitted[1]?.inputs[0]?.sequence).not.toBe(MAX_SEQUENCE);
  });

  it("reveals the script of the receipt through its refund branch, and anchors nothing", async () => {
    const { ledger, escrow, submitted } = await pastDeadline();

    await ledger.expire(escrow, receipt);

    const signatureScript = submitted[1]?.inputs[0]?.signatureScript;
    // 0x41 pushes the 65 bytes of the signature; the 0x00 after them is OpFalse, the refund branch.
    expect(signatureScript).toMatch(/^41[0-9a-f]{128}0100/);
    expect(signatureScript?.endsWith(covenant.script)).toBe(true);
    expect(submitted[1]?.payload).toBe("");
  });

  it("leaves the miner the margin, which covers the fee the SDK works out for the refund", async () => {
    const { ledger, escrow, submitted } = await pastDeadline();

    await ledger.expire(escrow, receipt);

    const refund = submitted[1];
    if (refund === undefined) {
      throw new Error("The refund was not submitted.");
    }
    const minimumFee = sdk.calculateTransactionFee(NETWORK, refund);
    expect(minimumFee).toBeDefined();
    expect(minimumFee).toBeLessThanOrEqual(FEE_MARGIN);
  });

  it.each(MISMATCHES)(
    "refuses %s before anything is read or submitted",
    async (_what, asked, edit) => {
      const { ledger, escrow, client } = await pastDeadline();
      client.utxosOf.mockClear();
      client.submit.mockClear();

      const error = await failure(ledger.expire({ ...escrow, ...edit }, asked));

      expect(error).toBeInstanceOf(KaspaLedgerError);
      expect(error).toMatchObject({ code: "RECEIPT_MISMATCH" });
      expect(client.utxosOf).not.toHaveBeenCalled();
      expect(client.submit).not.toHaveBeenCalled();
    },
  );

  it("has nothing to take back once the advance was paid", async () => {
    const { ledger, escrow, client } = await pastDeadline();
    await ledger.releaseAdvance(escrow, receipt);
    client.submit.mockClear();

    const error = await failure(ledger.expire(escrow, receipt));

    expect(error).toBeInstanceOf(KaspaLedgerError);
    expect(error).toMatchObject({ code: "ESCROW_UNFUNDED" });
    expect(client.submit).not.toHaveBeenCalled();
  });

  it("pays no advance from an escrow that was taken back", async () => {
    const { ledger, escrow } = await pastDeadline();
    await ledger.expire(escrow, receipt);

    const error = await failure(ledger.releaseAdvance(escrow, receipt));

    expect(error).toMatchObject({ code: "ESCROW_UNFUNDED" });
  });
});
