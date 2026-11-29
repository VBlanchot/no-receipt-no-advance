import { describe, expect, it } from "vitest";

import { POST } from "@/app/api/cases/[id]/approve/route";

import { apiError, call, offlineApi } from "../../../../../../fixtures/api";
import {
  advance,
  approve,
  APPROVER,
  decided,
  read,
  UNKNOWN_CASE,
} from "../../../../../../fixtures/api-lifecycle";

offlineApi();

describe("POST /api/cases/[id]/approve", () => {
  it("releases the large case: a second receipt is chained, then the advance is paid", async () => {
    const id = await decided("large");

    const approved = await approve(id);
    const paid = await advance(id);

    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe("APPROVED");
    expect(approved.body.receipts.map(({ receipt }) => receipt.seq)).toEqual([1, 2]);
    expect(approved.body.receipts[1]?.receipt.prevReceiptHash).toBe(
      approved.body.receipts[0]?.hash,
    );
    expect(paid.body).toMatchObject({ status: "ADVANCED", escrow: { amount: "450000000000" } });
  });

  it("names the approver by HMAC reference only, never in clear", async () => {
    const { body } = await approve(await decided("large"));

    expect(body.decision.governanceReasons.at(-1)).toMatch(
      /^Approved by a human approver, hmac:[0-9a-f]{64}\.$/,
    );
    expect(JSON.stringify(body)).not.toContain(APPROVER);
  });

  it("keeps the model, its source and its cost on the receipt a human chained", async () => {
    const { body } = await approve(await decided("large"));

    expect(body).toMatchObject({ ai: { source: "seed", model: { provider: "seed" } } });
    expect(body.receipts[1]?.receipt.source).toBe("seed");
  });

  it.each([
    ["no approver", {}],
    ["a blank approver", { approver: "   " }],
    ["an approver that is not a name", { approver: 42 }],
  ])("refuses %s with 400, and the case still waits", async (_label, body) => {
    const id = await decided("large");

    const refused = await call(POST, { params: { id }, body });

    expect(refused.status).toBe(400);
    expect(refused.body).toEqual(apiError("VALIDATION"));
    expect((await read(id)).body.status).toBe("PENDING_APPROVAL");
  });

  it("refuses with 409 a case that waits for no approval", async () => {
    const refused = await approve(await decided("nominal"));

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual(apiError("INVALID_TRANSITION"));
  });

  it("cannot overturn a refusal of governance", async () => {
    const id = await decided("fake-supplier");

    const refused = await approve(id);

    expect(refused.status).toBe(409);
    expect((await read(id)).body.status).toBe("REFUSED");
  });

  it("answers 404 for a case that does not exist", async () => {
    const missing = await approve(UNKNOWN_CASE);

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
