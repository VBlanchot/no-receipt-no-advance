import { describe, expect, it } from "vitest";

import { Escrow, Invoice } from "@/domain/entities";
import { canonicalJson, hmacRef, receiptHash } from "@/financing-ledger/receipt";
import { SqlCaseStore } from "@/infrastructure/database/case-store";
import { decideByHuman, type DecidedCase, openCase } from "@/workflows/decision";

import { escrowJson, invoiceJson, TXID } from "../../../fixtures/batipro";
import { databaseFile, memoryDatabase } from "../../../fixtures/database";
import { LARGE, policy } from "../../../fixtures/financing-world";
import { DECIDED_AT, DOCUMENT_TEXT, HMAC_SECRET, opinionWith } from "../../../fixtures/workflow";

/** Held for a human, so a second receipt can be chained to it. */
function pendingCase(): DecidedCase {
  return openCase({
    id: "case-0101010101010101",
    invoice: Invoice.parse({ ...invoiceJson, ...LARGE }),
    documentText: DOCUMENT_TEXT,
    opinion: opinionWith(),
    policy,
    clientRef: hmacRef(HMAC_SECRET, "client"),
    salt: "02".repeat(16),
    timestamp: DECIDED_AT,
  });
}

/** Approved by a human, then advanced and repaid: every field a case can hold. */
function repaidCase(): DecidedCase {
  const approved = decideByHuman(pendingCase(), {
    verdict: "approve",
    approverRef: hmacRef(HMAC_SECRET, "approver"),
    timestamp: DECIDED_AT,
  });
  return {
    ...approved,
    status: "REPAID",
    escrow: Escrow.parse(escrowJson),
    repayment: { financierSompi: 1_840_000_000_000n, supplierSompi: 0n },
    txids: { advance: TXID, repayment: "ef".repeat(32) },
  };
}

async function storeWith(...cases: DecidedCase[]) {
  const database = await memoryDatabase();
  const store = new SqlCaseStore(database);
  for (const one of cases) {
    await store.save(one);
  }
  return { store, database };
}

describe("SqlCaseStore", () => {
  it("finds no case it was never given", async () => {
    const { store } = await storeWith();

    expect(await store.find("case-unknown")).toBeUndefined();
  });

  it("gives a case back as it was saved, sompi as bigint", async () => {
    const { store } = await storeWith(pendingCase());

    const found = await store.find(pendingCase().id);

    expect(found).toEqual(pendingCase());
    expect(found?.invoice.amount).toBe(2_000_000_000_000n);
  });

  it("keeps the whole chain of receipts, the escrow, the split and the transactions", async () => {
    const { store } = await storeWith(pendingCase(), repaidCase());

    const found = await store.find(repaidCase().id);

    expect(found).toEqual(repaidCase());
    expect(found?.previousReceipts.map(({ seq }) => seq)).toEqual([1]);
    expect(found?.repayment?.supplierSompi).toBe(0n);
  });

  it("stores each receipt as its canonical JSON, so it hashes the same after a reload", async () => {
    const saved = repaidCase();
    const { store, database } = await storeWith(saved);

    const stored = await database.execute("SELECT body FROM receipts ORDER BY seq");
    const found = await store.find(saved.id);

    expect(stored.rows.map(({ body }) => body)).toEqual(
      [...saved.previousReceipts, saved.receipt].map(canonicalJson),
    );
    expect(found && receiptHash(found.receipt)).toBe(receiptHash(saved.receipt));
    expect(found && canonicalJson(found.receipt)).toBe(stored.rows.at(-1)?.["body"]);
  });

  it("never edits a receipt it already holds", async () => {
    const saved = pendingCase();
    const { store } = await storeWith(saved);
    const rewritten = { ...saved.receipt, timestamp: "2026-12-01T00:00:00.000Z" };

    await store.save({ ...saved, receipt: rewritten });

    expect((await store.find(saved.id))?.receipt).toEqual(saved.receipt);
  });

  it("finds a case again once the database is opened anew, as after a restart", async () => {
    const file = await databaseFile();
    const before = await file.open();
    await new SqlCaseStore(before).save(repaidCase());
    before.close();

    const after = await file.open();
    const found = await new SqlCaseStore(after).find(repaidCase().id);
    after.close();

    expect(found).toEqual(repaidCase());
  });
});
