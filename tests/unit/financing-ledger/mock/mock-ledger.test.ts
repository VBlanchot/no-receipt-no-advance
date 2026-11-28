import { describe, expect, it } from "vitest";

import { DecisionReceipt, Escrow } from "@/domain/entities";
import { MOCK_FINANCIER_ADDRESS, MockLedger } from "@/financing-ledger/mock/mock-ledger";
import { receiptHash } from "@/financing-ledger/receipt";

import { DEADLINE, receiptJson, SUPPLIER_ADDRESS } from "../../../fixtures/batipro";
import { memoryMockBook } from "../../../fixtures/database";

const STRANGER_ADDRESS = "kaspatest:qqstranger7ulu4c25dh7fzec9zjyrmlhnkzrg4wmf89q7gzr3gfrsj";
const TXID_SHAPE = /^[0-9a-f]{64}$/;
const BEFORE_DEADLINE = new Date("2026-11-28T10:00:05.000Z");
const AT_DEADLINE = new Date(DEADLINE);
const ADVANCE = 900_000_000_000n;
const SPLIT = { financierSompi: 920_000_000_000n, supplierSompi: 80_000_000_000n };

type Output = typeof receiptJson.output;

function receiptWith(output: Partial<Output>, caseId = receiptJson.caseId): DecisionReceipt {
  return DecisionReceipt.parse({
    ...receiptJson,
    caseId,
    output: { ...receiptJson.output, ...output },
  });
}

const receipt = receiptWith({});
/** One character of one reason: the smallest change a forger could try. */
const tampered = receiptWith({ modelReasons: ["Debtor has no insolvency proceedings on record!"] });

/** A ledger with a clock the test moves by hand. */
async function ledgerAt(start: Date) {
  const clock = { now: start };
  return { clock, ledger: new MockLedger(() => clock.now, await memoryMockBook()) };
}

/** A ledger where BatiPro's escrow is already funded. */
async function funded(start = BEFORE_DEADLINE) {
  const { clock, ledger } = await ledgerAt(start);
  return { clock, ledger, escrow: await ledger.lockFunds(receipt, DEADLINE) };
}

async function advanced() {
  const world = await funded();
  return { ...world, advance: await world.ledger.releaseAdvance(world.escrow, receipt) };
}

