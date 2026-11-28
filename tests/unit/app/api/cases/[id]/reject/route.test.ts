import { describe, expect, it } from "vitest";

import { POST } from "@/app/api/cases/[id]/reject/route";

import { apiError, call, offlineApi } from "../../../../../../fixtures/api";
import {
  advance,
  APPROVER,
  decided,
  read,
  reject,
  UNKNOWN_CASE,
} from "../../../../../../fixtures/api-lifecycle";

offlineApi();

describe("POST /api/cases/[id]/reject", () => {
  it("stops the large case with a chained receipt that advances nothing", async () => {
    const id = await decided("large");

    const rejected = await reject(id);

    expect(rejected.status).toBe(200);
    expect(rejected.body).toMatchObject({
      status: "REFUSED",
      decision: { decision: "refuse", advanceSompi: "0" },
    });
    expect(rejected.body.receipts.map(({ receipt }) => receipt.seq)).toEqual([1, 2]);
    expect(rejected.body.decision.governanceReasons.at(-1)).toMatch(
      /^Rejected by a human approver, hmac:/,
    );
    expect(JSON.stringify(rejected.body)).not.toContain(APPROVER);
  });

  it("leaves no advance possible after it", async () => {
    const id = await decided("large");
    await reject(id);

    const refused = await advance(id);

    expect(refused.status).toBe(409);
    expect((await read(id)).body).toMatchObject({ status: "REFUSED", escrow: null, txids: {} });
  });

  it("refuses a blank approver with 400", async () => {
    const refused = await reject(await decided("large"), " ");

    expect(refused.status).toBe(400);
    expect(refused.body).toEqual(apiError("VALIDATION"));
  });

  it("refuses with 409 a case that waits for no approval", async () => {
    const refused = await reject(await decided("nominal"));

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual(apiError("INVALID_TRANSITION"));
  });

  it("answers 404 for a case that does not exist", async () => {
    const missing = await reject(UNKNOWN_CASE);

    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(apiError("CASE_NOT_FOUND"));
  });

  it("requires the bearer token", async () => {
    const id = await decided("large");

    const refused = await call(POST, { params: { id }, body: { approver: APPROVER }, token: null });

    expect(refused.status).toBe(401);
    expect((await read(id)).body.status).toBe("PENDING_APPROVAL");
  });
});
