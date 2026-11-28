import { describe, expect, it } from "vitest";

import { POST } from "@/app/api/cases/[id]/expire/route";

import { apiError, call, offlineApi } from "../../../../../../fixtures/api";
import {
  advanced,
  decided,
  expire,
  read,
  UNKNOWN_CASE,
} from "../../../../../../fixtures/api-lifecycle";

offlineApi();

describe("POST /api/cases/[id]/expire", () => {
  it("refuses with 409 a case that has no funds locked", async () => {
    const id = await decided("nominal");

    const refused = await expire(id);

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual(apiError("INVALID_TRANSITION"));
    expect((await read(id)).body).toMatchObject({ status: "APPROVED", txids: {} });
  });

  it("has nothing to return once the advance was paid", async () => {
    const id = await advanced("nominal");

    const refused = await expire(id);

    expect(refused.status).toBe(409);
    expect((await read(id)).body.status).toBe("ADVANCED");
  });

  it("answers 404 for a case that does not exist", async () => {
    const missing = await expire(UNKNOWN_CASE);

    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(apiError("CASE_NOT_FOUND"));
  });

  it("requires the bearer token", async () => {
    const refused = await call(POST, { params: { id: await decided("nominal") }, token: null });

    expect(refused.status).toBe(401);
    expect(refused.body).toEqual(apiError("UNAUTHENTICATED"));
  });
});