describe("MockLedger.lockFunds", () => {
  it("says how it guards an advance before any fund is locked: by payload, not by script", async () => {
    expect((await ledgerAt(BEFORE_DEADLINE)).ledger.escrowMode).toBe("payload");
  });

  it("says it is a mock, and never calls its escrow a covenant", async () => {
    const { ledger, escrow } = await funded();

    expect(ledger.mode).toBe("mock");
    expect(escrow.mode).toBe("payload");
  });

  it("locks the amount and the supplier written in the receipt", async () => {
    const { escrow } = await funded();

    expect(Escrow.parse(escrow)).toEqual(escrow);
    expect(escrow.amount).toBe(ADVANCE);
    expect(escrow.supplierAddress).toBe(SUPPLIER_ADDRESS);
    expect(escrow.deadline).toBe(DEADLINE);
    expect(escrow.address).toMatch(/^kaspatest:[a-z0-9]+$/);
    expect(escrow.lockTxid).toMatch(TXID_SHAPE);
  });

  it("gives the same escrow for the same receipt, whatever the ledger and the time", async () => {
    const first = await funded(BEFORE_DEADLINE);
    const second = await funded(new Date("2026-12-24T18:00:00Z"));

    expect(second.escrow).toEqual(first.escrow);
  });

  it.each([
    ["another case", receiptWith({}, "case-0002")],
    ["another amount", receiptWith({ advanceSompi: "900000000001" })],
    ["another supplier", receiptWith({ supplierAddress: STRANGER_ADDRESS })],
    ["one modified character", tampered],
  ])("gives another address to a receipt with %s", async (_difference, other) => {
    const { ledger, escrow } = await funded();

    const otherEscrow = await ledger.lockFunds(other, DEADLINE);

    expect(otherEscrow.address).not.toBe(escrow.address);
    expect(otherEscrow.lockTxid).not.toBe(escrow.lockTxid);
  });

  it("refuses to lock funds on a receipt that records a refusal", async () => {
    const { ledger } = await ledgerAt(BEFORE_DEADLINE);
    const refusal = receiptWith({ decision: "refuse", advanceSompi: "0" });

    await expect(ledger.lockFunds(refusal, DEADLINE)).rejects.toThrow(
      "Lock refused: the receipt records a refusal.",
    );
  });

  it("refuses to lock a grant of zero sompi", async () => {
    const { ledger } = await ledgerAt(BEFORE_DEADLINE);

    await expect(ledger.lockFunds(receiptWith({ advanceSompi: "0" }), DEADLINE)).rejects.toThrow(
      "An amount is strictly positive.",
    );
  });

  it("refuses a deadline that is not a UTC instant, and locks nothing", async () => {
    const { ledger } = await ledgerAt(BEFORE_DEADLINE);

    await expect(ledger.lockFunds(receipt, "2027-01-27")).rejects.toThrow();
    await expect(ledger.lockFunds(receipt, DEADLINE)).resolves.toMatchObject({ amount: ADVANCE });
  });

  it("refuses to fund the same escrow twice", async () => {
    const { ledger, escrow } = await funded();

    await expect(ledger.lockFunds(receipt, DEADLINE)).rejects.toThrow(
      `Lock refused: escrow ${escrow.address} is already funded.`,
    );
  });
});

describe("MockLedger.releaseAdvance", () => {
  it("pays the supplier exactly the amount of the receipt", async () => {
    const { ledger, advance } = await advanced();

    expect(advance.txid).toMatch(TXID_SHAPE);
    expect(await ledger.readPayments(advance.txid)).toEqual([
      { to: SUPPLIER_ADDRESS, sompi: ADVANCE },
    ]);
  });

  it("replays to the same transaction ids, whatever the time", async () => {
    const first = await advanced();
    const later = await funded(new Date("2026-12-24T18:00:00Z"));

    const replayed = await later.ledger.releaseAdvance(later.escrow, receipt);

    expect(replayed).toEqual(first.advance);
    expect(replayed.txid).not.toBe(first.escrow.lockTxid);
  });

  it.each([
    ["another supplier", receiptWith({ supplierAddress: STRANGER_ADDRESS }), "wrong-destination"],
    ["a larger amount", receiptWith({ advanceSompi: "900000000001" }), "wrong-amount"],
    ["a smaller amount", receiptWith({ advanceSompi: "899999999999" }), "wrong-amount"],
  ])("refuses a receipt with %s than the escrow", async (_difference, other, reason) => {
    const { ledger, escrow } = await funded();

    await expect(ledger.releaseAdvance(escrow, other)).rejects.toThrow(
      `Spend refused (advance): ${reason}.`,
    );
  });

  it("refuses a receipt modified by one character: it no longer gives the escrow address", async () => {
    const { ledger, escrow } = await funded();

    await expect(ledger.releaseAdvance(escrow, tampered)).rejects.toThrow(
      "Spend refused (advance): the escrow address does not commit to this receipt.",
    );
  });

  it("leaves the funds locked after a refusal, for the right receipt", async () => {
    const { ledger, escrow } = await funded();
    await expect(ledger.releaseAdvance(escrow, tampered)).rejects.toThrow();

    await expect(ledger.releaseAdvance(escrow, receipt)).resolves.toEqual({
      txid: expect.stringMatching(TXID_SHAPE),
    });
  });

  it("refuses a second release of the same escrow", async () => {
    const { ledger, escrow } = await advanced();

    await expect(ledger.releaseAdvance(escrow, receipt)).rejects.toThrow(
      "Spend refused (advance): the escrow is advanced, not locked.",
    );
  });

  it("refuses an escrow in which this ledger never locked funds", async () => {
    const { escrow } = await funded();
    const { ledger } = await ledgerAt(BEFORE_DEADLINE);

    await expect(ledger.releaseAdvance(escrow, receipt)).rejects.toThrow(
      `Spend refused (advance): no funds are locked at ${escrow.address}.`,
    );
  });
});

