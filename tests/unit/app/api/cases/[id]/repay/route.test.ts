import { describe, expect, it } from "vitest";

import { POST } from "@/app/api/cases/[id]/repay/route";

import { apiError, call, offlineApi } from "../../../../../../fixtures/api";
import {
  advanced,
  decided,
  read,
  repay,
  UNKNOWN_CASE,
} from "../../../../../../fixtures/api-lifecycle";

offlineApi();

/** The nominal invoice: 10 KAS, of which 9 were advanced and 0.2 are the financier's fee. */
const INVOICED = "1000000000";

describe("POST /api/cases/[id]/repay", () => {
  it("closes the nominal case once the debtor paid the invoice", async () => {
    const { status, body } = await repay(await advanced("nominal"), INVOICED);

    expect(status).toBe(200);
    expect(body.status).toBe("REPAID");
    expect(body.txids.repayment).toMatch(/^[0-9a-f]{64}$/);
    expect(body.txids.repayment).not.toBe(body.txids.advance);
    expect(body.repayment).toEqual({ financierSompi: "920000000", supplierSompi: "80000000" });
  });

  it.each([
    ["no amount", {}],
    ["a JSON number, which may already have lost sompi", { paidSompi: 1_000_000_000 }],
    ["a decimal amount", { paidSompi: "1000000000.5" }],
    ["zero", { paidSompi: "0" }],
    ["a negative amount", { paidSompi: "-1000000000" }],
  ])("refuses %s with 400, and the case stays advanced", async (_label, body) => {
    const id = await advanced("nominal");

    const refused = await call(POST, { params: { id }, body });

    expect(refused.status).toBe(400);
    expect(refused.body).toEqual(apiError("VALIDATION"));
    expect((await read(id)).body.status).toBe("ADVANCED");
  });

  it("refuses with 422 a payment that does not cover the advance and the fee", async () => {
    const id = await advanced("nominal");

    // 9.2 KAS are owed to the financier: one sompi less is not a repayment.
    const refused = await repay(id, "919999999");

    expect(refused.status).toBe(422);
    expect(refused.body).toEqual(apiError("GOVERNANCE_REFUSED"));
    expect((await read(id)).body.status).toBe("ADVANCED");
  });

  it("refuses with 409 to repay an advance that was never paid", async () => {
    const refused = await repay(await decided("nominal"), INVOICED);

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual(apiError("INVALID_TRANSITION"));
  });

  it("refuses a second repayment", async () => {
    const id = await advanced("nominal");
    await repay(id, INVOICED);

    expect((await repay(id, INVOICED)).status).toBe(409);
  });

  it("answers 404 for a case that does not exist", async () => {
    const missing = await repay(UNKNOWN_CASE, INVOICED);

    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(apiError("CASE_NOT_FOUND"));
  });

  it("requires the bearer token", async () => {
    const id = await advanced("nominal");

    const refused = await call(POST, {
      params: { id },
      body: { paidSompi: INVOICED },
      token: null,
    });

    expect(refused.status).toBe(401);
    expect((await read(id)).body.status).toBe("ADVANCED");
  });
});
