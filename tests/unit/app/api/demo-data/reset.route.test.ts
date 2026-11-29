import { describe, expect, it } from "vitest";

import { POST as reset } from "@/app/api/demo-data/reset/route";
import { financingService } from "@/infrastructure/composition/financing-service";

import { apiError, call, offlineApi } from "../../../../fixtures/api";
import { read, submit } from "../../../../fixtures/api-lifecycle";

offlineApi();

describe("POST /api/demo-data/reset", () => {
  it("lets an invoice already financed be submitted again", async () => {
    expect((await submit("nominal")).status).toBe(200);
    expect((await submit("nominal")).body).toEqual(apiError("DOUBLE_FINANCING"));

    const { status, body } = await call(reset);

    expect(status).toBe(200);
    expect(body).toEqual({ reset: true });
    expect((await submit("nominal")).status).toBe(200);
  });

  it("forgets the cases it held", async () => {
    const { body } = await submit("nominal");

    await call(reset);

    expect((await read(body.id)).body).toEqual(apiError("CASE_NOT_FOUND"));
  });

  it("refuses on the Kaspa ledger, where a forgotten case would strand locked funds", async () => {
    const service = await financingService();
    globalThis.nrnaFinancingService = Promise.resolve({
      ...service,
      ledger: { ...service.ledger, mode: "kaspa" },
    });
    await submit("nominal");

    const { status, body } = await call(reset);

    expect(status).toBe(409);
    expect(body).toEqual(apiError("RESET_REFUSED"));
    expect((await submit("nominal")).body).toEqual(apiError("DOUBLE_FINANCING"));
  });

  it("refuses a caller without the token", async () => {
    const { status } = await call(reset, { token: null });

    expect(status).toBe(401);
  });
});