describe("MockLedger.repay", () => {
  it("pays stake and fee to the financier and the balance to the supplier", async () => {
    const { ledger, escrow } = await advanced();

    const repayment = await ledger.repay(escrow, SPLIT);

    expect(repayment.txid).toMatch(TXID_SHAPE);
    expect(await ledger.readPayments(repayment.txid)).toEqual([
      { to: MOCK_FINANCIER_ADDRESS, sompi: 920_000_000_000n },
      { to: SUPPLIER_ADDRESS, sompi: 80_000_000_000n },
    ]);
  });

  it("refuses a repayment when no advance was released", async () => {
    const { ledger, escrow } = await funded();

    await expect(ledger.repay(escrow, SPLIT)).rejects.toThrow(
      "Spend refused (repay): the escrow is locked, not advanced.",
    );
  });

  it("refuses a second repayment", async () => {
    const { ledger, escrow } = await advanced();
    await ledger.repay(escrow, SPLIT);

    await expect(ledger.repay(escrow, SPLIT)).rejects.toThrow(
      "Spend refused (repay): the escrow is repaid, not advanced.",
    );
  });

  it("refuses a split that returns the financier less than it advanced", async () => {
    const { ledger, escrow } = await advanced();
    const short = { financierSompi: ADVANCE - 1n, supplierSompi: 80_000_000_000n };

    await expect(ledger.repay(escrow, short)).rejects.toThrow(
      "Spend refused (repay): wrong-amount.",
    );
  });

  it("judges against the terms it locked, not an escrow edited by the caller", async () => {
    const { ledger, escrow } = await advanced();
    const redirected = { ...escrow, supplierAddress: STRANGER_ADDRESS };

    await expect(ledger.repay(redirected, SPLIT)).rejects.toThrow(
      "Spend refused (repay): wrong-destination.",
    );
  });
});

describe("MockLedger.expire", () => {
  it("refuses to expire before the deadline", async () => {
    const { ledger, escrow } = await funded();

    await expect(ledger.expire(escrow, receipt)).rejects.toThrow(
      "Spend refused (expire): before-deadline.",
    );
  });

  it("refuses an escrow whose deadline the caller moved back", async () => {
    const { ledger, escrow } = await funded();
    const hurried = { ...escrow, deadline: "2026-11-28T00:00:00Z" };

    await expect(ledger.expire(hurried, receipt)).rejects.toThrow(
      "Spend refused (expire): before-deadline.",
    );
  });

  it("refuses a receipt modified by one character, even after the deadline", async () => {
    const { clock, ledger, escrow } = await funded();
    clock.now = AT_DEADLINE;

    await expect(ledger.expire(escrow, tampered)).rejects.toThrow(
      "Spend refused (expire): the escrow address does not commit to this receipt.",
    );
    // The funds are still locked: the true receipt takes them back.
    await expect(ledger.expire(escrow, receipt)).resolves.toMatchObject({
      txid: expect.any(String),
    });
  });

  it("returns the locked funds to the financier from the deadline on", async () => {
    const { clock, ledger, escrow } = await funded();
    clock.now = AT_DEADLINE;

    const expiry = await ledger.expire(escrow, receipt);

    expect(expiry.txid).toMatch(TXID_SHAPE);
    expect(await ledger.readPayments(expiry.txid)).toEqual([
      { to: MOCK_FINANCIER_ADDRESS, sompi: ADVANCE },
    ]);
  });

  it("refuses to release the advance once the escrow has expired", async () => {
    const { clock, ledger, escrow } = await funded();
    clock.now = AT_DEADLINE;
    await ledger.expire(escrow, receipt);

    await expect(ledger.releaseAdvance(escrow, receipt)).rejects.toThrow(
      "Spend refused (advance): the escrow is expired, not locked.",
    );
  });

  it("has nothing left to expire once the advance was paid", async () => {
    const { clock, ledger, escrow } = await advanced();
    clock.now = AT_DEADLINE;

    await expect(ledger.expire(escrow, receipt)).rejects.toThrow(
      "Spend refused (expire): the escrow is advanced, not locked.",
    );
  });

  it("has nothing left to expire after a full repayment", async () => {
    const { clock, ledger, escrow } = await advanced();
    await ledger.repay(escrow, SPLIT);
    clock.now = AT_DEADLINE;

    await expect(ledger.expire(escrow, receipt)).rejects.toThrow(
      "Spend refused (expire): the escrow is repaid, not locked.",
    );
  });
});

