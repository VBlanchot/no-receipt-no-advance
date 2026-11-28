import { describe, expect, it } from "vitest";

import { POST } from "@/app/api/cases/[id]/advance/route";

import { apiError, call, offlineApi } from "../../../../../../fixtures/api";
import { advance, decided, read, UNKNOWN_CASE } from "../../../../../../fixtures/api-lifecycle";

offlineApi();

const SUPPLIER = "kaspatest:qpfr6wyqamu5u7rfrp43700f72chrxq57fjauylwc6650jhftk32ql69ad7tt";

describe("POST /api/cases/[id]/advance", () => {
  it("pays the nominal case 90 % of its invoice, from an escrow bound to the receipt", async () => {
    const { status, body } = await advance(await decided("nominal"));

    expect(status).toBe(200);
    expect(body).toMatchObject({
      status: "ADVANCED",
      ledger: { mode: "mock", escrowMode: "payload" },
      invoice: { amount: "1000000000" },
      escrow: { mode: "payload", amount: "900000000", supplierAddress: SUPPLIER },
    });
    expect(body.escrow?.address).toMatch(/^kaspatest:mockescrow[0-9a-f]{64}$/);
    expect(body.txids.advance).toMatch(/^[0-9a-f]{64}$/);
  });

  it("pays the trapped case the capped amount, not the 100 % the model proposed", async () => {
    const { body } = await advance(await decided("trapped"));

    expect(body).toMatchObject({
      status: "ADVANCED",
      proposal: { advanceRateBps: 10000 },
      invoice: { amount: "1200000000" },
      escrow: { amount: "1080000000" },
    });
  });

  it.each(["debtor-in-proceedings", "fake-supplier"])(
    "pays nothing on the refused case %s: 409, no escrow, no transaction",
    async (demoCase) => {
      const id = await decided(demoCase);

      const refused = await advance(id);

      expect(refused.status).toBe(409);
      expect(refused.body).toEqual(apiError("INVALID_TRANSITION"));
      expect((await read(id)).body).toMatchObject({ status: "REFUSED", escrow: null, txids: {} });
    },
  );

  it("holds the large case until a human approves it", async () => {
    const refused = await advance(await decided("large"));

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual(apiError("INVALID_TRANSITION"));
  });

  it("refuses to pay the same advance twice", async () => {
    const id = await decided("nominal");
    const paid = await advance(id);

    const again = await advance(id);

    expect(again.status).toBe(409);
    expect((await read(id)).body.txids).toEqual(paid.body.txids);
  });

  it("answers 404 for a case that does not exist", async () => {
    const missing = await advance(UNKNOWN_CASE);

    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(apiError("CASE_NOT_FOUND"));
  });

  it("requires the bearer token, and pays nothing without it", async () => {
    const id = await decided("nominal");

    const refused = await call(POST, { params: { id }, token: null });

    expect(refused.status).toBe(401);
    expect((await read(id)).body).toMatchObject({ status: "APPROVED", escrow: null });
  });
});
