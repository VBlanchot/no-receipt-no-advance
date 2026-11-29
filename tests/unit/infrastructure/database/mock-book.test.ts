import { describe, expect, it } from "vitest";

import { Escrow } from "@/domain/entities";
import { MOCK_FINANCIER_ADDRESS } from "@/financing-ledger/mock/mock-ledger";
import { SqlMockBook } from "@/infrastructure/database/mock-book";

import { escrowJson, SUPPLIER_ADDRESS } from "../../../fixtures/batipro";
import { databaseFile, memoryMockBook } from "../../../fixtures/database";

const escrow = Escrow.parse(escrowJson);
const AT = "2026-11-28T10:00:00.000Z";
const REPAYMENT_TXID = "ef".repeat(32);
const lock = { payments: [{ to: escrow.address, sompi: escrow.amount }], payload: "", at: AT };
/** The debtor paid exactly what the financier was owed: the supplier's share is zero. */
const repayment = {
  payments: [
    { to: MOCK_FINANCIER_ADDRESS, sompi: 920_000_000_000n },
    { to: SUPPLIER_ADDRESS, sompi: 0n },
  ],
  payload: "",
  at: AT,
};

describe("SqlMockBook", () => {
  it("funds an escrow once, with its lock transaction", async () => {
    const book = await memoryMockBook();

    expect(await book.fund(escrow, lock)).toBe(true);
    expect(await book.fund(escrow, lock)).toBe(false);
    expect(await book.account(escrow.address)).toEqual({ escrow, state: "locked" });
    expect(await book.transaction(escrow.lockTxid)).toEqual(lock);
  });

  it("knows no escrow and no transaction it never recorded", async () => {
    const book = await memoryMockBook();

    expect(await book.account(escrow.address)).toBeUndefined();
    expect(await book.transaction(REPAYMENT_TXID)).toBeUndefined();
  });

  it("moves an escrow with the transaction that spent it, sompi exact down to zero", async () => {
    const book = await memoryMockBook();
    await book.fund(escrow, lock);

    await book.settle(escrow.address, "repaid", REPAYMENT_TXID, repayment);

    expect((await book.account(escrow.address))?.state).toBe("repaid");
    expect(await book.transaction(REPAYMENT_TXID)).toEqual(repayment);
  });

  it("keeps its escrows and transactions once the database is opened anew", async () => {
    const file = await databaseFile();
    const before = await file.open();
    await new SqlMockBook(before).fund(escrow, lock);
    before.close();

    const after = await file.open();
    const book = new SqlMockBook(after);
    const kept = [await book.account(escrow.address), await book.transaction(escrow.lockTxid)];
    after.close();

    expect(kept).toEqual([{ escrow, state: "locked" }, lock]);
  });
});