describe("MockLedger.readAnchor", () => {
  it("reads back the receipt hash anchored by the advance transaction", async () => {
    const { ledger, advance } = await advanced();

    await expect(ledger.readAnchor(advance.txid)).resolves.toEqual({
      txid: advance.txid,
      receiptHash: receiptHash(receipt),
      issuerAddress: MOCK_FINANCIER_ADDRESS,
      anchoredAt: "2026-11-28T10:00:05.000Z",
    });
  });

  it("anchors a hash that a tampered receipt does not reproduce", async () => {
    const { ledger, advance } = await advanced();

    const anchor = await ledger.readAnchor(advance.txid);

    expect(anchor?.receiptHash).not.toBe(receiptHash(tampered));
  });

  it("returns no anchor for an unknown transaction", async () => {
    const { ledger } = await advanced();

    await expect(ledger.readAnchor("00".repeat(32))).resolves.toBeNull();
    expect(await ledger.readPayments("00".repeat(32))).toBeNull();
  });

  it("returns no anchor for a transaction that carries no receipt", async () => {
    const { ledger, escrow } = await advanced();
    const repayment = await ledger.repay(escrow, SPLIT);

    await expect(ledger.readAnchor(escrow.lockTxid)).resolves.toBeNull();
    await expect(ledger.readAnchor(repayment.txid)).resolves.toBeNull();
  });
});

describe("MockLedger.escrowAddress", () => {
  it("gives, with nothing locked, the address lockFunds then funds", async () => {
    const { ledger } = await ledgerAt(BEFORE_DEADLINE);

    const address = ledger.escrowAddress(receipt);
    const escrow = await ledger.lockFunds(receipt, DEADLINE);

    expect(address).toBe(escrow.address);
  });

  it("locks nothing by itself: the escrow can still be funded, once", async () => {
    const { ledger } = await ledgerAt(BEFORE_DEADLINE);
    ledger.escrowAddress(receipt);
    ledger.escrowAddress(receipt);

    await expect(ledger.lockFunds(receipt, DEADLINE)).resolves.toMatchObject({ amount: ADVANCE });
  });

  it("gives another address to a receipt modified by one character", async () => {
    const { ledger, escrow } = await funded();

    expect(ledger.escrowAddress(tampered)).not.toBe(escrow.address);
  });
});

describe("MockLedger.readPayments", () => {
  it("shows that the lock paid the advance to the escrow address", async () => {
    const { ledger, escrow } = await funded();

    expect(await ledger.readPayments(escrow.lockTxid)).toEqual([
      { to: escrow.address, sompi: ADVANCE },
    ]);
  });

  it("knows nothing of a transaction it never recorded", async () => {
    const { ledger } = await funded();

    expect(await ledger.readPayments("00".repeat(32))).toBeNull();
  });
});
