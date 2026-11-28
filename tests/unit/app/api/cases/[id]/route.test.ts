import { describe, expect, it } from "vitest";

import { GET } from "@/app/api/cases/[id]/route";
import { POST as submit } from "@/app/api/cases/route";

import { apiError, call, offlineApi } from "../../../../../fixtures/api";

offlineApi();

const read = (id: string, token?: string | null) =>
  call(GET, { method: "GET", params: { id }, ...(token === undefined ? {} : { token }) });

describe("GET /api/cases/[id]", () => {
  it("answers with the case exactly as its submission did", async () => {
    const submitted = await call(submit, { body: { demoCase: "trapped" } });

    const found = await read(submitted.body.id);

    expect(found.status).toBe(200);
    expect(found.body).toEqual(submitted.body);
  });

  it("requires the bearer token", async () => {
    const submitted = await call(submit, { body: { demoCase: "nominal" } });

    const refused = await read(submitted.body.id, null);

    expect(refused.status).toBe(401);
    expect(refused.body).toEqual(apiError("UNAUTHENTICATED"));
  });

  it("answers 404 in the error format for a case that does not exist", async () => {
    const missing = await read("case-0000000000000000");

    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(apiError("CASE_NOT_FOUND"));
  });

  it("refuses a blank case id with 400", async () => {
    const refused = await read(" ");

    expect(refused.status).toBe(400);
    expect(refused.body).toEqual(apiError("VALIDATION"));
  });
});
