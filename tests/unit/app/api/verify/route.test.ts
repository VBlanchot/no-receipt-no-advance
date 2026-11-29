import { describe, expect, it } from "vitest";

import { POST as POST_CASE } from "@/app/api/cases/route";
import { POST } from "@/app/api/verify/route";
import type { CurrentReceipt } from "@/domain/entities";

import { apiError, call, offlineApi } from "../../../../fixtures/api";
import { advance, decided } from "../../../../fixtures/api-lifecycle";

offlineApi();

interface Verification {
  readonly ledger: { readonly mode: string; readonly escrowMode: string };
  readonly verified: boolean;
  readonly checks: { readonly name: string; readonly ok: boolean; readonly detail: string }[];
}

const verify = (body: unknown) => call<Verification>(POST, { body });
const broken = ({ checks }: Verification) => checks.filter(({ ok }) => !ok).map(({ name }) => name);

/** The nominal demo case, paid: its receipt, the hash the API gave for it, and its advance. */
async function paidReceipt() {
  const { body } = await advance(await decided("nominal"));
  const [issued] = body.receipts;
  if (issued === undefined || body.txids.advance === undefined) {
    throw new Error("The nominal case was not advanced.");
  }
  return { receipt: issued.receipt, expectedHash: issued.hash, txid: body.txids.advance };
}

/** One character of the first reason: the smallest change a forger could try. */
function modified(receipt: CurrentReceipt): CurrentReceipt {
  const [first = "", ...others] = receipt.output.governanceReasons;
  return {
    ...receipt,
    output: { ...receipt.output, governanceReasons: [`${first.slice(0, -1)}!`, ...others] },
  };
}

describe("POST /api/verify", () => {
  it("keeps every check on the receipt of a paid case, and names the ledger it read", async () => {
    const { status, body } = await verify(await paidReceipt());

    expect(status).toBe(200);
    expect(body.ledger).toEqual({ mode: "mock", escrowMode: "payload" });
    expect(body.verified).toBe(true);
    expect(body.checks.map(({ name, ok }) => [name, ok])).toEqual([
      ["receipt-schema", true],
      ["receipt-hash", true],
      ["chain-link", true],
      ["anchor", true],
      ["anchor-date", true],
      ["escrow-address", true],
      ["escrow-funded", true],
      ["advance-paid", true],
    ]);
    expect(body.checks.every(({ detail }) => detail !== "")).toBe(true);
  });

  it("needs only the receipt: the record gives the hash and the transaction", async () => {
    const { receipt } = await paidReceipt();

    expect((await verify({ receipt })).body.verified).toBe(true);
  });

  it("fails the hash check and the address check on a receipt modified by one character", async () => {
    const { receipt, expectedHash, txid } = await paidReceipt();

    const { status, body } = await verify({ receipt: modified(receipt), expectedHash, txid });

    expect(status).toBe(200);
    expect(body.verified).toBe(false);
    expect(broken(body)).toEqual([
      "receipt-hash",
      "anchor",
      "anchor-date",
      "escrow-address",
      "escrow-funded",
    ]);
  });

  it("answers with its broken checks, not a 400, when the receipt no longer fits its schema", async () => {
    const { receipt } = await paidReceipt();

    const { status, body } = await verify({ receipt: { ...receipt, inputHash: "not a hash" } });

    expect(status).toBe(200);
    expect(body.verified).toBe(false);
    expect(broken(body)).toHaveLength(8);
  });

  it("finds no funds behind the receipt of a refused case", async () => {
    const { body: refused } = await call(POST_CASE, { body: { demoCase: "fake-supplier" } });

    const { body } = await verify({ receipt: refused.receipts[0]?.receipt });

    expect(body.verified).toBe(false);
    expect(broken(body)).toEqual([
      "anchor",
      "anchor-date",
      "escrow-address",
      "escrow-funded",
      "advance-paid",
    ]);
  });

  it.each([
    ["no receipt", {}],
    ["a receipt that is not an object", { receipt: "nrna/1" }],
    ["an expected hash that is not 32 bytes of hex", { receipt: {}, expectedHash: "abc" }],
    ["a transaction id that is not 32 bytes of hex", { receipt: {}, txid: "../../etc" }],
  ])("refuses %s with 400 in the error format", async (_label, body) => {
    const refused = await call(POST, { body });

    expect(refused.status).toBe(400);
    expect(refused.body).toEqual(apiError("VALIDATION"));
  });

  it("requires the bearer token", async () => {
    const refused = await call(POST, { body: await paidReceipt(), token: null });

    expect(refused.status).toBe(401);
    expect(refused.body).toEqual(apiError("UNAUTHENTICATED"));
  });
});
